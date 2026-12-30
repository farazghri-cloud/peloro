import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import {
  normalizePhone,
  parseLastSeenExceptions,
  queryAll,
  queryOne,
  runQuery,
  sanitizeUser,
  sanitizeUserForViewer,
} from '../db/database';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { broadcastUserPresence, emitToUser, formatChatForUser, getSocketServer } from '../services/chatHelper';
import { safeDeleteUploadIfUnused } from '../services/mediaStorage';

function getUserPhotosFormatted(userId: string) {
  return queryAll<any>(
    `SELECT id, user_id, url, is_main, created_at
     FROM user_photos
     WHERE user_id = ?
     ORDER BY is_main DESC, created_at DESC
     LIMIT 30`,
    userId
  ).map((p) => ({
    id: p.id,
    userId: p.user_id,
    url: p.url,
    isMain: Boolean(p.is_main),
    createdAt: p.created_at,
  }));
}

const router = Router();
router.use(authMiddleware);

// Privacy-safe global lookup: only matches exact @username or exact normalized phone number
router.get('/search', (req: AuthRequest, res: Response) => {
  const raw = String(req.query.q || '').trim();
  if (!raw) {
    res.json({ users: [], publicChats: [] });
    return;
  }

  const cleanUsername = raw.replace(/^@/, '').toLowerCase();
  const cleanPhone = normalizePhone(raw);

  const users = queryAll(
    `SELECT * FROM users
     WHERE id != ? AND is_banned = 0
       AND (
         (LOWER(username) = ? AND LENGTH(?) >= 3)
         OR (phone != '' AND phone = ? AND LENGTH(?) >= 7)
       )
     LIMIT 5`,
    req.userId,
    cleanUsername,
    cleanUsername,
    cleanPhone,
    cleanPhone
  );

  const publicChats =
    cleanUsername.length >= 3
      ? queryAll(
          `SELECT c.*, (SELECT COUNT(*) FROM chat_members cm WHERE cm.chat_id = c.id) AS member_count,
                  EXISTS(SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = ?) AS is_member
           FROM chats c
           WHERE c.type IN ('group','channel') AND c.is_public = 1 AND c.username IS NOT NULL AND LOWER(c.username) = ?
           LIMIT 5`,
          req.userId,
          cleanUsername
        )
      : [];

  res.json({
    users: users.map((u) => sanitizeUserForViewer(u, req.userId)),
    publicChats: publicChats.map((c) => ({
      id: c.id,
      type: c.type,
      title: c.title,
      username: c.username || '',
      description: c.description || '',
      avatarUrl: c.avatar_url || '',
      avatarColor: c.avatar_color || '#65aadd',
      memberCount: c.member_count || 0,
      isMember: Boolean(c.is_member),
    })),
  });
});

