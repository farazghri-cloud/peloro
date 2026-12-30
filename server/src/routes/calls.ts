import { Router, Response } from 'express';
import crypto from 'crypto';
import { config } from '../config';
import { queryAll, queryOne, sanitizeUserForViewer } from '../db/database';
import { authMiddleware, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

router.get('/', (req: AuthRequest, res: Response) => {
  const rows = queryAll<any>(
    `SELECT * FROM calls
     WHERE caller_id = ? OR callee_id = ?
     ORDER BY started_at DESC LIMIT 60`,
    req.userId,
    req.userId
  );

  const calls = rows.map((c) => {
    const isOutgoing = c.caller_id === req.userId;
    const peerId = isOutgoing ? c.callee_id : c.caller_id;
    const peer = sanitizeUserForViewer(queryOne('SELECT * FROM users WHERE id = ?', peerId), req.userId);
    return {
      id: c.id,
      chatId: c.chat_id,
      callType: c.call_type,
      direction: isOutgoing ? 'outgoing' : 'incoming',
      status: c.status,
      startedAt: c.started_at,
      connectedAt: c.connected_at,
      endedAt: c.ended_at,
      durationSeconds: c.duration_seconds || 0,
      peer,
    };
  });

  res.json({ calls });
});

router.get('/ice-servers', (req: AuthRequest, res: Response) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [];

  // Prioritize local/self-hosted STUN & TURN first (essential for offline/Iran intranet speed!)
  if (config.turnUrls) {
    const urls = config.turnUrls
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);

    // Derive local STUN server from first TURN host if not explicitly listed
    const firstTurn = urls.find((u) => u.startsWith('turn:'));
    if (firstTurn) {
      const stunUrl = firstTurn.replace(/^turn:/, 'stun:').replace(/\?.*$/, '');
      iceServers.push({ urls: stunUrl });
    }

    if (urls.length > 0) {
      if (config.turnSecret) {
        // Coturn use-auth-secret ephemeral credentials (24h TTL)
        const unixTimestamp = Math.floor(Date.now() / 1000) + 86400;
        const username = `${unixTimestamp}:${req.userId}`;
        const credential = crypto
          .createHmac('sha1', config.turnSecret)
          .update(username)
          .digest('base64');
        iceServers.push({ urls, username, credential });
      } else if (config.turnUsername && config.turnPassword) {
        iceServers.push({
          urls,
          username: config.turnUsername,
          credential: config.turnPassword,
        });
      }
    }
  }

  if (!config.disableExternalStun) {
    iceServers.push(
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' }
    );
  }

  res.json({ iceServers });
});

export default router;
