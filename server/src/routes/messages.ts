import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { queryAll, queryOne, runQuery, sanitizeUserForViewer } from '../db/database';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { emitToChat, emitToUser, formatMessage } from '../services/chatHelper';
import { sendMessagePushNotifications } from '../services/pushService';
import { extractFirstUrl, fetchLinkPreview } from '../services/linkPreview';
import { getMediaRetentionMode, safeDeleteUploadIfUnused } from '../services/mediaStorage';

function enrichMessageLinkPreview(messageId: string, chatId: string, text: string) {
  const url = extractFirstUrl(text);
  if (!url) return;
  fetchLinkPreview(url)
    .then((preview) => {
      if (!preview) return;
      const latest = queryOne<any>('SELECT * FROM messages WHERE id = ? AND is_deleted = 0', messageId);
      if (!latest) return;
      let meta: Record<string, any> = {};
      try {
        meta = JSON.parse(latest.metadata || '{}');
      } catch {
        meta = {};
      }
      meta.linkPreview = preview;
      runQuery('UPDATE messages SET metadata = ? WHERE id = ?', JSON.stringify(meta), messageId);
      const updated = queryOne('SELECT * FROM messages WHERE id = ?', messageId);
      if (!updated) return;
      const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
      for (const m of members) {
        emitToUser(m.user_id, 'message:updated', formatMessage(updated, m.user_id));
      }
    })
    .catch(() => {});
}

const router = Router();
router.use(authMiddleware);

router.get('/chats/:chatId/messages', (req: AuthRequest, res: Response) => {
  const { chatId } = req.params;
  const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 50));
  const before = Number(req.query.before) || Date.now() + 1000;

  const member = queryOne<{ cleared_before: number }>(
    'SELECT cleared_before FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!member) {
    res.status(403).json({ error: 'Not a member of this chat' });
    return;
  }

  const now = Date.now();
  const rows = queryAll(
    `SELECT * FROM messages
     WHERE chat_id = ? AND is_deleted = 0
       AND created_at > ? AND created_at < ?
       AND (expires_at = 0 OR expires_at > ?)
       AND deleted_for_users NOT LIKE ?
     ORDER BY created_at DESC LIMIT ?`,
    chatId,
    member.cleared_before || 0,
    before,
    now,
    `%"${req.userId}"%`,
    limit
  );

  // Increment channel views lightly (skip when ghost-peeking via ?peek=1)
  const isPeek = req.query.peek === '1' || req.query.peek === 'true';
  const chat = queryOne<{ type: string }>('SELECT type FROM chats WHERE id = ?', chatId);
  if (!isPeek && chat?.type === 'channel' && rows.length > 0) {
    for (const r of rows.slice(0, 10)) {
      runQuery('UPDATE messages SET views_count = views_count + 1 WHERE id = ?', r.id);
    }
  }

  const messages = rows.reverse().map((r) => formatMessage(r, req.userId));
  res.json({ messages, hasMore: rows.length === limit });
});

