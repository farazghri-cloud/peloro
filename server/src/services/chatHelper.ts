import { Server as SocketServer } from 'socket.io';
import { canViewLastSeen, queryAll, queryOne, sanitizeUserForViewer } from '../db/database';

let ioInstance: SocketServer | null = null;
const userSockets = new Map<string, Set<string>>();
const socketActiveChat = new Map<string, string | null>();

export function setSocketActiveChat(socketId: string, chatId: string | null) {
  if (chatId) socketActiveChat.set(socketId, chatId);
  else socketActiveChat.delete(socketId);
}

export function clearSocketActiveChat(socketId: string) {
  socketActiveChat.delete(socketId);
}

export function isUserViewingChat(userId: string, chatId: string): boolean {
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return false;
  for (const sid of sockets) {
    if (socketActiveChat.get(sid) === chatId) return true;
  }
  return false;
}

export function setSocketServer(io: SocketServer) {
  ioInstance = io;
}

export function getSocketServer(): SocketServer | null {
  return ioInstance;
}

export function registerUserSocket(userId: string, socketId: string) {
  if (!userSockets.has(userId)) {
    userSockets.set(userId, new Set());
  }
  userSockets.get(userId)!.add(socketId);
}

export function unregisterUserSocket(userId: string, socketId: string): boolean {
  const set = userSockets.get(userId);
  if (!set) return true;
  set.delete(socketId);
  if (set.size === 0) {
    userSockets.delete(userId);
    return true; // user is now completely offline
  }
  return false;
}

export function isUserConnected(userId: string): boolean {
  const set = userSockets.get(userId);
  return Boolean(set && set.size > 0);
}

export function emitToUser(userId: string, event: string, payload: any) {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
}

export function emitToChat(chatId: string, event: string, payload: any) {
  if (!ioInstance) return;
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  for (const m of members) {
    ioInstance.to(`user:${m.user_id}`).emit(event, payload);
  }
}

export function broadcastUserPresence(userId: string) {
  if (!ioInstance) return;
  const u = queryOne<any>('SELECT * FROM users WHERE id = ?', userId);
  if (!u) return;

  const isOnline = Boolean(u.is_online);
  const lastSeen = u.last_seen || 0;

  for (const viewerId of userSockets.keys()) {
    if (viewerId !== userId) {
      const blocked = queryOne(
        'SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?',
        userId,
        viewerId
      );
      if (blocked) continue;
    }

    if (canViewLastSeen(u, viewerId)) {
      ioInstance.to(`user:${viewerId}`).emit('user:presence', {
        userId,
        isOnline,
        lastSeen,
        lastSeenHidden: false,
      });
    } else {
      ioInstance.to(`user:${viewerId}`).emit('user:presence', {
        userId,
        isOnline: false,
        lastSeen: 0,
        lastSeenHidden: true,
      });
    }
  }
}