router.patch('/me', (req: AuthRequest, res: Response) => {
  const displayName = req.body.displayName !== undefined ? String(req.body.displayName).trim() : undefined;
  const bio = req.body.bio !== undefined ? String(req.body.bio).trim().slice(0, 200) : undefined;
  const phone = req.body.phone !== undefined ? String(req.body.phone).trim().slice(0, 32) : undefined;
  const avatarUrl = req.body.avatarUrl !== undefined ? String(req.body.avatarUrl).trim() : undefined;
  const lastSeenPrivacy = req.body.lastSeenPrivacy !== undefined ? String(req.body.lastSeenPrivacy) : undefined;
  const rawUsername = req.body.username !== undefined
    ? String(req.body.username).trim().replace(/^@/, '').toLowerCase()
    : undefined;

  if (rawUsername !== undefined) {
    if (!/^[a-z0-9_]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Invalid username format' });
      return;
    }
    const taken = queryOne('SELECT id FROM users WHERE username = ? AND id != ?', rawUsername, req.userId);
    if (taken) {
      res.status(409).json({ error: 'Username already taken' });
      return;
    }
    runQuery('UPDATE users SET username = ? WHERE id = ?', rawUsername, req.userId);
  }
  if (displayName !== undefined && displayName.length > 0) {
    runQuery('UPDATE users SET display_name = ? WHERE id = ?', displayName.slice(0, 64), req.userId);
  }
  if (bio !== undefined) {
    runQuery('UPDATE users SET bio = ? WHERE id = ?', bio, req.userId);
  }
  if (phone !== undefined) {
    runQuery('UPDATE users SET phone = ? WHERE id = ?', phone, req.userId);
  }
  if (avatarUrl !== undefined) {
    runQuery('UPDATE users SET avatar_url = ? WHERE id = ?', avatarUrl, req.userId);
    if (avatarUrl) {
      const existingPhoto = queryOne<{ id: string }>(
        'SELECT id FROM user_photos WHERE user_id = ? AND url = ?',
        req.userId,
        avatarUrl
      );
      runQuery('UPDATE user_photos SET is_main = 0 WHERE user_id = ?', req.userId);
      if (existingPhoto) {
        runQuery('UPDATE user_photos SET is_main = 1 WHERE id = ?', existingPhoto.id);
      } else {
        runQuery(
          'INSERT INTO user_photos (id, user_id, url, is_main, created_at) VALUES (?, ?, ?, 1, ?)',
          uuidv4(),
          req.userId,
          avatarUrl,
          Date.now()
        );
      }
    }
    getSocketServer()?.emit('user:avatar', { userId: req.userId, avatarUrl });
  }
  let presenceChanged = false;
  if (lastSeenPrivacy && ['everyone', 'contacts', 'nobody'].includes(lastSeenPrivacy)) {
    runQuery('UPDATE users SET last_seen_privacy = ? WHERE id = ?', lastSeenPrivacy, req.userId);
    presenceChanged = true;
  }
  if (Array.isArray(req.body.lastSeenExceptions)) {
    const cleanIds = Array.from(
      new Set(req.body.lastSeenExceptions.map((x: any) => String(x)).filter((id: string) => id && id !== req.userId))
    );
    runQuery('UPDATE users SET last_seen_exceptions = ? WHERE id = ?', JSON.stringify(cleanIds), req.userId);
    presenceChanged = true;
  }
  if (presenceChanged) {
    broadcastUserPresence(req.userId!);
  }
  if (req.body.notifyPrivate !== undefined) {
    runQuery('UPDATE users SET notify_private = ? WHERE id = ?', req.body.notifyPrivate ? 1 : 0, req.userId);
  }
  if (req.body.notifyGroups !== undefined) {
    runQuery('UPDATE users SET notify_groups = ? WHERE id = ?', req.body.notifyGroups ? 1 : 0, req.userId);
  }
  if (req.body.notifyChannels !== undefined) {
    runQuery('UPDATE users SET notify_channels = ? WHERE id = ?', req.body.notifyChannels ? 1 : 0, req.userId);
  }
  if (req.body.statusEmoji !== undefined) {
    const emoji = String(req.body.statusEmoji || '').trim().slice(0, 8);
    runQuery('UPDATE users SET status_emoji = ? WHERE id = ?', emoji, req.userId);
    getSocketServer()?.emit('user:status', { userId: req.userId, statusEmoji: emoji });
  }
  if (req.body.avatarColor !== undefined) {
    const col = String(req.body.avatarColor || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(col)) {
      runQuery('UPDATE users SET avatar_color = ? WHERE id = ?', col, req.userId);
      getSocketServer()?.emit('user:avatar_color', { userId: req.userId, avatarColor: col });
    }
  }

  const updated = queryOne('SELECT * FROM users WHERE id = ?', req.userId);
  res.json({ user: sanitizeUser(updated) });
});

router.get('/me/contacts', (req: AuthRequest, res: Response) => {
  const rows = queryAll(
    `SELECT u.*, c.nickname FROM contacts c
     JOIN users u ON u.id = c.contact_id
     WHERE c.user_id = ?
     ORDER BY u.is_online DESC, u.display_name ASC`,
    req.userId
  );
  res.json({
    contacts: rows.map((r) => ({ ...sanitizeUserForViewer(r, req.userId), nickname: r.nickname || '' })),
  });
});

router.get('/me/privacy', (req: AuthRequest, res: Response) => {
  const me = queryOne<any>('SELECT last_seen_privacy, last_seen_exceptions FROM users WHERE id = ?', req.userId);
  const privacy = me?.last_seen_privacy || 'everyone';
  const ids = parseLastSeenExceptions(me?.last_seen_exceptions);
  const exceptions = ids
    .map((id) => queryOne('SELECT * FROM users WHERE id = ? AND is_banned = 0', id))
    .filter(Boolean)
    .map((u) => sanitizeUserForViewer(u, req.userId));
  res.json({ lastSeenPrivacy: privacy, exceptions });
});