router.post('/chats/:chatId/messages', (req: AuthRequest, res: Response) => {
  const { chatId } = req.params;
  const member = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    req.userId
  );
  if (!member) {
    res.status(403).json({ error: 'Not a member of this chat' });
    return;
  }

  const chat = queryOne<any>('SELECT * FROM chats WHERE id = ?', chatId);
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }

  // Only owner/admin can post in a channel
  if (chat.type === 'channel' && member.role !== 'owner' && member.role !== 'admin') {
    res.status(403).json({ error: 'Only channel admins can post messages' });
    return;
  }

  // Enforce Slow Mode in groups for regular members (owner/admin exempt, like Telegram)
  if (chat.type === 'group' && chat.slow_mode_seconds > 0 && member.role === 'member') {
    const lastOwn = queryOne<{ created_at: number }>(
      `SELECT created_at FROM messages
       WHERE chat_id = ? AND sender_id = ? AND is_deleted = 0 AND type != 'system'
       ORDER BY created_at DESC LIMIT 1`,
      chatId,
      req.userId
    );
    if (lastOwn) {
      const elapsedMs = Date.now() - lastOwn.created_at;
      const limitMs = Number(chat.slow_mode_seconds) * 1000;
      if (elapsedMs < limitMs) {
        const retryAfterSeconds = Math.max(1, Math.ceil((limitMs - elapsedMs) / 1000));
        res.status(429).json({
          error: `Slow mode enabled. Wait ${retryAfterSeconds}s before sending another message.`,
          retryAfterSeconds,
        });
        return;
      }
    }
  }

  // Check if blocked in private chat
  if (chat.type === 'private') {
    const peer = queryOne<{ user_id: string }>(
      'SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id != ?',
      chatId,
      req.userId
    );
    if (peer) {
      const blocked = queryOne(
        'SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?',
        peer.user_id,
        req.userId
      );
      if (blocked) {
        res.status(403).json({ error: 'You cannot send messages to this user' });
        return;
      }
    }
  }

  const type = String(req.body.type || 'text');
  const content = String(req.body.content || '').trim();
  const mediaUrl = String(req.body.mediaUrl || '');
  const mediaName = String(req.body.mediaName || '');
  const mediaSize = Number(req.body.mediaSize || 0);
  const mediaMime = String(req.body.mediaMime || '');
  const mediaDuration = Number(req.body.mediaDuration || 0);
  const mediaWaveform = Array.isArray(req.body.mediaWaveform)
    ? JSON.stringify(req.body.mediaWaveform.slice(0, 64))
    : '';
  const metadata = req.body.metadata ? JSON.stringify(req.body.metadata) : '{}';
  const replyToId = String(req.body.replyToId || '');

  if (type === 'text' && !content) {
    res.status(400).json({ error: 'Message content cannot be empty' });
    return;
  }

  const now = Date.now();
  const msgId = uuidv4();
  const expiresAt = chat.auto_delete_seconds > 0 ? now + chat.auto_delete_seconds * 1000 : 0;

  runQuery(
    `INSERT INTO messages (
       id, chat_id, sender_id, type, content, media_url, media_name, media_size,
       media_mime, media_duration, media_waveform, metadata, reply_to_id, expires_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    msgId,
    chatId,
    req.userId,
    type,
    content,
    mediaUrl,
    mediaName,
    mediaSize,
    mediaMime,
    mediaDuration,
    mediaWaveform,
    metadata,
    replyToId,
    expiresAt,
    now,
    now
  );

  // Create Poll row if poll type
  if (type === 'poll' && req.body.poll) {
    const p = req.body.poll;
    const pollId = uuidv4();
    const rawOpts: string[] = Array.isArray(p.options) ? p.options.filter((o: any) => String(o).trim()) : [];
    const options = rawOpts.slice(0, 10).map((text, idx) => ({
      id: `opt_${idx}_${uuidv4().slice(0, 6)}`,
      text: String(text).trim(),
    }));
    const correctIdx = typeof p.correctIndex === 'number' ? p.correctIndex : -1;
    const correctOptionId = p.isQuiz && options[correctIdx] ? options[correctIdx].id : '';
    runQuery(
      `INSERT INTO polls (id, message_id, question, options, is_anonymous, allows_multiple, is_quiz, correct_option_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      pollId,
      msgId,
      String(p.question || content || 'Poll').trim(),
      JSON.stringify(options),
      p.isAnonymous ? 1 : 0,
      p.allowsMultiple ? 1 : 0,
      p.isQuiz ? 1 : 0,
      correctOptionId
    );
  }

  runQuery('UPDATE chats SET updated_at = ? WHERE id = ?', now, chatId);
  runQuery('UPDATE chat_members SET hidden = 0 WHERE chat_id = ?', chatId);
  runQuery(
    'UPDATE chat_members SET last_read_message_id = ?, unread_mark = 0 WHERE chat_id = ? AND user_id = ?',
    msgId,
    chatId,
    req.userId
  );

  const row = queryOne('SELECT * FROM messages WHERE id = ?', msgId);
  const formatted = formatMessage(row, req.userId);

  // Emit per-member so each gets accurate `me` flags
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  for (const m of members) {
    emitToUser(m.user_id, 'message:new', formatMessage(row, m.user_id));
  }

  // Deliver real background Web Push to recipients (even when their app is closed!)
  sendMessagePushNotifications(String(chatId), req.userId, formatted);

  // Non-blocking rich link preview fetch (SSRF-protected, fails silently offline)
  if (type === 'text' && content) {
    enrichMessageLinkPreview(msgId, String(chatId), content);
  }

  res.status(201).json({ message: formatted });
});