export function formatMessage(row: any, currentUserId?: string): any {
  if (!row) return null;

  const sender = row.sender_id
    ? sanitizeUserForViewer(queryOne('SELECT * FROM users WHERE id = ?', row.sender_id), currentUserId)
    : null;

  let replyTo = null;
  if (row.reply_to_id) {
    const r = queryOne('SELECT id, sender_id, type, content, media_name, is_deleted FROM messages WHERE id = ?', row.reply_to_id);
    if (r) {
      const rSender = r.sender_id
        ? queryOne<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', r.sender_id)
        : null;
      replyTo = {
        id: r.id,
        senderName: rSender?.display_name || 'Peloro',
        type: r.type,
        content: r.is_deleted ? '' : r.content,
        mediaName: r.media_name || '',
        isDeleted: Boolean(r.is_deleted),
      };
    }
  }

  const reactionRows = queryAll<{ emoji: string; user_id: string }>(
    'SELECT emoji, user_id FROM message_reactions WHERE message_id = ? ORDER BY created_at ASC',
    row.id
  );
  const reactionMap = new Map<string, { emoji: string; count: number; userIds: string[]; me: boolean }>();
  for (const rr of reactionRows) {
    if (!reactionMap.has(rr.emoji)) {
      reactionMap.set(rr.emoji, { emoji: rr.emoji, count: 0, userIds: [], me: false });
    }
    const entry = reactionMap.get(rr.emoji)!;
    entry.count++;
    entry.userIds.push(rr.user_id);
    if (currentUserId && rr.user_id === currentUserId) {
      entry.me = true;
    }
  }

  let poll = null;
  if (row.type === 'poll') {
    const p = queryOne('SELECT * FROM polls WHERE message_id = ?', row.id);
    if (p) {
      const options: Array<{ id: string; text: string }> = JSON.parse(p.options || '[]');
      const votes = queryAll<{ user_id: string; option_id: string }>(
        'SELECT user_id, option_id FROM poll_votes WHERE poll_id = ?',
        p.id
      );
      const uniqueVoters = new Set(votes.map((v) => v.user_id));
      const myVotes = currentUserId
        ? votes.filter((v) => v.user_id === currentUserId).map((v) => v.option_id)
        : [];
      poll = {
        id: p.id,
        question: p.question,
        isAnonymous: Boolean(p.is_anonymous),
        allowsMultiple: Boolean(p.allows_multiple),
        isQuiz: Boolean(p.is_quiz),
        correctOptionId: p.correct_option_id || '',
        isClosed: Boolean(p.is_closed),
        totalVoters: uniqueVoters.size,
        myVotes,
        options: options.map((opt) => {
          const optVotes = votes.filter((v) => v.option_id === opt.id);
          return {
            id: opt.id,
            text: opt.text,
            votes: optVotes.length,
            percentage: uniqueVoters.size > 0 ? Math.round((optVotes.length / uniqueVoters.size) * 100) : 0,
          };
        }),
      };
    }
  }

  let waveform: number[] = [];
  if (row.media_waveform) {
    try {
      waveform = JSON.parse(row.media_waveform);
    } catch {
      waveform = [];
    }
  }

  let metadata: Record<string, any> = {};
  if (row.metadata) {
    try {
      metadata = JSON.parse(row.metadata);
    } catch {
      metadata = {};
    }
  }

  // Determine read status (if any other member has read at or after this message)
  let isRead = false;
  if (row.sender_id) {
    const readRow = queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM chat_members cm
       JOIN messages m ON m.id = cm.last_read_message_id
       WHERE cm.chat_id = ? AND cm.user_id != ? AND m.created_at >= ?`,
      row.chat_id,
      row.sender_id,
      row.created_at
    );
    isRead = Boolean(readRow && readRow.cnt > 0);
  }

  const hideViewOnceUrl = Boolean(metadata.viewOnce) && row.sender_id !== currentUserId;
  const commentCountRow = queryOne<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM message_comments WHERE message_id = ?',
    row.id
  );

  return {
    id: row.id,
    chatId: row.chat_id,
    senderId: row.sender_id,
    sender,
    type: row.type,
    content: row.is_deleted ? '' : row.content,
    mediaUrl: row.is_deleted || hideViewOnceUrl ? '' : row.media_url,
    mediaName: row.media_name || '',
    mediaSize: row.media_size || 0,
    mediaMime: row.media_mime || '',
    mediaDuration: row.media_duration || 0,
    mediaWaveform: waveform,
    metadata,
    replyToId: row.reply_to_id || '',
    replyTo,
    forwardFromId: row.forward_from_id || '',
    forwardSenderName: row.forward_sender_name || '',
    isEdited: Boolean(row.is_edited),
    isPinned: Boolean(row.is_pinned),
    isDeleted: Boolean(row.is_deleted),
    isRead,
    expiresAt: row.expires_at || 0,
    viewsCount: row.views_count || 1,
    commentsCount: commentCountRow?.cnt || 0,
    reactions: Array.from(reactionMap.values()),
    poll,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function formatChatForUser(chatId: string, userId: string): any {
  const chat = queryOne('SELECT * FROM chats WHERE id = ?', chatId);
  if (!chat) return null;

  const membership = queryOne(
    'SELECT * FROM chat_members WHERE chat_id = ? AND user_id = ?',
    chatId,
    userId
  );
  if (!membership) return null;

  const memberCountRow = queryOne<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM chat_members WHERE chat_id = ?',
    chatId
  );
  const memberCount = memberCountRow?.cnt || 0;

  let peer: any = null;
  let isDeletedAccount = false;
  let blockedByMe = false;
  let blockedByPeer = false;

  if (chat.type === 'private') {
    const peerRow = queryOne(
      `SELECT u.* FROM chat_members cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.chat_id = ? AND cm.user_id != ? LIMIT 1`,
      chatId,
      userId
    );
    if (!peerRow) {
      isDeletedAccount = true;
    } else {
      peer = sanitizeUserForViewer(peerRow, userId);
      blockedByMe = Boolean(
        queryOne('SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?', userId, peer.id)
      );
      blockedByPeer = Boolean(
        queryOne('SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?', peer.id, userId)
      );
      if (blockedByPeer) {
        // Exactly like Telegram: blocked users see gray avatar, hidden bio, and "last seen a long time ago"
        peer = {
          ...peer,
          avatarUrl: '',
          avatarColor: '#7c8a99',
          isOnline: false,
          lastSeen: 0,
          lastSeenHidden: false,
          bio: '',
        };
      }
    }
  }

  const clearedBefore = membership.cleared_before || 0;
  const now = Date.now();

  const lastMsgRow = queryOne(
    `SELECT * FROM messages
     WHERE chat_id = ? AND is_deleted = 0 AND created_at > ?
       AND (expires_at = 0 OR expires_at > ?)
       AND deleted_for_users NOT LIKE ?
     ORDER BY created_at DESC LIMIT 1`,
    chatId,
    clearedBefore,
    now,
    `%"${userId}"%`
  );
  const lastMessage = lastMsgRow ? formatMessage(lastMsgRow, userId) : null;

  let lastReadCreatedAt = clearedBefore;
  if (membership.last_read_message_id) {
    const lr = queryOne<{ created_at: number }>(
      'SELECT created_at FROM messages WHERE id = ?',
      membership.last_read_message_id
    );
    if (lr && lr.created_at > lastReadCreatedAt) {
      lastReadCreatedAt = lr.created_at;
    }
  }

  const unreadRow = queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM messages
     WHERE chat_id = ? AND is_deleted = 0
       AND (sender_id IS NULL OR sender_id != ?)
       AND created_at > ?
       AND (expires_at = 0 OR expires_at > ?)
       AND deleted_for_users NOT LIKE ?`,
    chatId,
    userId,
    lastReadCreatedAt,
    now,
    `%"${userId}"%`
  );

  const pinnedRows = queryAll(
    `SELECT * FROM messages
     WHERE chat_id = ? AND is_pinned = 1 AND is_deleted = 0
       AND (expires_at = 0 OR expires_at > ?)
     ORDER BY created_at DESC`,
    chatId,
    now
  );

  const title =
    chat.type === 'saved'
      ? 'Saved Messages'
      : chat.type === 'private'
        ? peer?.displayName || 'Deleted Account'
        : chat.title;

  return {
    id: chat.id,
    type: chat.type,
    title,
    username: chat.type === 'private' ? peer?.username || '' : chat.username || '',
    description: chat.type === 'private' ? peer?.bio || '' : chat.description || '',
    avatarUrl: chat.type === 'private' ? peer?.avatarUrl || '' : chat.avatar_url || '',
    avatarColor:
      chat.type === 'private'
        ? isDeletedAccount || blockedByPeer
          ? '#7c8a99'
          : peer?.avatarColor || '#7c8a99'
        : chat.avatar_color || '#65aadd',
    inviteCode: chat.invite_code || '',
    isPublic: Boolean(chat.is_public),
    ownerId: chat.owner_id || '',
    autoDeleteSeconds: chat.auto_delete_seconds || 0,
    slowModeSeconds: chat.slow_mode_seconds || 0,
    memberCount,
    myRole: membership.role,
    pinned: Boolean(membership.pinned),
    muted: Boolean(membership.muted),
    archived: Boolean(membership.archived),
    folder: membership.folder || '',
    unreadMark: Boolean(membership.unread_mark),
    unreadCount: unreadRow?.cnt || 0,
    isDeletedAccount,
    blockedByMe,
    blockedByPeer,
    peer,
    lastMessage,
    pinnedMessages: pinnedRows.map((p) => formatMessage(p, userId)),
    createdAt: chat.created_at,
    updatedAt: lastMessage ? lastMessage.createdAt : chat.updated_at,
  };
}