router.patch('/me/privacy', (req: AuthRequest, res: Response) => {
  const privacy = req.body.lastSeenPrivacy !== undefined ? String(req.body.lastSeenPrivacy) : undefined;
  const exceptionIds = Array.isArray(req.body.exceptionIds) ? req.body.exceptionIds : undefined;

  if (privacy && ['everyone', 'contacts', 'nobody'].includes(privacy)) {
    runQuery('UPDATE users SET last_seen_privacy = ? WHERE id = ?', privacy, req.userId);
  }
  if (exceptionIds !== undefined) {
    const cleanIds = Array.from(
      new Set(exceptionIds.map((x: any) => String(x)).filter((id: string) => id && id !== req.userId))
    );
    runQuery('UPDATE users SET last_seen_exceptions = ? WHERE id = ?', JSON.stringify(cleanIds), req.userId);
  }

  broadcastUserPresence(req.userId!);

  const updated = queryOne<any>('SELECT * FROM users WHERE id = ?', req.userId);
  const ids = parseLastSeenExceptions(updated?.last_seen_exceptions);
  const exceptions = ids
    .map((id) => queryOne('SELECT * FROM users WHERE id = ? AND is_banned = 0', id))
    .filter(Boolean)
    .map((u) => sanitizeUserForViewer(u, req.userId));

  res.json({
    user: sanitizeUser(updated),
    lastSeenPrivacy: updated?.last_seen_privacy || 'everyone',
    exceptions,
  });
});

router.post('/me/contacts', (req: AuthRequest, res: Response) => {
  const contactId = String(req.body.contactId || '');
  const nickname = String(req.body.nickname || '').trim();
  if (!contactId || contactId === req.userId) {
    res.status(400).json({ error: 'Invalid contact' });
    return;
  }
  const target = queryOne('SELECT id FROM users WHERE id = ?', contactId);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  runQuery(
    `INSERT INTO contacts (user_id, contact_id, nickname, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, contact_id) DO UPDATE SET nickname = excluded.nickname`,
    req.userId,
    contactId,
    nickname,
    Date.now()
  );
  res.json({ ok: true });
});

router.delete('/me/contacts/:contactId', (req: AuthRequest, res: Response) => {
  runQuery('DELETE FROM contacts WHERE user_id = ? AND contact_id = ?', req.userId, req.params.contactId);
  res.json({ ok: true });
});

router.get('/me/blocked', (req: AuthRequest, res: Response) => {
  const rows = queryAll(
    `SELECT u.* FROM blocked_users b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ?`,
    req.userId
  );
  res.json({ blocked: rows.map(sanitizeUser) });
});

function notifyPrivateChatBlockChange(userA: string, userB: string) {
  const dm = queryOne<{ id: string }>(
    `SELECT c.id FROM chats c
     JOIN chat_members m1 ON m1.chat_id = c.id AND m1.user_id = ?
     JOIN chat_members m2 ON m2.chat_id = c.id AND m2.user_id = ?
     WHERE c.type = 'private' LIMIT 1`,
    userA,
    userB
  );
  if (dm) {
    const forA = formatChatForUser(dm.id, userA);
    const forB = formatChatForUser(dm.id, userB);
    if (forA) emitToUser(userA, 'chat:updated', forA);
    if (forB) emitToUser(userB, 'chat:updated', forB);
  }
}

router.post('/me/blocked/:targetId', (req: AuthRequest, res: Response) => {
  const targetId = String(req.params.targetId);
  runQuery(
    'INSERT OR IGNORE INTO blocked_users (user_id, blocked_id, created_at) VALUES (?, ?, ?)',
    req.userId,
    targetId,
    Date.now()
  );
  notifyPrivateChatBlockChange(req.userId!, targetId);
  res.json({ ok: true });
});

router.delete('/me/blocked/:targetId', (req: AuthRequest, res: Response) => {
  const targetId = String(req.params.targetId);
  runQuery('DELETE FROM blocked_users WHERE user_id = ? AND blocked_id = ?', req.userId, targetId);
  notifyPrivateChatBlockChange(req.userId!, targetId);
  res.json({ ok: true });
});

