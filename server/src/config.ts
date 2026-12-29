import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../data'));
const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../uploads'));

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

function resolveJwtSecret(): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  const secretFile = path.join(dataDir, '.jwt_secret');
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: resolveJwtSecret(),
  dataDir,
  uploadDir,
  dbPath: path.join(dataDir, 'peloro.db'),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 100),
  domain: process.env.DOMAIN || '',
  turnUrls: process.env.TURN_URLS || '',
  turnSecret: process.env.TURN_SECRET || '',
  turnUsername: process.env.TURN_USERNAME || '',
  turnPassword: process.env.TURN_PASSWORD || '',
  disableExternalStun: process.env.DISABLE_EXTERNAL_STUN === 'true',
  sslCert: process.env.SSL_CERT || '',
  sslKey: process.env.SSL_KEY || '',
  clientDistDir: path.resolve(__dirname, '../../client/dist'),
};
