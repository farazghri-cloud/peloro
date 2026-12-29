import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { queryAll, queryOne, runQuery, pickAvatarColor, sanitizeUser } from '../db/database';
import { authMiddleware, AuthRequest, signToken } from '../middleware/auth';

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

router.post('/register', async (req: Request, res: Response) => {
  try {
    const rawUsername = String(req.body.username || '').trim().replace(/^@/, '').toLowerCase();
    const displayName = String(req.body.displayName || '').trim();
    const password = String(req.body.password || '');
    const phone = String(req.body.phone || '').trim();

    if (!/^[a-z0-9_]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Username must be 3-32 characters (a-z, 0-9, _)' });
      return;
    }
    if (!displayName || displayName.length < 1 || displayName.length > 64) {
      res.status(400).json({ error: 'Display name is required (max 64 chars)' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }

    const existing = queryOne('SELECT id FROM users WHERE username = ?', rawUsername);
    if (existing) {
      res.status(409).json({ error: 'Username is already taken' });
      return;
    }

    const now = Date.now();
    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(password, 10);
    const avatarColor = pickAvatarColor(rawUsername);

    runQuery(
      `INSERT INTO users (id, username, display_name, password_hash, phone, avatar_color, last_seen, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      rawUsername,
      displayName,
      passwordHash,
      phone,
      avatarColor,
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

    // Auto-join default community chats if they exist
    const defaults = queryAll<{ id: string; type: string }>(
      `SELECT id, type FROM chats WHERE username IN ('peloro_general', 'peloro_news')`
    );
    for (const c of defaults) {
      runQuery(
        `INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
        c.id,
        userId,
        now
      );
    }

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
    const identifier = String(req.body.username || '').trim().replace(/^@/, '').toLowerCase();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }

    const user = queryOne<any>(
      'SELECT * FROM users WHERE username = ? OR (phone != "" AND phone = ?)',
      identifier,
      identifier
    );
    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' });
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
  runQuery('DELETE FROM sessions WHERE id = ? AND user_id = ?', req.params.id, req.userId);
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

export default router;