router.patch('/messages/:messageId', (req: AuthRequest, res: Response) => {
  const { messageId } = req.params;
  const content = String(req.body.content || '').trim();
  if (!content) {
    res.status(400).json({ error: 'Content cannot be empty' });
    return;
  }

  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
  if (!msg || msg.is_deleted) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }
  if (msg.sender_id !== req.userId) {
    res.status(403).json({ error: 'Can only edit your own messages' });
    return;
  }

  runQuery(
    'UPDATE messages SET content = ?, is_edited = 1, updated_at = ? WHERE id = ?',
    content,
    Date.now(),
    messageId
  );

  const updated = queryOne('SELECT * FROM messages WHERE id = ?', messageId);
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', msg.chat_id);
  for (const m of members) {
    emitToUser(m.user_id, 'message:updated', formatMessage(updated, m.user_id));
  }

  if (msg.type === 'text') {
    enrichMessageLinkPreview(String(messageId), String(msg.chat_id), content);
  }

  res.json({ message: formatMessage(updated, req.userId) });
});

router.delete('/messages/:messageId', (req: AuthRequest, res: Response) => {
  const { messageId } = req.params;
  const forEveryone = req.query.forEveryone === 'true';
  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }

  const membership = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    msg.chat_id,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  if (forEveryone && (msg.sender_id === req.userId || membership.role === 'owner' || membership.role === 'admin')) {
    runQuery('UPDATE messages SET is_deleted = 1, is_pinned = 0, updated_at = ? WHERE id = ?', Date.now(), messageId);
    if (msg.media_url) safeDeleteUploadIfUnused(msg.media_url);
    emitToChat(msg.chat_id, 'message:deleted', { chatId: msg.chat_id, messageId, forEveryone: true });
  } else {
    let deletedFor: string[] = [];
    try {
      deletedFor = JSON.parse(msg.deleted_for_users || '[]');
    } catch {
      deletedFor = [];
    }
    if (!deletedFor.includes(req.userId!)) {
      deletedFor.push(req.userId!);
      runQuery('UPDATE messages SET deleted_for_users = ? WHERE id = ?', JSON.stringify(deletedFor), messageId);
    }
    emitToUser(req.userId!, 'message:deleted', { chatId: msg.chat_id, messageId, forEveryone: false });
  }

  res.json({ ok: true });
});

router.post('/messages/:messageId/pin', (req: AuthRequest, res: Response) => {
  const { messageId } = req.params;
  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
  if (!msg || msg.is_deleted) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }
  const membership = queryOne(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    msg.chat_id,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const nextPinned = msg.is_pinned ? 0 : 1;
  runQuery('UPDATE messages SET is_pinned = ? WHERE id = ?', nextPinned, messageId);

  const updated = queryOne('SELECT * FROM messages WHERE id = ?', messageId);
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', msg.chat_id);
  for (const m of members) {
    emitToUser(m.user_id, 'message:updated', formatMessage(updated, m.user_id));
  }

  res.json({ message: formatMessage(updated, req.userId) });
});

