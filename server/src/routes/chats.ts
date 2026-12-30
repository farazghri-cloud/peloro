import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import { queryAll, queryOne, runQuery, pickAvatarColor, sanitizeUserForViewer } from '../db/database';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { emitToChat, emitToUser, formatChatForUser, formatMessage } from '../services/chatHelper';

const router = Router();
router.use(authMiddleware);

router.get('/', (req: AuthRequest, res: Response) => {
  const rows = queryAll<{ chat_id: string }>(
    'SELECT chat_id FROM chat_members WHERE user_id = ? AND COALESCE(hidden, 0) = 0',
    req.userId
  );
  const chats = rows
    .map((r) => formatChatForUser(r.chat_id, req.userId!))
    .filter(Boolean)
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  res.json({ chats });
});

router.post('/private', (req: AuthRequest, res: Response) => {
  const targetUserId = String(req.body.userId || '');
  if (!targetUserId) {
    res.status(400).json({ error: 'userId is required' });
    return;
  }

  // If targeting self, return Saved Messages
  if (targetUserId === req.userId) {
    const saved = queryOne<{ id: string }>(
      `SELECT c.id FROM chats c
       JOIN chat_members cm ON cm.chat_id = c.id
       WHERE c.type = 'saved' AND cm.user_id = ? LIMIT 1`,
      req.userId
    );
    if (saved) {
      res.json({ chat: formatChatForUser(saved.id, req.userId!) });
      return;
    }
  }

  const targetUser = queryOne('SELECT id FROM users WHERE id = ?', targetUserId);
  if (!targetUser) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const existing = queryOne<{ id: string }>(
    `SELECT c.id FROM chats c
     JOIN chat_members m1 ON m1.chat_id = c.id AND m1.user_id = ?
     JOIN chat_members m2 ON m2.chat_id = c.id AND m2.user_id = ?
     WHERE c.type = 'private' LIMIT 1`,
    req.userId,
    targetUserId
  );

  if (existing) {
    runQuery(
      'UPDATE chat_members SET hidden = 0 WHERE chat_id = ? AND user_id = ?',
      existing.id,
      req.userId
    );
    res.json({ chat: formatChatForUser(existing.id, req.userId!) });
    return;
  }

  const now = Date.now();
  const chatId = uuidv4();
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
    targetUserId,
    now
  );

  const chatForMe = formatChatForUser(chatId, req.userId!);
  const chatForPeer = formatChatForUser(chatId, targetUserId);
  emitToUser(targetUserId, 'chat:new', chatForPeer);

  res.status(201).json({ chat: chatForMe });
});

router.post('/group', (req: AuthRequest, res: Response) => {
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim().slice(0, 300);
  const avatarUrl = String(req.body.avatarUrl || '').trim();
  const memberIds: string[] = Array.isArray(req.body.memberIds) ? req.body.memberIds : [];
  const rawUsername = req.body.username
    ? String(req.body.username).trim().replace(/^@/, '').toLowerCase()
    : '';
  const isPublic =
    req.body.isPublic !== undefined ? Boolean(req.body.isPublic) : Boolean(rawUsername);

  if (!title) {
    res.status(400).json({ error: 'Group title is required' });
    return;
  }

  let username: string | null = null;
  if (isPublic) {
    if (!rawUsername || !/^[a-z0-9_]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Public group requires a valid @username (3-32 chars: a-z, 0-9, _)' });
      return;
    }
    if (queryOne('SELECT id FROM chats WHERE username = ?', rawUsername)) {
      res.status(409).json({ error: 'Link username already taken' });
      return;
    }
    username = rawUsername;
  }

  const now = Date.now();
  const chatId = uuidv4();
  const inviteCode = crypto.randomBytes(6).toString('hex');
  const color = pickAvatarColor(title);

  runQuery(
    `INSERT INTO chats (id, type, title, username, description, avatar_url, avatar_color, invite_code, is_public, owner_id, created_at, updated_at)
     VALUES (?, 'group', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    chatId,
    title.slice(0, 80),
    username,
    description,
    avatarUrl,
    color,
    inviteCode,
    isPublic ? 1 : 0,
    req.userId,
    now,
    now
  );

  runQuery(
    `INSERT INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)`,
    chatId,
    req.userId,
    now
  );

  const uniqueMembers = Array.from(new Set(memberIds.filter((id) => id && id !== req.userId)));
  for (const mId of uniqueMembers) {
    if (queryOne('SELECT id FROM users WHERE id = ?', mId)) {
      runQuery(
        `INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
        chatId,
        mId,
        now
      );
    }
  }

  const creator = queryOne<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', req.userId);
  runQuery(
    `INSERT INTO messages (id, chat_id, sender_id, type, content, created_at, updated_at)
     VALUES (?, ?, ?, 'system', ?, ?, ?)`,
    uuidv4(),
    chatId,
    req.userId,
    `${creator?.display_name || 'User'} created the group "${title}"`,
    now,
    now
  );

  for (const mId of uniqueMembers) {
    emitToUser(mId, 'chat:new', formatChatForUser(chatId, mId));
  }

  res.status(201).json({ chat: formatChatForUser(chatId, req.userId!) });
});

