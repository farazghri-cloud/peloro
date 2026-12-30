import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { queryAll, queryOne, runQuery, sanitizeUserForViewer } from '../db/database';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { emitToUser, formatChatForUser, formatMessage, getSocketServer } from '../services/chatHelper';
import { sendMessagePushNotifications } from '../services/pushService';
import { safeDeleteUploadIfUnused } from '../services/mediaStorage';

const router = Router();
router.use(authMiddleware);

const STORY_TTL_MS = 24 * 60 * 60 * 1000;

router.get('/', (req: AuthRequest, res: Response) => {
  const now = Date.now();
  const rows = queryAll<any>(
    `SELECT s.*,
            (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) AS views_count,
            EXISTS(SELECT 1 FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id = ?) AS viewed_by_me
     FROM stories s
     JOIN users u ON u.id = s.user_id
     WHERE s.expires_at > ? AND u.is_banned = 0
       AND NOT EXISTS(
         SELECT 1 FROM blocked_users b
         WHERE (b.user_id = ? AND b.blocked_id = s.user_id)
            OR (b.user_id = s.user_id AND b.blocked_id = ?)
       )
     ORDER BY s.created_at ASC`,
    req.userId,
    now,
    req.userId,
    req.userId
  );

  // Group stories by user
  const groupsMap = new Map<string, { user: any; stories: any[]; hasUnseen: boolean; latestAt: number }>();

  for (const r of rows) {
    let grp = groupsMap.get(r.user_id);
    if (!grp) {
      const u = sanitizeUserForViewer(queryOne('SELECT * FROM users WHERE id = ?', r.user_id), req.userId);
      if (!u) continue;
      grp = { user: u, stories: [], hasUnseen: false, latestAt: 0 };
      groupsMap.set(r.user_id, grp);
    }
    const isMine = r.user_id === req.userId;
    const viewedByMe = isMine ? true : Boolean(r.viewed_by_me);
    if (!viewedByMe) grp.hasUnseen = true;
    if (r.created_at > grp.latestAt) grp.latestAt = r.created_at;

    grp.stories.push({
      id: r.id,
      userId: r.user_id,
      mediaType: r.media_type,
      mediaUrl: r.media_url || '',
      caption: r.caption || '',
      bgColor: r.bg_color || '#1e96c8',
      viewsCount: isMine ? r.views_count || 0 : 0,
      viewedByMe,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
    });
  }

  const groups = Array.from(groupsMap.values()).sort((a, b) => {
    if (a.user.id === req.userId) return -1;
    if (b.user.id === req.userId) return 1;
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    return b.latestAt - a.latestAt;
  });

  res.json({ groups });
});

