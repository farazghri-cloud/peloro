import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { queryAll, queryOne, runQuery } from '../db/database';
import { authMiddleware, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

router.get('/', (_req: AuthRequest, res: Response) => {
  const rows = queryAll<any>(
    `SELECT id, creator_id, image_url, emoji, label, created_at
     FROM custom_stickers
     ORDER BY created_at DESC
     LIMIT 120`
  );
  res.json({
    stickers: rows.map((r) => ({
      id: r.id,
      creatorId: r.creator_id || '',
      imageUrl: r.image_url,
      emoji: r.emoji || '✨',
      label: r.label || '',
      createdAt: r.created_at,
    })),
  });
});

router.post('/', (req: AuthRequest, res: Response) => {
  const imageUrl = String(req.body.imageUrl || '').trim();
  const emoji = String(req.body.emoji || '✨').trim().slice(0, 8);
  const label = String(req.body.label || '').trim().slice(0, 32);

  if (!imageUrl || (!imageUrl.startsWith('/uploads/') && !imageUrl.startsWith('http'))) {
    res.status(400).json({ error: 'Valid sticker imageUrl is required' });
    return;
  }

  const id = uuidv4();
  const now = Date.now();
  runQuery(
    `INSERT INTO custom_stickers (id, creator_id, image_url, emoji, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    req.userId,
    imageUrl,
    emoji,
    label,
    now
  );

  res.status(201).json({
    sticker: {
      id,
      creatorId: req.userId,
      imageUrl,
      emoji,
      label,
      createdAt: now,
    },
  });
});

router.delete('/:id', (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  const row = queryOne<any>('SELECT * FROM custom_stickers WHERE id = ?', id);
  if (!row) {
    res.status(404).json({ error: 'Sticker not found' });
    return;
  }
  if (row.creator_id !== req.userId && !req.isAdmin) {
    res.status(403).json({ error: 'Only the creator or admin can delete this sticker' });
    return;
  }
  runQuery('DELETE FROM custom_stickers WHERE id = ?', id);
  res.json({ ok: true });
});

export default router;