router.post('/channel', (req: AuthRequest, res: Response) => {
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim().slice(0, 300);
  const avatarUrl = String(req.body.avatarUrl || '').trim();
  const rawUsername = req.body.username
    ? String(req.body.username).trim().replace(/^@/, '').toLowerCase()
    : '';
  const isPublic =
    req.body.isPublic !== undefined ? Boolean(req.body.isPublic) : Boolean(rawUsername);

  if (!title) {
    res.status(400).json({ error: 'Channel title is required' });
    return;
  }

  let username: string | null = null;
  if (isPublic) {
    if (!rawUsername || !/^[a-z0-9_]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Public channel requires a valid @username (3-32 chars: a-z, 0-9, _)' });
      return;
    }
    if (queryOne('SELECT id FROM chats WHERE username = ?', rawUsername)) {
      res.status(409).json({ error: 'Channel username already taken' });
      return;
    }
    username = rawUsername;
  }

  const now = Date.now();
  const chatId = uuidv4();
  const inviteCode = crypto.randomBytes(6).toString('hex');
  const color = pickAvatarColor(title);

  runQuery(
    `INSERT INTO chats (id, type, title, username, description, avatar_url, avatar_color, invite_code, is_public, owner_id, created_at, updated_at)
     VALUES (?, 'channel', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    chatId,
    title.slice(0, 80),
    username,
    description,
    avatarUrl,
    color,
    inviteCode,
    isPublic ? 1 : 0,
    req.userId,
    now,
    now
  );

  runQuery(
    `INSERT INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)`,
    chatId,
    req.userId,
    now
  );

  runQuery(
    `INSERT INTO messages (id, chat_id, sender_id, type, content, created_at, updated_at)
     VALUES (?, ?, ?, 'system', ?, ?, ?)`,
    uuidv4(),
    chatId,
    req.userId,
    `Channel "${title}" created`,
    now,
    now
  );

  res.status(201).json({ chat: formatChatForUser(chatId, req.userId!) });
});

router.post('/join', (req: AuthRequest, res: Response) => {
  const { chatId, inviteCode, username } = req.body || {};
  let chat: any;
  if (inviteCode) {
    chat = queryOne("SELECT * FROM chats WHERE invite_code = ? AND type IN ('group','channel')", String(inviteCode).trim());
  }
  if (!chat && username) {
    const clean = String(username).trim().replace(/^@/, '').toLowerCase();
    chat = queryOne(
      "SELECT * FROM chats WHERE username = ? AND is_public = 1 AND type IN ('group','channel')",
      clean
    );
  }
  if (!chat && chatId) {
    chat = queryOne(
      "SELECT * FROM chats WHERE id = ? AND is_public = 1 AND type IN ('group','channel')",
      String(chatId)
    );
  }

  if (!chat) {
    res.status(404).json({ error: 'Group or channel not found' });
    return;
  }

  const existing = queryOne(
    'SELECT * FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chat.id,
    req.userId
  );
  if (!existing) {
    runQuery(
      `INSERT INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
      chat.id,
      req.userId,
      Date.now()
    );
    if (chat.type === 'group') {
      const u = queryOne<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', req.userId);
      const msgId = uuidv4();
      const now = Date.now();
      runQuery(
        `INSERT INTO messages (id, chat_id, sender_id, type, content, created_at, updated_at)
         VALUES (?, ?, ?, 'system', ?, ?, ?)`,
        msgId,
        chat.id,
        req.userId,
        `${u?.display_name || 'Someone'} joined the group`,
        now,
        now
      );
      const msg = formatMessage(queryOne('SELECT * FROM messages WHERE id = ?', msgId), req.userId);
      emitToChat(chat.id, 'message:new', msg);
    }
  }

  res.json({ chat: formatChatForUser(chat.id, req.userId!) });
});

