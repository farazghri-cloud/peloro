import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import { authMiddleware, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
    cb(null, `tmp-${Date.now()}-${uuidv4()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: config.maxUploadMb * 1024 * 1024,
  },
});

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

router.post('/', upload.single('file'), async (req: AuthRequest, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }

  let originalName = req.file.originalname || 'file';
  try {
    originalName = Buffer.from(originalName, 'latin1').toString('utf8');
  } catch {
    // keep as-is
  }

  const ext = path.extname(req.file.filename).toLowerCase() || '.bin';
  const tempPath = req.file.path;

  try {
    // Content-addressed storage (SHA-256): identical files always share the exact same URL & disk file
    const hash = await sha256File(tempPath);
    const finalName = `${hash}${ext}`;
    const finalPath = path.join(config.uploadDir, finalName);

    if (fs.existsSync(finalPath)) {
      fs.unlinkSync(tempPath);
    } else {
      fs.renameSync(tempPath, finalPath);
    }

    res.json({
      url: `/uploads/${finalName}`,
      name: originalName,
      size: req.file.size,
      mime: req.file.mimetype || 'application/octet-stream',
      hash,
    });
  } catch (err) {
    // Fallback to temp filename if hashing/renaming fails
    res.json({
      url: `/uploads/${req.file.filename}`,
      name: originalName,
      size: req.file.size,
      mime: req.file.mimetype || 'application/octet-stream',
    });
  }
});

export default router;
