import { Router, Response } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import {
  getVapidPublicKey,
  removePushSubscription,
  savePushSubscription,
  sendPushToUser,
} from '../services/pushService';

const router = Router();
router.use(authMiddleware);

router.get('/vapid-public-key', (_req: AuthRequest, res: Response) => {
  res.json({ publicKey: getVapidPublicKey() });
});

router.post('/subscribe', (req: AuthRequest, res: Response) => {
  const sub = req.body?.subscription || req.body;
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
    res.status(400).json({ error: 'Invalid push subscription object' });
    return;
  }
  savePushSubscription(req.userId!, {
    endpoint: String(sub.endpoint),
    keys: {
      p256dh: String(sub.keys.p256dh),
      auth: String(sub.keys.auth),
    },
  });
  res.json({ ok: true });
});

router.post('/unsubscribe', (req: AuthRequest, res: Response) => {
  const endpoint = String(req.body?.endpoint || '');
  if (endpoint) {
    removePushSubscription(endpoint);
  }
  res.json({ ok: true });
});

router.post('/test', async (req: AuthRequest, res: Response) => {
  const sent = await sendPushToUser(req.userId!, {
    title: 'Peloro',
    body: 'نوتیفیکیشن پس‌زمینه پلورو فعال است! 🔔',
    tag: 'peloro-test',
    forceShow: true,
  });
  res.json({ ok: sent > 0, sent });
});

export default router;
