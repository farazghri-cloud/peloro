import { DatabaseSync } from 'node:sqlite';
import { config } from '../config';

export const db = new DatabaseSync(config.dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function queryAll<T = Record<string, any>>(sql: string, ...params: any[]): T[] {
  const rows = db.prepare(sql).all(...params) as Record<string, any>[];
  return rows.map((r) => ({ ...r })) as T[];
}

export function queryOne<T = Record<string, any>>(sql: string, ...params: any[]): T | undefined {
  const row = db.prepare(sql).get(...params) as Record<string, any> | undefined;
  return row ? ({ ...row } as T) : undefined;
}

export function runQuery(sql: string, ...params: any[]) {
  return db.prepare(sql).run(...params);
}

export function normalizeDigits(input: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return input
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arabic.indexOf(d)));
}

export function normalizePhone(input: string): string {
  return normalizeDigits(String(input || '').trim()).replace(/[\s\-()]/g, '');
}

export const AVATAR_COLORS = [
  '#e17076',
  '#faa774',
  '#a695e7',
  '#7bc862',
  '#6ec9cb',
  '#65aadd',
  '#ee7aae',
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function getAppSetting(key: string, fallback = ''): string {
  const row = queryOne<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export function setAppSetting(key: string, value: string) {
  runQuery(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value
  );
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      phone TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      avatar_color TEXT DEFAULT '#65aadd',
      is_online INTEGER DEFAULT 0,
      last_seen INTEGER DEFAULT 0,
      last_seen_privacy TEXT DEFAULT 'everyone',
      verified INTEGER DEFAULT 0,
      is_admin INTEGER DEFAULT 0,
      is_banned INTEGER DEFAULT 0,
      notify_private INTEGER DEFAULT 1,
      notify_groups INTEGER DEFAULT 1,
      notify_channels INTEGER DEFAULT 1,
      status_emoji TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_info TEXT DEFAULT 'Web Browser',
      ip_address TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      last_active INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nickname TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, contact_id)
    );

    CREATE TABLE IF NOT EXISTS blocked_users (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK(type IN ('saved','private','group','channel')),
      title TEXT DEFAULT '',
      username TEXT UNIQUE COLLATE NOCASE,
      description TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      avatar_color TEXT DEFAULT '#65aadd',
      invite_code TEXT UNIQUE,
      is_public INTEGER DEFAULT 0,
      owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      auto_delete_seconds INTEGER DEFAULT 0,
      slow_mode_seconds INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_members (
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','admin','member')),
      pinned INTEGER DEFAULT 0,
      muted INTEGER DEFAULT 0,
      archived INTEGER DEFAULT 0,
      folder TEXT DEFAULT '',
      unread_mark INTEGER DEFAULT 0,
      last_read_message_id TEXT DEFAULT '',
      cleared_before INTEGER DEFAULT 0,
      hidden INTEGER DEFAULT 0,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      type TEXT NOT NULL DEFAULT 'text',
      content TEXT DEFAULT '',
      media_url TEXT DEFAULT '',
      media_name TEXT DEFAULT '',
      media_size INTEGER DEFAULT 0,
      media_mime TEXT DEFAULT '',
      media_duration REAL DEFAULT 0,
      media_waveform TEXT DEFAULT '',
      metadata TEXT DEFAULT '{}',
      reply_to_id TEXT DEFAULT '',
      forward_from_id TEXT DEFAULT '',
      forward_sender_name TEXT DEFAULT '',
      is_edited INTEGER DEFAULT 0,
      is_pinned INTEGER DEFAULT 0,
      is_deleted INTEGER DEFAULT 0,
      deleted_for_users TEXT DEFAULT '[]',
      expires_at INTEGER DEFAULT 0,
      views_count INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chat_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      options TEXT NOT NULL,
      is_anonymous INTEGER DEFAULT 0,
      allows_multiple INTEGER DEFAULT 0,
      is_quiz INTEGER DEFAULT 0,
      correct_option_id TEXT DEFAULT '',
      is_closed INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (poll_id, user_id, option_id)
    );

    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      caller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      callee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      call_type TEXT NOT NULL CHECK(call_type IN ('voice','video')),
      status TEXT NOT NULL DEFAULT 'ringing',
      started_at INTEGER NOT NULL,
      connected_at INTEGER DEFAULT 0,
      ended_at INTEGER DEFAULT 0,
      duration_seconds INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);

    CREATE TABLE IF NOT EXISTS custom_stickers (
      id TEXT PRIMARY KEY,
      creator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      image_url TEXT NOT NULL,
      emoji TEXT DEFAULT '✨',
      label TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_folders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      emoji TEXT DEFAULT '📁',
      chat_ids TEXT DEFAULT '[]',
      sort_order INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_user_folders_user ON user_folders(user_id);

    CREATE TABLE IF NOT EXISTS message_comments (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_message_comments_msg ON message_comments(message_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_type TEXT NOT NULL CHECK(media_type IN ('image','video','text')),
      media_url TEXT DEFAULT '',
      caption TEXT DEFAULT '',
      bg_color TEXT DEFAULT '#1e96c8',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at);

    CREATE TABLE IF NOT EXISTS story_views (
      story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewed_at INTEGER NOT NULL,
      PRIMARY KEY (story_id, viewer_id)
    );

    CREATE TABLE IF NOT EXISTS user_photos (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      is_main INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_user_photos_user ON user_photos(user_id, created_at DESC);
  `);

  // Safe migrations for existing databases
  const cols = queryAll<{ name: string }>('PRAGMA table_info(users)').map((c) => c.name);
  if (!cols.includes('is_admin')) {
    db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER DEFAULT 0;');
  }
  if (!cols.includes('is_banned')) {
    db.exec('ALTER TABLE users ADD COLUMN is_banned INTEGER DEFAULT 0;');
  }
  if (!cols.includes('notify_private')) {
    db.exec('ALTER TABLE users ADD COLUMN notify_private INTEGER DEFAULT 1;');
  }
  if (!cols.includes('notify_groups')) {
    db.exec('ALTER TABLE users ADD COLUMN notify_groups INTEGER DEFAULT 1;');
  }
  if (!cols.includes('notify_channels')) {
    db.exec('ALTER TABLE users ADD COLUMN notify_channels INTEGER DEFAULT 1;');
  }
  if (!cols.includes('status_emoji')) {
    db.exec("ALTER TABLE users ADD COLUMN status_emoji TEXT DEFAULT '';");
  }
  if (!cols.includes('last_seen_exceptions')) {
    db.exec("ALTER TABLE users ADD COLUMN last_seen_exceptions TEXT DEFAULT '[]';");
  }
  const cmCols = queryAll<{ name: string }>('PRAGMA table_info(chat_members)').map((c) => c.name);
  if (!cmCols.includes('hidden')) {
    db.exec('ALTER TABLE chat_members ADD COLUMN hidden INTEGER DEFAULT 0;');
  }
  const chatCols = queryAll<{ name: string }>('PRAGMA table_info(chats)').map((c) => c.name);
  if (!chatCols.includes('is_public')) {
    db.exec('ALTER TABLE chats ADD COLUMN is_public INTEGER DEFAULT 0;');
    db.exec("UPDATE chats SET is_public = 1 WHERE username IS NOT NULL AND username != '';");
  }
  if (!chatCols.includes('slow_mode_seconds')) {
    db.exec('ALTER TABLE chats ADD COLUMN slow_mode_seconds INTEGER DEFAULT 0;');
  }

  // Backfill existing user avatars into user_photos gallery if not already present
  const existingAvatarUsers = queryAll<{ id: string; avatar_url: string; created_at: number }>(
    `SELECT u.id, u.avatar_url, u.created_at FROM users u
     WHERE u.avatar_url IS NOT NULL AND u.avatar_url != ''
       AND NOT EXISTS(SELECT 1 FROM user_photos up WHERE up.user_id = u.id)`
  );
  for (const u of existingAvatarUsers) {
    runQuery(
      `INSERT OR IGNORE INTO user_photos (id, user_id, url, is_main, created_at)
       VALUES (?, ?, ?, 1, ?)`,
      `legacy_${u.id}`,
      u.id,
      u.avatar_url,
      u.created_at || Date.now()
    );
  }

  // Default app settings
  if (!getAppSetting('registration_enabled')) {
    setAppSetting('registration_enabled', 'true');
  }

  // Remove legacy unowned auto-seeded chats if present from v1.0
  runQuery(
    `DELETE FROM chats WHERE owner_id IS NULL AND username IN ('peloro_general', 'peloro_news')`
  );

  // Ensure earliest user is admin if no admin exists yet
  const adminCount = queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users WHERE is_admin = 1');
  if (!adminCount || adminCount.cnt === 0) {
    const firstUser = queryOne<{ id: string }>('SELECT id FROM users ORDER BY created_at ASC LIMIT 1');
    if (firstUser) {
      runQuery('UPDATE users SET is_admin = 1, verified = 1 WHERE id = ?', firstUser.id);
    }
  }

  // Reset online statuses on fresh boot
  runQuery('UPDATE users SET is_online = 0');
}

export function parseLastSeenExceptions(raw: any): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x)).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x)).filter(Boolean);
    } catch {
      // ignore invalid json
    }
  }
  return [];
}

export function canViewLastSeen(targetUser: any, viewerId?: string): boolean {
  if (!targetUser) return false;
  if (!viewerId || targetUser.id === viewerId) return true;
  const privacy = targetUser.last_seen_privacy || 'everyone';
  if (privacy === 'everyone') return true;
  const exceptions = parseLastSeenExceptions(targetUser.last_seen_exceptions);
  if (exceptions.includes(viewerId)) return true;
  if (privacy === 'contacts') {
    const isContact = queryOne(
      'SELECT 1 FROM contacts WHERE user_id = ? AND contact_id = ?',
      targetUser.id,
      viewerId
    );
    return Boolean(isContact);
  }
  return false;
}

export function sanitizeUser(u: any) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    phone: u.phone || '',
    bio: u.bio || '',
    avatarUrl: u.avatar_url || '',
    avatarColor: u.avatar_color || '#65aadd',
    isOnline: Boolean(u.is_online),
    lastSeen: u.last_seen || 0,
    lastSeenPrivacy: u.last_seen_privacy || 'everyone',
    lastSeenExceptions: parseLastSeenExceptions(u.last_seen_exceptions),
    lastSeenHidden: false,
    verified: Boolean(u.verified),
    isAdmin: Boolean(u.is_admin),
    isBanned: Boolean(u.is_banned),
    notifyPrivate: u.notify_private !== 0,
    notifyGroups: u.notify_groups !== 0,
    notifyChannels: u.notify_channels !== 0,
    statusEmoji: u.status_emoji || '',
    createdAt: u.created_at,
  };
}

export function sanitizeUserForViewer(u: any, viewerId?: string) {
  const base = sanitizeUser(u);
  if (!base) return null;
  if (!viewerId || u.id === viewerId) return base;
  const allowed = canViewLastSeen(u, viewerId);
  return {
    ...base,
    lastSeenExceptions: [],
    isOnline: allowed ? base.isOnline : false,
    lastSeen: allowed ? base.lastSeen : 0,
    lastSeenHidden: !allowed,
  };
}