router.get('/:chatId', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const chat = formatChatForUser(chatId, req.userId!);
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }

  const members = queryAll(
    `SELECT u.*, cm.role, cm.joined_at FROM chat_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.chat_id = ?
     ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.is_online DESC, u.display_name ASC`,
    chatId
  ).map((m) => ({
    ...sanitizeUserForViewer(m, req.userId),
    role: m.role,
    joinedAt: m.joined_at,
  }));

  res.json({ chat, members });
});

router.patch('/:chatId', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const member = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!member) {
    res.status(403).json({ error: 'Not a member' });
    return;
  }

  const chat = queryOne<any>('SELECT * FROM chats WHERE id = ?', chatId);
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }

  if (req.body.autoDeleteSeconds !== undefined) {
    const secs = Math.max(0, Number(req.body.autoDeleteSeconds) || 0);
    runQuery('UPDATE chats SET auto_delete_seconds = ? WHERE id = ?', secs, chatId);
  }

  if (chat.type === 'group' || chat.type === 'channel') {
    if (member.role !== 'owner' && member.role !== 'admin') {
      res.status(403).json({ error: 'Admin permission required' });
      return;
    }
    if (req.body.title !== undefined && String(req.body.title).trim()) {
      runQuery('UPDATE chats SET title = ? WHERE id = ?', String(req.body.title).trim().slice(0, 80), chatId);
    }
    if (req.body.description !== undefined) {
      runQuery('UPDATE chats SET description = ? WHERE id = ?', String(req.body.description).trim().slice(0, 300), chatId);
    }
    if (req.body.avatarUrl !== undefined) {
      runQuery('UPDATE chats SET avatar_url = ? WHERE id = ?', String(req.body.avatarUrl).trim(), chatId);
    }
    if (chat.type === 'group' && req.body.slowModeSeconds !== undefined) {
      const slow = Math.max(0, Math.min(3600, Number(req.body.slowModeSeconds) || 0));
      runQuery('UPDATE chats SET slow_mode_seconds = ? WHERE id = ?', slow, chatId);
    }
    if (req.body.isPublic !== undefined || req.body.username !== undefined) {
      const nextPublic =
        req.body.isPublic !== undefined ? Boolean(req.body.isPublic) : Boolean(chat.is_public);
      if (!nextPublic) {
        runQuery('UPDATE chats SET is_public = 0, username = NULL WHERE id = ?', chatId);
      } else {
        const nextUser =
          req.body.username !== undefined
            ? String(req.body.username).trim().replace(/^@/, '').toLowerCase()
            : String(chat.username || '').toLowerCase();
        if (!nextUser || !/^[a-z0-9_]{3,32}$/.test(nextUser)) {
          res.status(400).json({ error: 'Public group/channel requires a valid @username (3-32 chars)' });
          return;
        }
        const conflict = queryOne('SELECT id FROM chats WHERE username = ? AND id != ?', nextUser, chatId);
        if (conflict) {
          res.status(409).json({ error: 'Link username already taken' });
          return;
        }
        runQuery('UPDATE chats SET is_public = 1, username = ? WHERE id = ?', nextUser, chatId);
      }
    }
  }

  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  for (const m of members) {
    emitToUser(m.user_id, 'chat:updated', formatChatForUser(chatId, m.user_id));
  }

  res.json({ chat: formatChatForUser(chatId, req.userId!) });
});

router.post('/:chatId/revoke-invite', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const member = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!member || (member.role !== 'owner' && member.role !== 'admin')) {
    res.status(403).json({ error: 'Admin permission required' });
    return;
  }
  const chat = queryOne<any>('SELECT * FROM chats WHERE id = ?', chatId);
  if (!chat || (chat.type !== 'group' && chat.type !== 'channel')) {
    res.status(404).json({ error: 'Group or channel not found' });
    return;
  }

  const nextCode = crypto.randomBytes(6).toString('hex');
  runQuery('UPDATE chats SET invite_code = ? WHERE id = ?', nextCode, chatId);

  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  for (const m of members) {
    emitToUser(m.user_id, 'chat:updated', formatChatForUser(chatId, m.user_id));
  }

  res.json({ chat: formatChatForUser(chatId, req.userId!), inviteCode: nextCode });
});

