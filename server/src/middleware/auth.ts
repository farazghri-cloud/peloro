import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { queryOne, runQuery } from '../db/database';

export interface AuthPayload {
  userId: string;
  sessionId: string;
}

export interface AuthRequest extends Request {
  userId?: string;
  sessionId?: string;
  isAdmin?: boolean;
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: '30d' });
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    return jwt.verify(token, config.jwtSecret) as AuthPayload;
  } catch {
    return null;
  }
}

export function authMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  const session = queryOne(
    'SELECT id, user_id FROM sessions WHERE id = ? AND user_id = ?',
    payload.sessionId,
    payload.userId
  );
  if (!session) {
    res.status(401).json({ error: 'Session revoked' });
    return;
  }

  const user = queryOne<{ is_admin: number; is_banned: number }>(
    'SELECT is_admin, is_banned FROM users WHERE id = ?',
    payload.userId
  );
  if (!user) {
    res.status(401).json({ error: 'User not found' });
    return;
  }
  if (user.is_banned) {
    res.status(403).json({ error: 'Account has been suspended by admin' });
    return;
  }

  runQuery('UPDATE sessions SET last_active = ? WHERE id = ?', Date.now(), payload.sessionId);
  req.userId = payload.userId;
  req.sessionId = payload.sessionId;
  req.isAdmin = Boolean(user.is_admin);
  next();
}

export function adminMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.isAdmin) {
    res.status(403).json({ error: 'Admin privileges required' });
    return;
  }
  next();
}
