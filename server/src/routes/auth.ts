import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import {
  getAppSetting,
  normalizePhone,
  pickAvatarColor,
  queryAll,
  queryOne,
  runQuery,
  sanitizeUser,
} from '../db/database';
import { authMiddleware, AuthRequest, signToken } from '../middleware/auth';
import { emitToUser, formatChatForUser } from '../services/chatHelper';

const router = Router();

function parseDeviceInfo(req: Request): string {
  const ua = (req.headers['user-agent'] || '').toString();
  if (/Android/i.test(ua)) return 'Peloro Web (Android)';
  if (/iPhone|iPad/i.test(ua)) return 'Peloro Web (iOS)';
  if (/Windows/i.test(ua)) return 'Peloro Web (Windows)';
  if (/Macintosh/i.test(ua)) return 'Peloro Web (macOS)';
  if (/Linux/i.test(ua)) return 'Peloro Web (Linux)';
  return 'Peloro Web';
}

router.get('/config', (_req: Request, res: Response) => {
  const countRow = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users');
  const regEnabled = (countRow?.cnt || 0) === 0 || getAppSetting('registration_enabled', 'true') === 'true';
  res.json({ registrationEnabled: regEnabled });
});

router.get('/check-username', (req: Request, res: Response) => {
  const raw = String(req.query.username || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(raw)) {
    res.json({ valid: false, available: false, reason: 'invalid_format' });
    return;
  }
  const existing = queryOne('SELECT id FROM users WHERE LOWER(username) = ?', raw);
  res.json({
    valid: true,
    available: !existing,
    reason: existing ? 'taken' : undefined,
  });
});

