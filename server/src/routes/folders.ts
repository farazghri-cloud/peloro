import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { queryAll, queryOne, runQuery } from '../db/database';
import { authMiddleware, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

function formatFolder(row: any) {
  let chatIds: string[] = [];
  try {
    chatIds = JSON.parse(row.chat_ids || '[]');
    if (!Array.isArray(chatIds)) chatIds = [];
  } catch {
    chatIds = [];
  }
  return {
    id: row.id,
    name: row.name,
    emoji: row.emoji || '📁',
    chatIds,
    sortOrder: row.sort_order || 0,
    createdAt: row.created_at,
  };
}

router.get('/', (req: AuthRequest, res: Response) => {
  const rows = queryAll<any>(
    'SELECT * FROM user_folders WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC',
    req.userId
  );
  res.json({ folders: rows.map(formatFolder) });
});

router.post('/', (req: AuthRequest, res: Response) => {
  const name = String(req.body.name || '').trim().slice(0, 28);
  const emoji = String(req.body.emoji || '📁').trim().slice(0, 8);
  const chatIds = Array.isArray(req.body.chatIds)
    ? Array.from(new Set(req.body.chatIds.map((id: any) => String(id)).filter(Boolean)))
    : [];

  if (!name) {
    res.status(400).json({ error: 'Folder name is required' });
    return;
  }

  const countRow = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM user_folders WHERE user_id = ?', req.userId);
  if (countRow && countRow.cnt >= 12) {
    res.status(400).json({ error: 'Maximum 12 custom folders allowed' });
    return;
  }

  const id = uuidv4();
  const now = Date.now();
  const order = countRow?.cnt || 0;

  runQuery(
    `INSERT INTO user_folders (id, user_id, name, emoji, chat_ids, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    req.userId,
    name,
    emoji || '📁',
    JSON.stringify(chatIds),
    order,
    now
  );

  const created = queryOne('SELECT * FROM user_folders WHERE id = ?', id);
  res.status(201).json({ folder: formatFolder(created) });
});

router.patch('/:id', (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  const existing = queryOne<any>('SELECT * FROM user_folders WHERE id = ? AND user_id = ?', id, req.userId);
  if (!existing) {
    res.status(404).json({ error: 'Folder not found' });
    return;
  }

  const name = req.body.name !== undefined ? String(req.body.name).trim().slice(0, 28) : existing.name;
  if (!name) {
    res.status(400).json({ error: 'Folder name cannot be empty' });
    return;
  }
  const emoji = req.body.emoji !== undefined ? String(req.body.emoji).trim().slice(0, 8) || '📁' : existing.emoji;
  const chatIds =
    req.body.chatIds !== undefined && Array.isArray(req.body.chatIds)
      ? JSON.stringify(Array.from(new Set(req.body.chatIds.map((x: any) => String(x)).filter(Boolean))))
      : existing.chat_ids;

  runQuery(
    'UPDATE user_folders SET name = ?, emoji = ?, chat_ids = ? WHERE id = ? AND user_id = ?',
    name,
    emoji,
    chatIds,
    id,
    req.userId
  );

  const updated = queryOne('SELECT * FROM user_folders WHERE id = ?', id);
  res.json({ folder: formatFolder(updated) });
});

router.delete('/:id', (req: AuthRequest, res: Response) => {
  const id = String(req.params.id);
  runQuery('DELETE FROM user_folders WHERE id = ? AND user_id = ?', id, req.userId);
  res.json({ ok: true });
});

export default router;
