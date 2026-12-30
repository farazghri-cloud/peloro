import { Router, Response } from 'express';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import {
  getAppSetting,
  queryAll,
  queryOne,
  runQuery,
  sanitizeUser,
  setAppSetting,
} from '../db/database';
import { adminMiddleware, authMiddleware, AuthRequest } from '../middleware/auth';
import { emitToUser, formatChatForUser, formatMessage } from '../services/chatHelper';
import { sendPushToUser } from '../services/pushService';
import {
  enforceMediaRetentionPolicy,
  getMediaRetentionMode,
  purgeOrphanUploads,
} from '../services/mediaStorage';

const router = Router();
router.use(authMiddleware, adminMiddleware);

function computeUploadBytes(): number {
  try {
    const files = fs.readdirSync(config.uploadDir);
    let total = 0;
    for (const f of files) {
      const st = fs.statSync(path.join(config.uploadDir, f));
      if (st.isFile()) total += st.size;
    }
    return total;
  } catch {
    return 0;
  }
}

router.get('/stats', (_req: AuthRequest, res: Response) => {
  const totalUsers = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users')?.cnt || 0;
  const onlineUsers = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users WHERE is_online = 1')?.cnt || 0;
  const bannedUsers = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users WHERE is_banned = 1')?.cnt || 0;
  const totalChats = queryOne<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM chats WHERE type != 'saved'")?.cnt || 0;
  const totalGroups = queryOne<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM chats WHERE type = 'group'")?.cnt || 0;
  const totalChannels = queryOne<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM chats WHERE type = 'channel'")?.cnt || 0;
  const totalMessages = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM messages WHERE is_deleted = 0')?.cnt || 0;
  const totalCalls = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM calls')?.cnt || 0;

  res.json({
    stats: {
      totalUsers,
      onlineUsers,
      bannedUsers,
      totalChats,
      totalGroups,
      totalChannels,
      totalMessages,
      totalCalls,
      uploadBytes: computeUploadBytes(),
      registrationEnabled: getAppSetting('registration_enabled', 'true') === 'true',
      mediaRetentionMode: getMediaRetentionMode(),
    },
  });
});

router.get('/users', (_req: AuthRequest, res: Response) => {
  const rows = queryAll<any>(
    `SELECT u.*,
            (SELECT COUNT(*) FROM messages m WHERE m.sender_id = u.id AND m.is_deleted = 0) AS message_count
     FROM users u
     ORDER BY u.is_admin DESC, u.created_at DESC`
  );
  res.json({
    users: rows.map((u) => ({
      ...sanitizeUser(u),
      messageCount: u.message_count || 0,
    })),
  });
});

router.patch('/users/:id', (req: AuthRequest, res: Response) => {
  const targetId = String(req.params.id);
  const target = queryOne<any>('SELECT * FROM users WHERE id = ?', targetId);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  if (req.body.isAdmin !== undefined) {
    if (targetId === req.userId && !req.body.isAdmin) {
      res.status(400).json({ error: 'Cannot remove your own admin role' });
      return;
    }
    runQuery('UPDATE users SET is_admin = ? WHERE id = ?', req.body.isAdmin ? 1 : 0, targetId);
  }

  if (req.body.verified !== undefined) {
    runQuery('UPDATE users SET verified = ? WHERE id = ?', req.body.verified ? 1 : 0, targetId);
  }

  if (req.body.isBanned !== undefined) {
    if (targetId === req.userId) {
      res.status(400).json({ error: 'Cannot ban yourself' });
      return;
    }
    const ban = req.body.isBanned ? 1 : 0;
    runQuery('UPDATE users SET is_banned = ? WHERE id = ?', ban, targetId);
    if (ban) {
      runQuery('DELETE FROM sessions WHERE user_id = ?', targetId);
      emitToUser(targetId, 'account:banned', { reason: 'Suspended by administrator' });
    }
  }

  const updated = queryOne('SELECT * FROM users WHERE id = ?', targetId);
  res.json({ user: sanitizeUser(updated) });
});

router.post('/users/:id/reset-password', async (req: AuthRequest, res: Response) => {
  const targetId = String(req.params.id);
  const newPassword = String(req.body.newPassword || '');
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  const hash = await bcrypt.hash(newPassword, 10);
  runQuery('UPDATE users SET password_hash = ? WHERE id = ?', hash, targetId);
  res.json({ ok: true });
});