router.patch('/:chatId/members/:userId/role', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const targetUserId = String(req.params.userId);
  const nextRole = String(req.body.role || '');

  if (nextRole !== 'admin' && nextRole !== 'member') {
    res.status(400).json({ error: 'Role must be admin or member' });
    return;
  }

  const me = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!me || (me.role !== 'owner' && me.role !== 'admin')) {
    res.status(403).json({ error: 'Admin permission required' });
    return;
  }

  const target = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    targetUserId
  );
  if (!target) {
    res.status(404).json({ error: 'Member not found' });
    return;
  }
  if (target.role === 'owner') {
    res.status(403).json({ error: 'Cannot change owner role' });
    return;
  }
  if (me.role !== 'owner' && target.role === 'admin' && nextRole === 'member') {
    res.status(403).json({ error: 'Only the owner can demote another admin' });
    return;
  }

  runQuery('UPDATE chat_members SET role = ? WHERE chat_id = ? AND user_id = ?', nextRole, chatId, targetUserId);

  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  for (const m of members) {
    emitToUser(m.user_id, 'chat:updated', formatChatForUser(chatId, m.user_id));
  }

  res.json({ ok: true, role: nextRole });
});

router.patch('/:chatId/settings', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const existing = queryOne(
    'SELECT * FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!existing) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }

  if (req.body.pinned !== undefined) {
    runQuery('UPDATE chat_members SET pinned = ? WHERE chat_id = ? AND user_id = ?', req.body.pinned ? 1 : 0, chatId, req.userId);
  }
  if (req.body.muted !== undefined) {
    runQuery('UPDATE chat_members SET muted = ? WHERE chat_id = ? AND user_id = ?', req.body.muted ? 1 : 0, chatId, req.userId);
  }
  if (req.body.archived !== undefined) {
    runQuery('UPDATE chat_members SET archived = ? WHERE chat_id = ? AND user_id = ?', req.body.archived ? 1 : 0, chatId, req.userId);
  }
  if (req.body.unreadMark !== undefined) {
    runQuery('UPDATE chat_members SET unread_mark = ? WHERE chat_id = ? AND user_id = ?', req.body.unreadMark ? 1 : 0, chatId, req.userId);
  }
  if (req.body.folder !== undefined) {
    runQuery('UPDATE chat_members SET folder = ? WHERE chat_id = ? AND user_id = ?', String(req.body.folder), chatId, req.userId);
  }

  res.json({ chat: formatChatForUser(chatId, req.userId!) });
});