router.post('/register', async (req: Request, res: Response) => {
  try {
    const userCountRow = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users');
    const isFirstUser = (userCountRow?.cnt || 0) === 0;

    if (!isFirstUser && getAppSetting('registration_enabled', 'true') !== 'true') {
      res.status(403).json({ error: 'ثبت‌نام کاربران جدید توسط مدیر غیرفعال شده است / Registration is disabled' });
      return;
    }

    const displayName = String(req.body.displayName || '').trim();
    const rawUsername = String(req.body.username || '').trim().replace(/^@/, '').toLowerCase();
    const phone = normalizePhone(req.body.phone || '');
    const password = String(req.body.password || '');

    if (!displayName || displayName.length < 1 || displayName.length > 64) {
      res.status(400).json({ error: 'وارد کردن نام الزامی است / Display name is required' });
      return;
    }
    if (!/^[a-z0-9_]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'آیدی باید ۳ تا ۳۲ کاراکتر (حروف انگلیسی، عدد یا _) باشد / Invalid username' });
      return;
    }
    if (!phone || !/^\+?[0-9]{7,18}$/.test(phone)) {
      res.status(400).json({ error: 'وارد کردن شماره تماس معتبر الزامی است / Valid phone number is required' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد / Password must be at least 6 characters' });
      return;
    }

    const existing = queryOne('SELECT id FROM users WHERE LOWER(username) = ?', rawUsername);
    if (existing) {
      res.status(409).json({ error: 'این آیدی قبلاً توسط کاربر دیگری ثبت شده است / Username is already taken' });
      return;
    }

    const now = Date.now();
    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(password, 10);
    const avatarColor = pickAvatarColor(rawUsername);

    // First user ever registered becomes Super Admin automatically
    const adminExists = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users WHERE is_admin = 1');
    const makeAdmin = !adminExists || adminExists.cnt === 0 ? 1 : 0;

    runQuery(
      `INSERT INTO users (id, username, display_name, password_hash, phone, avatar_color, verified, is_admin, is_banned, last_seen, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      userId,
      rawUsername,
      displayName,
      passwordHash,
      phone,
      avatarColor,
      makeAdmin,
      makeAdmin,
      now,
      now
    );

    // Create Saved Messages chat for this user
    const savedChatId = uuidv4();
    runQuery(
      `INSERT INTO chats (id, type, title, avatar_color, owner_id, created_at, updated_at)
       VALUES (?, 'saved', 'Saved Messages', '#3390ec', ?, ?, ?)`,
      savedChatId,
      userId,
      now,
      now
    );
    runQuery(
      `INSERT INTO chat_members (chat_id, user_id, role, pinned, joined_at)
       VALUES (?, ?, 'owner', 1, ?)`,
      savedChatId,
      userId,
      now
    );

    const sessionId = uuidv4();
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '';
    runQuery(
      `INSERT INTO sessions (id, user_id, device_info, ip_address, created_at, last_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      sessionId,
      userId,
      parseDeviceInfo(req),
      ip,
      now,
      now
    );

    const token = signToken({ userId, sessionId });
    const user = queryOne('SELECT * FROM users WHERE id = ?', userId);
    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err: any) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const rawIdentifier = String(req.body.username || '').trim();
    const cleanUsername = rawIdentifier.replace(/^@/, '').toLowerCase();
    const cleanPhone = normalizePhone(rawIdentifier);
    const password = String(req.body.password || '');

    if (!cleanUsername || !password) {
      res.status(400).json({ error: 'آیدی و رمز عبور الزامی است / Username and password are required' });
      return;
    }

    const user = queryOne<any>(
      `SELECT * FROM users WHERE LOWER(username) = ? OR (phone != '' AND phone = ?) LIMIT 1`,
      cleanUsername,
      cleanPhone
    );
    if (!user) {
      res.status(401).json({ error: 'آیدی یا رمز عبور اشتباه است / Invalid username or password' });
      return;
    }

    if (user.is_banned) {
      res.status(403).json({ error: 'حساب کاربری شما توسط مدیر مسدود شده است / Account suspended' });
      return;
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'آیدی یا رمز عبور اشتباه است / Invalid username or password' });
      return;
    }

    const now = Date.now();
    const sessionId = uuidv4();
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '';
    runQuery(
      `INSERT INTO sessions (id, user_id, device_info, ip_address, created_at, last_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      sessionId,
      user.id,
      parseDeviceInfo(req),
      ip,
      now,
      now
    );

    const token = signToken({ userId: user.id, sessionId });
    res.json({ token, user: sanitizeUser(user) });
  } catch (err: any) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

router.get('/me', authMiddleware, (req: AuthRequest, res: Response) => {
  const user = queryOne('SELECT * FROM users WHERE id = ?', req.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: sanitizeUser(user) });
});

router.get('/sessions', authMiddleware, (req: AuthRequest, res: Response) => {
  const rows = queryAll(
    'SELECT id, device_info, ip_address, created_at, last_active FROM sessions WHERE user_id = ? ORDER BY last_active DESC',
    req.userId
  );
  res.json({
    sessions: rows.map((s) => ({
      id: s.id,
      deviceInfo: s.device_info,
      ipAddress: s.ip_address,
      createdAt: s.created_at,
      lastActive: s.last_active,
      current: s.id === req.sessionId,
    })),
  });
});

router.delete('/sessions/:id', authMiddleware, (req: AuthRequest, res: Response) => {
  runQuery('DELETE FROM sessions WHERE id = ? AND user_id = ?', String(req.params.id), req.userId);
  res.json({ ok: true });
});

router.post('/change-password', authMiddleware, async (req: AuthRequest, res: Response) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters' });
    return;
  }
  const user = queryOne<any>('SELECT * FROM users WHERE id = ?', req.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const ok = await bcrypt.compare(currentPassword, user.password_hash);
  if (!ok) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }
  const hash = await bcrypt.hash(newPassword, 10);
  runQuery('UPDATE users SET password_hash = ? WHERE id = ?', hash, req.userId);
  res.json({ ok: true });
});

router.post('/logout', authMiddleware, (req: AuthRequest, res: Response) => {
  runQuery('DELETE FROM sessions WHERE id = ?', req.sessionId);
  res.json({ ok: true });
});

router.post('/delete-account', authMiddleware, async (req: AuthRequest, res: Response) => {
  const password = String(req.body.password || '');
  if (!password) {
    res.status(400).json({ error: 'برای حذف حساب وارد کردن رمز عبور الزامی است / Password is required' });
    return;
  }

  const user = queryOne<any>('SELECT * FROM users WHERE id = ?', req.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    res.status(401).json({ error: 'رمز عبور اشتباه است / Incorrect password' });
    return;
  }

  // Find all private DM peers before deleting so we can notify them in real time
  const dmPeers = queryAll<{ chat_id: string; peer_id: string }>(
    `SELECT c.id AS chat_id, cm2.user_id AS peer_id
     FROM chats c
     JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
     JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id != ?
     WHERE c.type = 'private'`,
    req.userId,
    req.userId
  );

  // Delete personal Saved Messages chat and all user sessions, then delete the user
  runQuery("DELETE FROM chats WHERE type = 'saved' AND owner_id = ?", req.userId);
  runQuery('DELETE FROM sessions WHERE user_id = ?', req.userId);
  runQuery('DELETE FROM users WHERE id = ?', req.userId);

  // Notify every DM peer immediately so their chat turns into "Deleted Account" with gray avatar
  for (const row of dmPeers) {
    const updatedChat = formatChatForUser(row.chat_id, row.peer_id);
    if (updatedChat) {
      emitToUser(row.peer_id, 'chat:updated', updatedChat);
    }
  }

  // If no admin remains on server, promote the earliest remaining user
  const adminLeft = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users WHERE is_admin = 1');
  if (!adminLeft || adminLeft.cnt === 0) {
    const nextUser = queryOne<{ id: string }>('SELECT id FROM users ORDER BY created_at ASC LIMIT 1');
    if (nextUser) {
      runQuery('UPDATE users SET is_admin = 1, verified = 1 WHERE id = ?', nextUser.id);
    }
  }

  res.json({ ok: true });
});

export default router;
