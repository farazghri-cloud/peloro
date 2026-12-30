import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { getAppSetting, queryAll, queryOne, runQuery } from '../db/database';

export type MediaRetentionMode = 'delivery' | '24h' | '7d' | 'keep';

export function getMediaRetentionMode(): MediaRetentionMode {
  const val = getAppSetting('media_retention_mode', '24h');
  if (val === 'delivery' || val === '24h' || val === '7d' || val === 'keep') {
    return val;
  }
  return '24h';
}

export function extractUploadFilename(url: string): string | null {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return null;
  const clean = url.slice('/uploads/'.length).split('?')[0].split('#')[0];
  if (!clean || clean.includes('/') || clean.includes('\\') || clean.includes('..')) return null;
  return clean;
}

export function isUploadUrlReferenced(uploadUrl: string): boolean {
  if (!uploadUrl || !uploadUrl.startsWith('/uploads/')) return true;

  if (queryOne('SELECT 1 FROM messages WHERE is_deleted = 0 AND media_url = ? LIMIT 1', uploadUrl)) {
    return true;
  }
  if (queryOne('SELECT 1 FROM users WHERE avatar_url = ? LIMIT 1', uploadUrl)) {
    return true;
  }
  if (queryOne('SELECT 1 FROM user_photos WHERE url = ? LIMIT 1', uploadUrl)) {
    return true;
  }
  if (queryOne('SELECT 1 FROM chats WHERE avatar_url = ? LIMIT 1', uploadUrl)) {
    return true;
  }
  if (queryOne('SELECT 1 FROM stories WHERE expires_at > ? AND media_url = ? LIMIT 1', Date.now(), uploadUrl)) {
    return true;
  }
  if (queryOne('SELECT 1 FROM custom_stickers WHERE image_url = ? LIMIT 1', uploadUrl)) {
    return true;
  }
  return false;
}

/**
 * Physically unlinks an uploaded file from server disk if no active DB record still references it.
 */
export function safeDeleteUploadIfUnused(uploadUrl: string, forceIgnoreMessages = false): boolean {
  const fileName = extractUploadFilename(uploadUrl);
  if (!fileName) return false;
  if (!forceIgnoreMessages && isUploadUrlReferenced(uploadUrl)) return false;

  const fullPath = path.join(config.uploadDir, fileName);
  try {
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
      return true;
    }
  } catch {
    // ignore fs errors
  }
  return false;
}

/**
 * Scans config.uploadDir and physically deletes any file no longer referenced by active records
 * (deleted messages, expired stories, old view-once files, removed avatars, purged chat media).
 */
export function purgeOrphanUploads(): { deletedFiles: number; freedBytes: number } {
  const referenced = new Set<string>();
  const addUrl = (u: any) => {
    const f = extractUploadFilename(String(u || ''));
    if (f) referenced.add(f);
  };

  for (const r of queryAll<{ media_url: string }>(
    "SELECT media_url FROM messages WHERE is_deleted = 0 AND media_url LIKE '/uploads/%'"
  )) {
    addUrl(r.media_url);
  }
  for (const r of queryAll<{ avatar_url: string }>(
    "SELECT avatar_url FROM users WHERE avatar_url LIKE '/uploads/%'"
  )) {
    addUrl(r.avatar_url);
  }
  for (const r of queryAll<{ url: string }>(
    "SELECT url FROM user_photos WHERE url LIKE '/uploads/%'"
  )) {
    addUrl(r.url);
  }
  for (const r of queryAll<{ avatar_url: string }>(
    "SELECT avatar_url FROM chats WHERE avatar_url LIKE '/uploads/%'"
  )) {
    addUrl(r.avatar_url);
  }
  for (const r of queryAll<{ media_url: string }>(
    "SELECT media_url FROM stories WHERE expires_at > ? AND media_url LIKE '/uploads/%'",
    Date.now()
  )) {
    addUrl(r.media_url);
  }
  for (const r of queryAll<{ image_url: string }>(
    "SELECT image_url FROM custom_stickers WHERE image_url LIKE '/uploads/%'"
  )) {
    addUrl(r.image_url);
  }

  let deletedFiles = 0;
  let freedBytes = 0;
  const now = Date.now();

  try {
    const files = fs.readdirSync(config.uploadDir);
    for (const f of files) {
      if (referenced.has(f)) continue;
      const fullPath = path.join(config.uploadDir, f);
      try {
        const st = fs.statSync(fullPath);
        if (!st.isFile()) continue;
        // Skip brand-new files (< 90s) that might still be in-flight before message DB insert
        if (now - st.mtimeMs < 90_000) continue;
        fs.unlinkSync(fullPath);
        deletedFiles++;
        freedBytes += st.size;
      } catch {
        // ignore individual file errors
      }
    }
  } catch {
    // ignore readdir errors
  }

  return { deletedFiles, freedBytes };
}

/**
 * Runs every 15s: expires disappearing messages & 24h stories and immediately wipes their disk files.
 */
export function cleanupExpiredContent() {
  const now = Date.now();

  const expiredMsgs = queryAll<{ id: string; media_url: string }>(
    'SELECT id, media_url FROM messages WHERE expires_at > 0 AND expires_at <= ? AND is_deleted = 0',
    now
  );
  if (expiredMsgs.length > 0) {
    runQuery('UPDATE messages SET is_deleted = 1 WHERE expires_at > 0 AND expires_at <= ? AND is_deleted = 0', now);
    for (const m of expiredMsgs) {
      if (m.media_url) safeDeleteUploadIfUnused(m.media_url);
    }
  }

  const expiredStories = queryAll<{ id: string; media_url: string }>(
    'SELECT id, media_url FROM stories WHERE expires_at <= ?',
    now
  );
  if (expiredStories.length > 0) {
    runQuery('DELETE FROM stories WHERE expires_at <= ?', now);
    for (const s of expiredStories) {
      if (s.media_url) safeDeleteUploadIfUnused(s.media_url);
    }
  }
}

/**
 * Runs periodically: enforces configured server-side media retention policy (delivery / 24h / 7d / keep)
 * for chat media files (preserving Saved Messages, avatars, stickers, and active stories).
 */
export function enforceMediaRetentionPolicy() {
  const mode = getMediaRetentionMode();
  if (mode === 'keep') {
    purgeOrphanUploads();
    return;
  }

  const ttlMs =
    mode === '24h'
      ? 24 * 60 * 60 * 1000
      : mode === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : 72 * 60 * 60 * 1000; // in 'delivery' mode, undelivered media also expires after 72h

  const cutoff = Date.now() - ttlMs;

  const oldMediaRows = queryAll<{ id: string; media_url: string }>(
    `SELECT m.id, m.media_url
     FROM messages m
     JOIN chats c ON c.id = m.chat_id
     WHERE m.is_deleted = 0
       AND c.type != 'saved'
       AND m.media_url LIKE '/uploads/%'
       AND m.created_at <= ?`,
    cutoff
  );

  for (const row of oldMediaRows) {
    safeDeleteUploadIfUnused(row.media_url, true);
  }

  purgeOrphanUploads();
}