// ---- Multi-Photo User Profile Gallery (Telegram-style) ----
router.post('/me/photos', (req: AuthRequest, res: Response) => {
  const url = String(req.body.url || '').trim();
  if (!url) {
    res.status(400).json({ error: 'Photo url is required' });
    return;
  }

  const countRow = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM user_photos WHERE user_id = ?', req.userId);
  if (countRow && countRow.cnt >= 20) {
    res.status(400).json({ error: 'Maximum 20 profile photos allowed' });
    return;
  }

  const id = uuidv4();
  const now = Date.now();
  runQuery('UPDATE user_photos SET is_main = 0 WHERE user_id = ?', req.userId);
  runQuery(
    'INSERT INTO user_photos (id, user_id, url, is_main, created_at) VALUES (?, ?, ?, 1, ?)',
    id,
    req.userId,
    url,
    now
  );
  runQuery('UPDATE users SET avatar_url = ? WHERE id = ?', url, req.userId);
  getSocketServer()?.emit('user:avatar', { userId: req.userId, avatarUrl: url });

  const updated = queryOne('SELECT * FROM users WHERE id = ?', req.userId);
  res.status(201).json({
    photo: { id, userId: req.userId, url, isMain: true, createdAt: now },
    photos: getUserPhotosFormatted(req.userId!),
    user: sanitizeUser(updated),
  });
});

router.patch('/me/photos/:photoId/main', (req: AuthRequest, res: Response) => {
  const photoId = String(req.params.photoId);
  const photo = queryOne<any>(
    'SELECT * FROM user_photos WHERE id = ? AND user_id = ?',
    photoId,
    req.userId
  );
  if (!photo) {
    res.status(404).json({ error: 'Photo not found' });
    return;
  }

  runQuery('UPDATE user_photos SET is_main = 0 WHERE user_id = ?', req.userId);
  runQuery('UPDATE user_photos SET is_main = 1 WHERE id = ?', photoId);
  runQuery('UPDATE users SET avatar_url = ? WHERE id = ?', photo.url, req.userId);
  getSocketServer()?.emit('user:avatar', { userId: req.userId, avatarUrl: photo.url });

  const updated = queryOne('SELECT * FROM users WHERE id = ?', req.userId);
  res.json({
    photos: getUserPhotosFormatted(req.userId!),
    user: sanitizeUser(updated),
  });
});

router.delete('/me/photos/:photoId', (req: AuthRequest, res: Response) => {
  const photoId = String(req.params.photoId);
  const photo = queryOne<any>(
    'SELECT * FROM user_photos WHERE id = ? AND user_id = ?',
    photoId,
    req.userId
  );
  if (!photo) {
    res.status(404).json({ error: 'Photo not found' });
    return;
  }

  runQuery('DELETE FROM user_photos WHERE id = ? AND user_id = ?', photoId, req.userId);

  let nextMainUrl: string | null = null;
  if (photo.is_main) {
    const nextPhoto = queryOne<any>(
      'SELECT * FROM user_photos WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      req.userId
    );
    if (nextPhoto) {
      runQuery('UPDATE user_photos SET is_main = 1 WHERE id = ?', nextPhoto.id);
      nextMainUrl = nextPhoto.url;
    } else {
      nextMainUrl = '';
    }
    runQuery('UPDATE users SET avatar_url = ? WHERE id = ?', nextMainUrl, req.userId);
    getSocketServer()?.emit('user:avatar', { userId: req.userId, avatarUrl: nextMainUrl });
  }

  if (photo.url) safeDeleteUploadIfUnused(photo.url);

  const updated = queryOne('SELECT * FROM users WHERE id = ?', req.userId);
  res.json({
    photos: getUserPhotosFormatted(req.userId!),
    user: sanitizeUser(updated),
  });
});

router.get('/:id/photos', (req: AuthRequest, res: Response) => {
  const targetId = String(req.params.id);
  const target = queryOne<any>('SELECT id, avatar_url FROM users WHERE id = ?', targetId);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  // Respect Telegram privacy: blocked users cannot view profile photos
  if (targetId !== req.userId) {
    const blockedByTarget = queryOne(
      'SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?',
      targetId,
      req.userId
    );
    if (blockedByTarget) {
      res.json({ photos: [] });
      return;
    }
  }

  const photos = getUserPhotosFormatted(targetId);
  res.json({ photos });
});

router.get('/:id', (req: AuthRequest, res: Response) => {
  const u = queryOne('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!u) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: sanitizeUserForViewer(u, req.userId) });
});

export default router;