router.post('/messages/:messageId/react', (req: AuthRequest, res: Response) => {
  const { messageId } = req.params;
  const emoji = String(req.body.emoji || '').trim();
  if (!emoji) {
    res.status(400).json({ error: 'Emoji is required' });
    return;
  }

  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
  if (!msg || msg.is_deleted) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }

  const existing = queryOne(
    'SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
    messageId,
    req.userId,
    emoji
  );
  if (existing) {
    runQuery(
      'DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
      messageId,
      req.userId,
      emoji
    );
  } else {
    runQuery(
      'INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)',
      messageId,
      req.userId,
      emoji,
      Date.now()
    );
  }

  const updated = queryOne('SELECT * FROM messages WHERE id = ?', messageId);
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', msg.chat_id);
  for (const m of members) {
    emitToUser(m.user_id, 'message:updated', formatMessage(updated, m.user_id));
  }

  res.json({ message: formatMessage(updated, req.userId) });
});

router.post('/messages/:messageId/forward', (req: AuthRequest, res: Response) => {
  const { messageId } = req.params;
  const targetChatIds: string[] = Array.isArray(req.body.targetChatIds)
    ? req.body.targetChatIds
    : [req.body.targetChatId].filter(Boolean);

  const orig = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
  if (!orig || orig.is_deleted) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }

  const origSender = orig.sender_id
    ? queryOne<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', orig.sender_id)
    : null;
  const forwardName = orig.forward_sender_name || origSender?.display_name || 'Peloro';

  const created: any[] = [];
  const now = Date.now();

  for (const targetChatId of targetChatIds) {
    const member = queryOne<{ role: string }>(
      'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
      targetChatId,
      req.userId
    );
    if (!member) continue;
    const targetChat = queryOne<any>('SELECT * FROM chats WHERE id = ?', targetChatId);
    if (!targetChat) continue;
    if (targetChat.type === 'channel' && member.role !== 'owner' && member.role !== 'admin') continue;

    const newId = uuidv4();
    runQuery(
      `INSERT INTO messages (
         id, chat_id, sender_id, type, content, media_url, media_name, media_size,
         media_mime, media_duration, media_waveform, metadata,
         forward_from_id, forward_sender_name, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId,
      targetChatId,
      req.userId,
      orig.type,
      orig.content,
      orig.media_url,
      orig.media_name,
      orig.media_size,
      orig.media_mime,
      orig.media_duration,
      orig.media_waveform,
      orig.metadata,
      orig.id,
      forwardName,
      now,
      now
    );

    runQuery('UPDATE chats SET updated_at = ? WHERE id = ?', now, targetChatId);
    const row = queryOne('SELECT * FROM messages WHERE id = ?', newId);
    created.push(formatMessage(row, req.userId));

    const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', targetChatId);
    const fmt = formatMessage(row, req.userId);
    for (const m of members) {
      emitToUser(m.user_id, 'message:new', formatMessage(row, m.user_id));
    }
    sendMessagePushNotifications(targetChatId, req.userId, fmt);
  }

  res.json({ messages: created });
});

router.post('/messages/batch-forward', (req: AuthRequest, res: Response) => {
  const messageIds: string[] = Array.isArray(req.body.messageIds) ? req.body.messageIds : [];
  const targetChatIds: string[] = Array.isArray(req.body.targetChatIds) ? req.body.targetChatIds : [];
  if (messageIds.length === 0 || targetChatIds.length === 0) {
    res.status(400).json({ error: 'messageIds and targetChatIds are required' });
    return;
  }

  let count = 0;
  for (const messageId of messageIds.slice(0, 50)) {
    const orig = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
    if (!orig || orig.is_deleted) continue;
    const origMeta = (() => { try { return JSON.parse(orig.metadata || '{}'); } catch { return {}; } })();
    if (origMeta.viewOnce) continue; // View-once media cannot be forwarded like Telegram!

    const origSender = orig.sender_id
      ? queryOne<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', orig.sender_id)
      : null;
    const forwardName = orig.forward_sender_name || origSender?.display_name || 'Peloro';
    const now = Date.now();

    for (const targetChatId of targetChatIds) {
      const member = queryOne<{ role: string }>(
        'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
        targetChatId,
        req.userId
      );
      if (!member) continue;
      const targetChat = queryOne<any>('SELECT * FROM chats WHERE id = ?', targetChatId);
      if (!targetChat) continue;
      if (targetChat.type === 'channel' && member.role !== 'owner' && member.role !== 'admin') continue;

      const newId = uuidv4();
      runQuery(
        `INSERT INTO messages (
           id, chat_id, sender_id, type, content, media_url, media_name, media_size,
           media_mime, media_duration, media_waveform, metadata,
           forward_from_id, forward_sender_name, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId,
        targetChatId,
        req.userId,
        orig.type,
        orig.content,
        orig.media_url,
        orig.media_name,
        orig.media_size,
        orig.media_mime,
        orig.media_duration,
        orig.media_waveform,
        orig.metadata,
        orig.id,
        forwardName,
        now,
        now
      );

      runQuery('UPDATE chats SET updated_at = ? WHERE id = ?', now, targetChatId);
      runQuery('UPDATE chat_members SET hidden = 0 WHERE chat_id = ?', targetChatId);
      const row = queryOne('SELECT * FROM messages WHERE id = ?', newId);
      const fmt = formatMessage(row, req.userId);
      const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', targetChatId);
      for (const m of members) {
        emitToUser(m.user_id, 'message:new', formatMessage(row, m.user_id));
      }
      sendMessagePushNotifications(targetChatId, req.userId, fmt);
      count++;
    }
  }

  res.json({ ok: true, count });
});

