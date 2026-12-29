import { DatabaseSync } from 'node:sqlite';
import { v4 as uuidv4 } from 'uuid';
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

export function initDatabase() {
  db.exec(`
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
      owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      auto_delete_seconds INTEGER DEFAULT 0,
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
  `);

  // Reset online statuses on fresh boot
  runQuery('UPDATE users SET is_online = 0');

  seedDefaultCommunity();
}

function seedDefaultCommunity() {
  const now = Date.now();
  const generalChat = queryOne('SELECT id FROM chats WHERE username = ?', 'peloro_general');
  if (!generalChat) {
    const groupId = uuidv4();
    runQuery(
      `INSERT INTO chats (id, type, title, username, description, avatar_color, invite_code, created_at, updated_at)
       VALUES (?, 'group', 'Peloro General', 'peloro_general', 'گروه عمومی پلورو — خوش آمدید! / Official Peloro community group.', '#65aadd', ?, ?, ?)`,
      groupId,
      'peloro-general',
      now,
      now
    );
    runQuery(
      `INSERT INTO messages (id, chat_id, sender_id, type, content, created_at, updated_at)
       VALUES (?, ?, NULL, 'system', ?, ?, ?)`,
      uuidv4(),
      groupId,
      'به پیام‌رسان Peloro خوش آمدید! 🎉 چت، ویس، ویدیو مسیج، تماس صوتی و تصویری آماده است.',
      now,
      now
    );
  }

  const newsChannel = queryOne('SELECT id FROM chats WHERE username = ?', 'peloro_news');
  if (!newsChannel) {
    const chanId = uuidv4();
    runQuery(
      `INSERT INTO chats (id, type, title, username, description, avatar_color, invite_code, created_at, updated_at)
       VALUES (?, 'channel', 'Peloro Announcements', 'peloro_news', 'کانال رسمی اخبار و امکانات پلورو / Official Peloro updates.', '#a695e7', ?, ?, ?)`,
      chanId,
      'peloro-news',
      now,
      now
    );
    runQuery(
      `INSERT INTO messages (id, chat_id, sender_id, type, content, created_at, updated_at)
       VALUES (?, ?, NULL, 'text', ?, ?, ?)`,
      uuidv4(),
      chanId,
      '🚀 **Peloro Messenger** راه‌اندازی شد!\n\n✨ امکانات فعال:\n• چت سریع و آنی، ریپلای، فوروارد، ادیت، پین و ری‌اکشن\n• ارسال **ویس** با نمایشگر موج صدا و سرعت پخش\n• ارسال **ویدیو مسیج دایره‌ای** (Video Notes) مشابه تلگرام\n• **تماس صوتی و تصویری** WebRTC به همراه اشتراک صفحه\n• گروه، کانال، نظرسنجی، پیام‌های ذخیره شده و پیام‌های خودتخریب',
      now,
      now
    );
  }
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
    verified: Boolean(u.verified),
    createdAt: u.created_at,
  };
}
