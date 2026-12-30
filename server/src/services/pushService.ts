import fs from 'fs';
import path from 'path';
import webpush from 'web-push';
import { config } from '../config';
import { queryAll, queryOne, runQuery } from '../db/database';
import { isUserViewingChat } from './chatHelper';

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

let vapidKeys: VapidKeys | null = null;

function initVapid(): VapidKeys {
  if (vapidKeys) return vapidKeys;

  const keyFile = path.join(config.dataDir, '.vapid_keys.json');
  if (fs.existsSync(keyFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
      if (parsed.publicKey && parsed.privateKey) {
        vapidKeys = parsed;
      }
    } catch {
      // regenerate below
    }
  }

  if (!vapidKeys) {
    vapidKeys = webpush.generateVAPIDKeys();
    fs.writeFileSync(keyFile, JSON.stringify(vapidKeys, null, 2), { mode: 0o600 });
  }

  const host = config.domain || 'peloro.app';
  const subject = host.includes('@') ? `mailto:${host}` : `mailto:admin@${host}`;
  webpush.setVapidDetails(subject, vapidKeys.publicKey, vapidKeys.privateKey);
  return vapidKeys;
}

export function getVapidPublicKey(): string {
  return initVapid().publicKey;
}

export function savePushSubscription(
  userId: string,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } }
) {
  initVapid();
  runQuery(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       created_at = excluded.created_at`,
    sub.endpoint,
    userId,
    sub.keys.p256dh,
    sub.keys.auth,
    Date.now()
  );
}

export function removePushSubscription(endpoint: string) {
  runQuery('DELETE FROM push_subscriptions WHERE endpoint = ?', endpoint);
}

export interface PushPayload {
  title: string;
  body: string;
  chatId?: string;
  tag?: string;
  requireInteraction?: boolean;
  forceShow?: boolean;
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  initVapid();
  const subs = queryAll<{ endpoint: string; p256dh: string; auth: string }>(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?',
    userId
  );
  if (subs.length === 0) return 0;

  const data = JSON.stringify(payload);
  let sent = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          data,
          { TTL: 86400, urgency: payload.requireInteraction ? 'high' : 'normal' }
        );
        sent++;
      } catch (err: any) {
        const code = err?.statusCode;
        if (code === 404 || code === 410) {
          removePushSubscription(sub.endpoint);
        }
      }
    })
  );

  return sent;
}

function summarizeBody(msg: any): string {
  if (msg.metadata?.viewOnce) {
    return msg.type === 'video' ? '🔥 ویدیو یک‌بارمصرف' : '🔥 عکس یک‌بارمصرف';
  }
  switch (msg.type) {
    case 'voice':
      return '🎙️ پیام صوتی';
    case 'video_note':
      return '⭕ ویدیو مسیج';
    case 'image':
      return msg.content ? `🖼️ ${msg.content.slice(0, 90)}` : '🖼️ تصویر';
    case 'video':
      return msg.content ? `🎬 ${msg.content.slice(0, 90)}` : '🎬 ویدیو';
    case 'file':
      return `📎 ${msg.mediaName || 'فایل'}`;
    case 'audio':
      return `🎵 ${msg.mediaName || 'فایل صوتی'}`;
    case 'sticker':
      return `${msg.metadata?.emoji || '✨'} استیکر`;
    case 'poll':
      return `📊 ${msg.poll?.question || 'نظرسنجی'}`;
    case 'location':
      return '📍 موقعیت مکانی';
    case 'call':
      return msg.metadata?.callType === 'video' ? '📹 تماس تصویری' : '📞 تماس صوتی';
    default:
      return String(msg.content || 'پیام جدید')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\|\|(.*?)\|\|/g, '•••')
        .slice(0, 140);
  }
}

export function sendMessagePushNotifications(chatId: string, senderId: string | undefined, msg: any) {
  const chat = queryOne<{ type: string; title: string }>('SELECT type, title FROM chats WHERE id = ?', chatId);
  if (!chat || chat.type === 'saved') return;

  const members = queryAll<{
    user_id: string;
    muted: number;
    notify_private: number;
    notify_groups: number;
    notify_channels: number;
  }>(
    `SELECT cm.user_id, cm.muted, u.notify_private, u.notify_groups, u.notify_channels
     FROM chat_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.chat_id = ? AND cm.muted = 0 AND u.is_banned = 0`,
    chatId
  );

  const senderName = msg.sender?.displayName || 'Peloro';
  const title =
    chat.type === 'group'
      ? `${senderName} (${chat.title})`
      : chat.type === 'channel'
        ? chat.title
        : senderName;
  const body = summarizeBody(msg);

  for (const m of members) {
    if (senderId && m.user_id === senderId) continue;
    // Skip push if user disabled this chat category in Settings
    if (chat.type === 'private' && m.notify_private === 0) continue;
    if (chat.type === 'group' && m.notify_groups === 0) continue;
    if (chat.type === 'channel' && m.notify_channels === 0) continue;
    // Skip push if recipient is actively viewing this exact chat right now!
    if (isUserViewingChat(m.user_id, chatId)) continue;

    sendPushToUser(m.user_id, {
      title,
      body,
      chatId,
      tag: `peloro-chat-${chatId}`,
    }).catch(() => {});
  }
}
