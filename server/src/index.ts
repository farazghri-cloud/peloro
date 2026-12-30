import express from 'express';
import http from 'http';
import https from 'https';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { Server as SocketServer } from 'socket.io';
import { config } from './config';
import { initDatabase } from './db/database';
import { cleanupExpiredContent, enforceMediaRetentionPolicy } from './services/mediaStorage';
import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import chatRoutes from './routes/chats';
import messageRoutes from './routes/messages';
import uploadRoutes from './routes/upload';
import callRoutes from './routes/calls';
import adminRoutes from './routes/admin';
import pushRoutes from './routes/push';
import stickerRoutes from './routes/stickers';
import folderRoutes from './routes/folders';
import storyRoutes from './routes/stories';
import { setupSocketIO } from './socket/handler';

initDatabase();

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(compression());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Gentle rate limiting on auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

// Serve uploaded media (with explicit audio/mp4 MIME, byte-range support, and XSS attachment safety)
const UNSAFE_INLINE_EXTS = new Set(['.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.xml']);
app.use(
  '/uploads',
  express.static(config.uploadDir, {
    maxAge: '7d',
    setHeaders: (res, filePath) => {
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ext = path.extname(filePath).toLowerCase();
      if (UNSAFE_INLINE_EXTS.has(ext)) {
        res.setHeader('Content-Disposition', 'attachment');
      } else if (ext === '.m4a') {
        res.setHeader('Content-Type', 'audio/mp4');
      } else if (ext === '.ogg') {
        res.setHeader('Content-Type', 'audio/ogg');
      }
    },
  })
);

// Health endpoint
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'Peloro', timestamp: Date.now() });
});

// API Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api', messageRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/stickers', stickerRoutes);
app.use('/api/folders', folderRoutes);
app.use('/api/stories', storyRoutes);

// Serve built frontend in production (never cache index.html / sw.js / manifest.json so PWA updates instantly!)
if (fs.existsSync(config.clientDistDir)) {
  app.use(
    '/assets',
    express.static(path.join(config.clientDistDir, 'assets'), {
      maxAge: '30d',
      immutable: true,
    })
  );
  app.use(
    express.static(config.clientDistDir, {
      setHeaders: (res, filePath) => {
        if (
          filePath.endsWith('.html') ||
          filePath.endsWith('sw.js') ||
          filePath.endsWith('manifest.json')
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(config.clientDistDir, 'index.html'));
  });
}

// Global JSON error handler (handles Multer upload size limits & malformed JSON cleanly)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: `File too large (max ${config.maxUploadMb} MB)` });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request body' });
    return;
  }
  console.error('Unhandled server error:', err);
  res.status(err?.status || 500).json({ error: err?.message || 'Internal server error' });
});

// Periodically clean expired disappearing messages & 24h stories (and physically wipe their files)
setInterval(() => {
  try {
    cleanupExpiredContent();
  } catch {
    // ignore
  }
}, 15_000);

// Periodically enforce server media retention policy & purge orphaned upload files
setInterval(() => {
  try {
    enforceMediaRetentionPolicy();
  } catch {
    // ignore
  }
}, 5 * 60 * 1000);
setTimeout(() => {
  try {
    enforceMediaRetentionPolicy();
  } catch {
    // ignore
  }
}, 30_000);

const useNativeHttps =
  Boolean(config.sslCert && config.sslKey) &&
  fs.existsSync(config.sslCert) &&
  fs.existsSync(config.sslKey);

const server = useNativeHttps
  ? https.createServer(
      {
        cert: fs.readFileSync(config.sslCert),
        key: fs.readFileSync(config.sslKey),
      },
      app
    )
  : http.createServer(app);

const io = new SocketServer(server, {
  cors: { origin: true, credentials: true },
  maxHttpBufferSize: 10 * 1024 * 1024,
  pingTimeout: 25000,
  pingInterval: 10000,
});

setupSocketIO(io);

server.listen(config.port, config.host, () => {
  const proto = useNativeHttps ? 'https' : 'http';
  console.log(`🚀 Peloro Messenger running on ${proto}://${config.host}:${config.port}`);
});