router.post('/:chatId/members', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const membership = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Not a member' });
    return;
  }
  const userIds: string[] = Array.isArray(req.body.userIds) ? req.body.userIds : [req.body.userId].filter(Boolean);
  const now = Date.now();
  for (const uid of userIds) {
    if (queryOne('SELECT id FROM users WHERE id = ?', uid)) {
      runQuery(
        `INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
        chatId,
        uid,
        now
      );
      emitToUser(uid, 'chat:new', formatChatForUser(chatId, uid));
    }
  }
  res.json({ ok: true });
});

router.delete('/:chatId/members/:userId', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const userId = String(req.params.userId);
  const me = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!me) {
    res.status(403).json({ error: 'Not a member' });
    return;
  }
  if (userId !== req.userId && me.role !== 'owner' && me.role !== 'admin') {
    res.status(403).json({ error: 'Only admins can remove members' });
    return;
  }
  if (userId !== req.userId) {
    const target = queryOne<{ role: string }>(
      'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
      chatId,
      userId
    );
    if (target?.role === 'owner') {
      res.status(403).json({ error: 'Cannot remove the owner' });
      return;
    }
    if (me.role !== 'owner' && target?.role === 'admin') {
      res.status(403).json({ error: 'Only the owner can remove an admin' });
      return;
    }
  }
  runQuery('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?', chatId, userId);
  emitToUser(userId, 'chat:removed', { chatId });
  const remaining = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  for (const m of remaining) {
    emitToUser(m.user_id, 'chat:updated', formatChatForUser(chatId, m.user_id));
  }
  res.json({ ok: true });
});

router.delete('/:chatId/history', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  runQuery(
    'UPDATE chat_members SET cleared_before = ?, unread_mark = 0 WHERE chat_id = ? AND user_id = ?',
    Date.now(),
    chatId,
    req.userId
  );
  res.json({ ok: true });
});

router.delete('/:chatId', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const forEveryone = req.query.forEveryone === 'true';

  const chat = queryOne<any>('SELECT * FROM chats WHERE id = ?', chatId);
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }

  const membership = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Not a member' });
    return;
  }

  // Saved Messages can only have its history cleared, never deleted
  if (chat.type === 'saved') {
    runQuery(
      'UPDATE chat_members SET cleared_before = ?, unread_mark = 0 WHERE chat_id = ? AND user_id = ?',
      Date.now(),
      chatId,
      req.userId
    );
    res.json({ ok: true, clearedOnly: true });
    return;
  }

  if (chat.type === 'private') {
    if (forEveryone) {
      const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
      runQuery('DELETE FROM chats WHERE id = ?', chatId);
      for (const m of members) {
        emitToUser(m.user_id, 'chat:removed', { chatId });
      }
    } else {
      runQuery(
        'UPDATE chat_members SET cleared_before = ?, hidden = 1, pinned = 0, unread_mark = 0 WHERE chat_id = ? AND user_id = ?',
        Date.now(),
        chatId,
        req.userId
      );
      emitToUser(req.userId!, 'chat:removed', { chatId });
    }
    res.json({ ok: true });
    return;
  }

  // Group or Channel
  if (forEveryone && (membership.role === 'owner' || membership.role === 'admin')) {
    const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
    runQuery('DELETE FROM chats WHERE id = ?', chatId);
    for (const m of members) {
      emitToUser(m.user_id, 'chat:removed', { chatId });
    }
  } else {
    runQuery('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?', chatId, req.userId);
    emitToUser(req.userId!, 'chat:removed', { chatId });
  }
  res.json({ ok: true });
});

router.get('/:chatId/media', (req: AuthRequest, res: Response) => {
  const { chatId } = req.params;
  const category = String(req.query.category || 'photos');
  const member = queryOne<{ cleared_before: number }>(
    'SELECT cleared_before FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!member) {
    res.status(403).json({ error: 'Not a member' });
    return;
  }

  let whereType = "type = 'image'";
  if (category === 'videos') whereType = "type IN ('video','video_note')";
  else if (category === 'voice') whereType = "type IN ('voice','audio')";
  else if (category === 'files') whereType = "type = 'file'";
  else if (category === 'links') whereType = "(content LIKE '%http://%' OR content LIKE '%https://%')";

  const rows = queryAll(
    `SELECT * FROM messages
     WHERE chat_id = ? AND is_deleted = 0 AND created_at > ?
       AND (expires_at = 0 OR expires_at > ?)
       AND deleted_for_users NOT LIKE ?
       AND ${whereType}
     ORDER BY created_at DESC LIMIT 100`,
    chatId,
    member.cleared_before || 0,
    Date.now(),
    `%"${req.userId}"%`
  );

  res.json({ items: rows.map((r) => formatMessage(r, req.userId)) });
});

router.get('/:chatId/search', (req: AuthRequest, res: Response) => {
  const { chatId } = req.params;
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ messages: [] });
    return;
  }
  const member = queryOne<{ cleared_before: number }>(
    'SELECT cleared_before FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!member) {
    res.status(403).json({ error: 'Not a member' });
    return;
  }

  const rows = queryAll(
    `SELECT * FROM messages
     WHERE chat_id = ? AND is_deleted = 0 AND created_at > ?
       AND (expires_at = 0 OR expires_at > ?)
       AND deleted_for_users NOT LIKE ?
       AND (content LIKE ? OR media_name LIKE ?)
     ORDER BY created_at DESC LIMIT 50`,
    chatId,
    member.cleared_before || 0,
    Date.now(),
    `%"${req.userId}"%`,
    `%${q}%`,
    `%${q}%`
  );

  res.json({ messages: rows.map((r) => formatMessage(r, req.userId)) });
});

export default router;