router.post('/messages/batch-delete', (req: AuthRequest, res: Response) => {
  const messageIds: string[] = Array.isArray(req.body.messageIds) ? req.body.messageIds : [];
  const forEveryone = Boolean(req.body.forEveryone);
  let deleted = 0;

  for (const messageId of messageIds.slice(0, 100)) {
    const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
    if (!msg) continue;
    const membership = queryOne<{ role: string }>(
      'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
      msg.chat_id,
      req.userId
    );
    if (!membership) continue;

    if (forEveryone && (msg.sender_id === req.userId || membership.role === 'owner' || membership.role === 'admin')) {
      runQuery('UPDATE messages SET is_deleted = 1, is_pinned = 0, updated_at = ? WHERE id = ?', Date.now(), messageId);
      if (msg.media_url) safeDeleteUploadIfUnused(msg.media_url);
      emitToChat(msg.chat_id, 'message:deleted', { chatId: msg.chat_id, messageId, forEveryone: true });
    } else {
      let deletedFor: string[] = [];
      try {
        deletedFor = JSON.parse(msg.deleted_for_users || '[]');
      } catch {
        deletedFor = [];
      }
      if (!deletedFor.includes(req.userId!)) {
        deletedFor.push(req.userId!);
        runQuery('UPDATE messages SET deleted_for_users = ? WHERE id = ?', JSON.stringify(deletedFor), messageId);
      }
      emitToUser(req.userId!, 'message:deleted', { chatId: msg.chat_id, messageId, forEveryone: false });
    }
    deleted++;
  }

  res.json({ ok: true, deleted });
});

router.post('/messages/:messageId/consume-view-once', (req: AuthRequest, res: Response) => {
  const messageId = String(req.params.messageId);
  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', messageId);
  if (!msg || msg.is_deleted) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }

  const membership = queryOne(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    msg.chat_id,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  let meta: Record<string, any> = {};
  try {
    meta = JSON.parse(msg.metadata || '{}');
  } catch {
    meta = {};
  }

  if (!meta.viewOnce) {
    res.status(400).json({ error: 'Not a view-once message' });
    return;
  }

  if (meta.viewedOnce) {
    res.status(410).json({ error: 'Media already viewed and expired' });
    return;
  }

  const mediaUrl = msg.media_url;
  const e2e = meta.e2e;

  // Mark as permanently viewed & erase URL + encryption key from DB so it cannot be reopened again
  meta.viewedOnce = true;
  meta.viewedAt = Date.now();
  delete meta.e2e;
  runQuery(
    'UPDATE messages SET metadata = ?, media_url = ?, updated_at = ? WHERE id = ?',
    JSON.stringify(meta),
    '',
    Date.now(),
    messageId
  );

  // Failsafe: permanently wipe View-Once ciphertext file from disk within 30s even if client disconnects
  if (mediaUrl) {
    setTimeout(() => {
      safeDeleteUploadIfUnused(mediaUrl, true);
    }, 30_000);
  }

  const updated = queryOne('SELECT * FROM messages WHERE id = ?', messageId);
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', msg.chat_id);
  for (const m of members) {
    emitToUser(m.user_id, 'message:updated', formatMessage(updated, m.user_id));
  }

  // Return mediaUrl + e2e key once to the viewer so the open viewer modal can decrypt it in RAM
  res.json({ ok: true, mediaUrl, e2e, message: formatMessage(updated, req.userId) });
});