router.post('/', (req: AuthRequest, res: Response) => {
  const mediaType = String(req.body.mediaType || 'text');
  if (!['image', 'video', 'text'].includes(mediaType)) {
    res.status(400).json({ error: 'Invalid story mediaType' });
    return;
  }

  const mediaUrl = String(req.body.mediaUrl || '').trim();
  const caption = String(req.body.caption || '').trim().slice(0, 300);
  const bgColor = String(req.body.bgColor || 'linear-gradient(135deg,#37aee2,#1e96c8)').trim().slice(0, 120);

  if (mediaType === 'text' && !caption) {
    res.status(400).json({ error: 'Text story requires caption text' });
    return;
  }
  if ((mediaType === 'image' || mediaType === 'video') && !mediaUrl) {
    res.status(400).json({ error: 'Media story requires mediaUrl' });
    return;
  }

  const id = uuidv4();
  const now = Date.now();
  const expiresAt = now + STORY_TTL_MS;

  runQuery(
    `INSERT INTO stories (id, user_id, media_type, media_url, caption, bg_color, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    req.userId,
    mediaType,
    mediaUrl,
    caption,
    bgColor,
    now,
    expiresAt
  );

  getSocketServer()?.emit('stories:updated', { userId: req.userId });

  res.status(201).json({
    story: {
      id,
      userId: req.userId,
      mediaType,
      mediaUrl,
      caption,
      bgColor,
      viewsCount: 0,
      viewedByMe: true,
      createdAt: now,
      expiresAt,
    },
  });
});

router.post('/:id/view', (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  const story = queryOne<any>('SELECT * FROM stories WHERE id = ? AND expires_at > ?', id, Date.now());
  if (!story) {
    res.status(404).json({ error: 'Story not found' });
    return;
  }
  if (story.user_id !== req.userId) {
    runQuery(
      `INSERT OR IGNORE INTO story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)`,
      id,
      req.userId,
      Date.now()
    );
  }
  res.json({ ok: true });
});

router.get('/:id/viewers', (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  const story = queryOne<any>('SELECT * FROM stories WHERE id = ?', id);
  if (!story) {
    res.status(404).json({ error: 'Story not found' });
    return;
  }
  if (story.user_id !== req.userId && !req.isAdmin) {
    res.status(403).json({ error: 'Only the story owner can view viewers' });
    return;
  }

  const rows = queryAll<any>(
    `SELECT u.*, sv.viewed_at FROM story_views sv
     JOIN users u ON u.id = sv.viewer_id
     WHERE sv.story_id = ?
     ORDER BY sv.viewed_at DESC`,
    id
  );

  res.json({
    viewers: rows.map((r) => ({
      ...sanitizeUserForViewer(r, req.userId),
      viewedAt: r.viewed_at,
    })),
  });
});

router.post('/:id/reply', (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) {
    res.status(400).json({ error: 'Reply text is required' });
    return;
  }

  const story = queryOne<any>('SELECT * FROM stories WHERE id = ? AND expires_at > ?', id, Date.now());
  if (!story) {
    res.status(404).json({ error: 'Story not found or expired' });
    return;
  }

  const ownerId = String(story.user_id);
  if (ownerId === req.userId) {
    res.status(400).json({ error: 'Cannot reply to your own story' });
    return;
  }

  const blocked = queryOne(
    'SELECT 1 FROM blocked_users WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)',
    ownerId,
    req.userId,
    req.userId,
    ownerId
  );
  if (blocked) {
    res.status(403).json({ error: 'Cannot reply to this user' });
    return;
  }

  // Find or create private chat with story owner
  let dm = queryOne<{ id: string }>(
    `SELECT c.id FROM chats c
     JOIN chat_members m1 ON m1.chat_id = c.id AND m1.user_id = ?
     JOIN chat_members m2 ON m2.chat_id = c.id AND m2.user_id = ?
     WHERE c.type = 'private' LIMIT 1`,
    req.userId,
    ownerId
  );

  const now = Date.now();
  let createdNewChat = false;
  let chatId: string;
  if (dm) {
    chatId = dm.id;
    runQuery('UPDATE chat_members SET hidden = 0 WHERE chat_id = ?', chatId);
  } else {
    chatId = uuidv4();
    createdNewChat = true;
    runQuery(
      `INSERT INTO chats (id, type, title, created_at, updated_at) VALUES (?, 'private', '', ?, ?)`,
      chatId,
      now,
      now
    );
    runQuery(
      `INSERT INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
      chatId,
      req.userId,
      now
    );
    runQuery(
      `INSERT INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
      chatId,
      ownerId,
      now
    );
  }

  const msgId = uuidv4();
  const metadata = JSON.stringify({
    storyReply: {
      storyId: story.id,
      mediaType: story.media_type,
      mediaUrl: story.media_url || '',
      caption: story.caption || '',
      bgColor: story.bg_color || '',
    },
    ...(req.body.effect ? { effect: String(req.body.effect) } : {}),
  });

  runQuery(
    `INSERT INTO messages (id, chat_id, sender_id, type, content, metadata, created_at, updated_at)
     VALUES (?, ?, ?, 'text', ?, ?, ?, ?)`,
    msgId,
    chatId,
    req.userId,
    text,
    metadata,
    now,
    now
  );
  runQuery('UPDATE chats SET updated_at = ? WHERE id = ?', now, chatId);
  runQuery(
    'UPDATE chat_members SET last_read_message_id = ?, unread_mark = 0 WHERE chat_id = ? AND user_id = ?',
    msgId,
    chatId,
    req.userId
  );

  const row = queryOne('SELECT * FROM messages WHERE id = ?', msgId);
  const formattedMe = formatMessage(row, req.userId);
  const formattedOwner = formatMessage(row, ownerId);

  if (createdNewChat) {
    emitToUser(req.userId!, 'chat:new', formatChatForUser(chatId, req.userId!));
    emitToUser(ownerId, 'chat:new', formatChatForUser(chatId, ownerId));
  }
  emitToUser(req.userId!, 'message:new', formattedMe);
  emitToUser(ownerId, 'message:new', formattedOwner);
  sendMessagePushNotifications(chatId, req.userId, formattedMe);

  res.status(201).json({ chatId, message: formattedMe });
});

router.delete('/:id', (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  const story = queryOne<any>('SELECT * FROM stories WHERE id = ?', id);
  if (!story) {
    res.status(404).json({ error: 'Story not found' });
    return;
  }
  if (story.user_id !== req.userId && !req.isAdmin) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  runQuery('DELETE FROM stories WHERE id = ?', id);
  if (story.media_url) safeDeleteUploadIfUnused(story.media_url);
  getSocketServer()?.emit('stories:updated', { userId: story.user_id });
  res.json({ ok: true });
});

export default router;