router.delete('/users/:id', (req: AuthRequest, res: Response) => {
  const targetId = String(req.params.id);
  if (targetId === req.userId) {
    res.status(400).json({ error: 'Cannot delete your own admin account' });
    return;
  }

  // Find private DM peers before deletion so they update live to "Deleted Account"
  const dmPeers = queryAll<{ chat_id: string; peer_id: string }>(
    `SELECT c.id AS chat_id, cm2.user_id AS peer_id
     FROM chats c
     JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
     JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id != ?
     WHERE c.type = 'private'`,
    targetId,
    targetId
  );

  emitToUser(targetId, 'account:banned', { reason: 'Account deleted by administrator' });
  runQuery("DELETE FROM chats WHERE type = 'saved' AND owner_id = ?", targetId);
  runQuery('DELETE FROM sessions WHERE user_id = ?', targetId);
  runQuery('DELETE FROM users WHERE id = ?', targetId);

  for (const row of dmPeers) {
    const updatedChat = formatChatForUser(row.chat_id, row.peer_id);
    if (updatedChat) {
      emitToUser(row.peer_id, 'chat:updated', updatedChat);
    }
  }

  res.json({ ok: true });
});

router.get('/chats', (_req: AuthRequest, res: Response) => {
  const rows = queryAll<any>(
    `SELECT c.*,
            u.display_name AS owner_name,
            u.username AS owner_username,
            (SELECT COUNT(*) FROM chat_members cm WHERE cm.chat_id = c.id) AS member_count,
            (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.is_deleted = 0) AS message_count
     FROM chats c
     LEFT JOIN users u ON u.id = c.owner_id
     WHERE c.type IN ('group', 'channel')
     ORDER BY c.created_at DESC`
  );
  res.json({
    chats: rows.map((c) => ({
      id: c.id,
      type: c.type,
      title: c.title,
      username: c.username || '',
      description: c.description || '',
      avatarColor: c.avatar_color || '#65aadd',
      ownerName: c.owner_name || 'System',
      ownerUsername: c.owner_username || '',
      memberCount: c.member_count || 0,
      messageCount: c.message_count || 0,
      createdAt: c.created_at,
    })),
  });
});

router.post('/chats/:chatId/join', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const chat = queryOne("SELECT id FROM chats WHERE id = ? AND type IN ('group','channel')", chatId);
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }
  runQuery(
    `INSERT INTO chat_members (chat_id, user_id, role, joined_at)
     VALUES (?, ?, 'admin', ?)
     ON CONFLICT(chat_id, user_id) DO UPDATE SET role = 'admin'`,
    chatId,
    req.userId,
    Date.now()
  );
  res.json({ chat: formatChatForUser(chatId, req.userId!) });
});

router.delete('/chats/:chatId', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  runQuery('DELETE FROM chats WHERE id = ?', chatId);
  for (const m of members) {
    emitToUser(m.user_id, 'chat:removed', { chatId });
  }
  res.json({ ok: true });
});

router.patch('/settings', (req: AuthRequest, res: Response) => {
  if (req.body.registrationEnabled !== undefined) {
    setAppSetting('registration_enabled', req.body.registrationEnabled ? 'true' : 'false');
  }
  if (
    req.body.mediaRetentionMode !== undefined &&
    ['delivery', '24h', '7d', 'keep'].includes(String(req.body.mediaRetentionMode))
  ) {
    setAppSetting('media_retention_mode', String(req.body.mediaRetentionMode));
    enforceMediaRetentionPolicy();
  }
  res.json({
    registrationEnabled: getAppSetting('registration_enabled', 'true') === 'true',
    mediaRetentionMode: getMediaRetentionMode(),
    uploadBytes: computeUploadBytes(),
  });
});

router.post('/cleanup-media', (_req: AuthRequest, res: Response) => {
  const result = purgeOrphanUploads();
  res.json({
    ok: true,
    deletedFiles: result.deletedFiles,
    freedBytes: result.freedBytes,
    uploadBytes: computeUploadBytes(),
  });
});

router.post('/broadcast', (req: AuthRequest, res: Response) => {
  const content = String(req.body.content || '').trim();
  if (!content) {
    res.status(400).json({ error: 'Broadcast message cannot be empty' });
    return;
  }

  const savedChats = queryAll<{ id: string; owner_id: string }>(
    `SELECT id, owner_id FROM chats WHERE type = 'saved' AND owner_id IS NOT NULL`
  );
  const now = Date.now();
  let delivered = 0;

  for (const sc of savedChats) {
    const msgId = uuidv4();
    runQuery(
      `INSERT INTO messages (id, chat_id, sender_id, type, content, forward_sender_name, created_at, updated_at)
       VALUES (?, ?, ?, 'text', ?, 'Peloro Admin', ?, ?)`,
      msgId,
      sc.id,
      req.userId,
      `📢 **اعلان مدیریت:**\n\n${content}`,
      now,
      now
    );
    runQuery('UPDATE chats SET updated_at = ? WHERE id = ?', now, sc.id);
    const row = queryOne('SELECT * FROM messages WHERE id = ?', msgId);
    emitToUser(sc.owner_id, 'message:new', formatMessage(row, sc.owner_id));
    sendPushToUser(sc.owner_id, {
      title: 'Peloro — اعلان مدیریت',
      body: content.slice(0, 140),
      chatId: sc.id,
      tag: 'peloro-broadcast',
    }).catch(() => {});
    delivered++;
  }

  res.json({ ok: true, delivered });
});

export default router;