// Called immediately after View-Once client fetches & decrypts media into RAM -> instant disk wipe!
router.post('/messages/:messageId/purge-view-once', (req: AuthRequest, res: Response) => {
  const messageId = String(req.params.messageId);
  const mediaUrl = String(req.body?.mediaUrl || '');
  const msg = queryOne<any>('SELECT chat_id, metadata FROM messages WHERE id = ?', messageId);
  if (!msg) {
    res.json({ ok: true });
    return;
  }
  const membership = queryOne(
    'SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?',
    msg.chat_id,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  if (mediaUrl.startsWith('/uploads/')) {
    safeDeleteUploadIfUnused(mediaUrl, true);
  }
  res.json({ ok: true });
});

// Called when recipient downloads & caches encrypted chat media locally.
// In Zero-Retention ('delivery') mode, private chat media is immediately wiped from server disk!
router.post('/messages/:messageId/media-delivered', (req: AuthRequest, res: Response) => {
  const messageId = String(req.params.messageId);
  if (getMediaRetentionMode() !== 'delivery') {
    res.json({ ok: true, purged: false });
    return;
  }
  const msg = queryOne<any>('SELECT id, chat_id, sender_id, media_url FROM messages WHERE id = ? AND is_deleted = 0', messageId);
  if (!msg || !msg.media_url || msg.sender_id === req.userId) {
    res.json({ ok: true, purged: false });
    return;
  }
  const membership = queryOne(
    'SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?',
    msg.chat_id,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const chat = queryOne<{ type: string }>('SELECT type FROM chats WHERE id = ?', msg.chat_id);
  if (chat?.type !== 'private') {
    res.json({ ok: true, purged: false });
    return;
  }
  const purged = safeDeleteUploadIfUnused(msg.media_url, true);
  res.json({ ok: true, purged });
});

router.post('/polls/:pollId/vote', (req: AuthRequest, res: Response) => {
  const { pollId } = req.params;
  const optionIds: string[] = Array.isArray(req.body.optionIds)
    ? req.body.optionIds
    : [req.body.optionId].filter(Boolean);

  const poll = queryOne<any>('SELECT * FROM polls WHERE id = ?', pollId);
  if (!poll || poll.is_closed) {
    res.status(404).json({ error: 'Poll not found or closed' });
    return;
  }

  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', poll.message_id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }

  // Toggle/replace votes
  runQuery('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?', pollId, req.userId);
  const allowed = poll.allows_multiple ? optionIds : optionIds.slice(0, 1);
  const now = Date.now();
  for (const oid of allowed) {
    runQuery(
      'INSERT OR IGNORE INTO poll_votes (poll_id, user_id, option_id, created_at) VALUES (?, ?, ?, ?)',
      pollId,
      req.userId,
      oid,
      now
    );
  }

  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', msg.chat_id);
  for (const m of members) {
    emitToUser(m.user_id, 'message:updated', formatMessage(msg, m.user_id));
  }

  res.json({ message: formatMessage(msg, req.userId) });
});

router.post('/chats/:chatId/read', (req: AuthRequest, res: Response) => {
  const chatId = String(req.params.chatId);
  const latest = queryOne<{ id: string }>(
    'SELECT id FROM messages WHERE chat_id = ? AND is_deleted = 0 ORDER BY created_at DESC LIMIT 1',
    chatId
  );
  if (latest) {
    runQuery(
      'UPDATE chat_members SET last_read_message_id = ?, unread_mark = 0 WHERE chat_id = ? AND user_id = ?',
      latest.id,
      chatId,
      req.userId
    );
    emitToChat(chatId, 'chat:read', { chatId, userId: req.userId, lastReadMessageId: latest.id });
  } else {
    runQuery(
      'UPDATE chat_members SET unread_mark = 0 WHERE chat_id = ? AND user_id = ?',
      chatId,
      req.userId
    );
  }
  res.json({ ok: true });
});

router.get('/messages/:messageId/comments', (req: AuthRequest, res: Response) => {
  const messageId = String(req.params.messageId);
  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ? AND is_deleted = 0', messageId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }
  const membership = queryOne(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    msg.chat_id,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const rows = queryAll<any>(
    `SELECT c.*, u.username, u.display_name, u.avatar_url, u.avatar_color, u.is_admin, u.verified, u.status_emoji
     FROM message_comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.message_id = ?
     ORDER BY c.created_at ASC
     LIMIT 200`,
    messageId
  );

  res.json({
    comments: rows.map((r) => ({
      id: r.id,
      messageId: r.message_id,
      chatId: r.chat_id,
      userId: r.user_id,
      content: r.content,
      createdAt: r.created_at,
      sender: sanitizeUserForViewer(
        {
          id: r.user_id,
          username: r.username,
          display_name: r.display_name,
          avatar_url: r.avatar_url,
          avatar_color: r.avatar_color,
          is_admin: r.is_admin,
          verified: r.verified,
          status_emoji: r.status_emoji,
        },
        req.userId
      ),
    })),
  });
});

router.post('/messages/:messageId/comments', (req: AuthRequest, res: Response) => {
  const messageId = String(req.params.messageId);
  const content = String(req.body.content || '').trim().slice(0, 1000);
  if (!content) {
    res.status(400).json({ error: 'Comment content cannot be empty' });
    return;
  }

  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ? AND is_deleted = 0', messageId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }
  const membership = queryOne(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    msg.chat_id,
    req.userId
  );
  if (!membership) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const id = uuidv4();
  const now = Date.now();
  runQuery(
    `INSERT INTO message_comments (id, message_id, chat_id, user_id, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    messageId,
    msg.chat_id,
    req.userId,
    content,
    now
  );

  const senderRow = queryOne('SELECT * FROM users WHERE id = ?', req.userId);
  const baseComment = {
    id,
    messageId,
    chatId: msg.chat_id,
    userId: req.userId,
    content,
    createdAt: now,
  };

  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', msg.chat_id);
  for (const m of members) {
    emitToUser(m.user_id, 'comment:new', {
      ...baseComment,
      sender: sanitizeUserForViewer(senderRow, m.user_id),
    });
    emitToUser(m.user_id, 'message:updated', formatMessage(msg, m.user_id));
  }

  res.status(201).json({
    comment: {
      ...baseComment,
      sender: sanitizeUserForViewer(senderRow, req.userId),
    },
  });
});

router.delete('/comments/:commentId', (req: AuthRequest, res: Response) => {
  const commentId = String(req.params.commentId);
  const c = queryOne<any>('SELECT * FROM message_comments WHERE id = ?', commentId);
  if (!c) {
    res.status(404).json({ error: 'Comment not found' });
    return;
  }
  const membership = queryOne<{ role: string }>(
    'SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?',
    c.chat_id,
    req.userId
  );
  const canDelete =
    c.user_id === req.userId ||
    req.isAdmin ||
    membership?.role === 'owner' ||
    membership?.role === 'admin';
  if (!canDelete) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  runQuery('DELETE FROM message_comments WHERE id = ?', commentId);
  const msg = queryOne<any>('SELECT * FROM messages WHERE id = ?', c.message_id);
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', c.chat_id);
  for (const m of members) {
    emitToUser(m.user_id, 'comment:deleted', { commentId, messageId: c.message_id, chatId: c.chat_id });
    if (msg) emitToUser(m.user_id, 'message:updated', formatMessage(msg, m.user_id));
  }

  res.json({ ok: true });
});

export default router;
