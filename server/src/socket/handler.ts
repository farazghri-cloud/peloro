import { Server as SocketServer, Socket } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import { verifyToken } from '../middleware/auth';
import { queryAll, queryOne, runQuery, sanitizeUser } from '../db/database';
import {
  clearSocketActiveChat,
  emitToChat,
  emitToUser,
  formatMessage,
  isUserConnected,
  registerUserSocket,
  setSocketActiveChat,
  setSocketServer,
  unregisterUserSocket,
} from '../services/chatHelper';
import { sendPushToUser } from '../services/pushService';

interface ActiveCall {
  id: string;
  chatId: string;
  callerId: string;
  calleeId: string;
  callType: 'voice' | 'video';
  status: 'ringing' | 'connected';
  startedAt: number;
  connectedAt: number;
  timeout?: NodeJS.Timeout;
}

const activeCalls = new Map<string, ActiveCall>();
const userInCall = new Map<string, string>(); // userId -> callId

function logCallMessage(
  chatId: string,
  callerId: string,
  callType: 'voice' | 'video',
  status: string,
  durationSeconds: number
) {
  const now = Date.now();
  const msgId = uuidv4();
  runQuery(
    `INSERT INTO messages (id, chat_id, sender_id, type, content, metadata, created_at, updated_at)
     VALUES (?, ?, ?, 'call', '', ?, ?, ?)`,
    msgId,
    chatId,
    callerId,
    JSON.stringify({ callType, status, durationSeconds }),
    now,
    now
  );
  runQuery('UPDATE chats SET updated_at = ? WHERE id = ?', now, chatId);
  const row = queryOne('SELECT * FROM messages WHERE id = ?', msgId);
  const members = queryAll<{ user_id: string }>('SELECT user_id FROM chat_members WHERE chat_id = ?', chatId);
  for (const m of members) {
    emitToUser(m.user_id, 'message:new', formatMessage(row, m.user_id));
  }
}

function finalizeCall(callId: string, finalStatus: 'ended' | 'missed' | 'rejected' | 'busy') {
  const call = activeCalls.get(callId);
  if (!call) return;
  if (call.timeout) clearTimeout(call.timeout);

  const now = Date.now();
  const durationSeconds =
    call.status === 'connected' && call.connectedAt > 0
      ? Math.max(1, Math.round((now - call.connectedAt) / 1000))
      : 0;

  runQuery(
    'UPDATE calls SET status = ?, ended_at = ?, duration_seconds = ? WHERE id = ?',
    finalStatus,
    now,
    durationSeconds,
    callId
  );

  activeCalls.delete(callId);
  if (userInCall.get(call.callerId) === callId) userInCall.delete(call.callerId);
  if (userInCall.get(call.calleeId) === callId) userInCall.delete(call.calleeId);

  emitToUser(call.callerId, 'call:ended', { callId, status: finalStatus, durationSeconds });
  emitToUser(call.calleeId, 'call:ended', { callId, status: finalStatus, durationSeconds });

  logCallMessage(call.chatId, call.callerId, call.callType, finalStatus, durationSeconds);
}

export function setupSocketIO(io: SocketServer) {
  setSocketServer(io);

  io.use((socket, next) => {
    const token = (socket.handshake.auth?.token || socket.handshake.query?.token || '') as string;
    const payload = verifyToken(token);
    if (!payload) {
      next(new Error('Unauthorized'));
      return;
    }
    const session = queryOne(
      'SELECT id FROM sessions WHERE id = ? AND user_id = ?',
      payload.sessionId,
      payload.userId
    );
    if (!session) {
      next(new Error('Session expired'));
      return;
    }
    const u = queryOne<{ is_banned: number }>('SELECT is_banned FROM users WHERE id = ?', payload.userId);
    if (!u || u.is_banned) {
      next(new Error('Account suspended'));
      return;
    }
    (socket as any).userId = payload.userId;
    (socket as any).sessionId = payload.sessionId;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const userId = (socket as any).userId as string;
    socket.join(`user:${userId}`);
    registerUserSocket(userId, socket.id);

    const now = Date.now();
    runQuery('UPDATE users SET is_online = 1, last_seen = ? WHERE id = ?', now, userId);
    io.emit('user:presence', { userId, isOnline: true, lastSeen: now });

    // If user just opened/reconnected while a call is ringing for them, deliver the incoming call immediately!
    const pendingCallId = userInCall.get(userId);
    if (pendingCallId) {
      const pendingCall = activeCalls.get(pendingCallId);
      if (pendingCall && pendingCall.status === 'ringing' && pendingCall.calleeId === userId) {
        const caller = sanitizeUser(queryOne('SELECT * FROM users WHERE id = ?', pendingCall.callerId));
        socket.emit('call:incoming', {
          callId: pendingCall.id,
          chatId: pendingCall.chatId,
          callType: pendingCall.callType,
          peer: caller,
        });
      }
    }

    // Track which chat this socket is actively viewing in foreground (suppresses redundant push!)
    socket.on('chat:active', (data: { chatId: string | null }) => {
      setSocketActiveChat(socket.id, data?.chatId || null);
    });

    // Typing / recording voice / recording video indicator
    socket.on('chat:activity', (data: { chatId: string; activity: 'typing' | 'recording_voice' | 'recording_video' | 'idle' }) => {
      if (!data?.chatId) return;
      const u = queryOne<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', userId);
      emitToChat(data.chatId, 'chat:activity', {
        chatId: data.chatId,
        userId,
        displayName: u?.display_name || '',
        activity: data.activity || 'idle',
      });
    });

    // ---- WebRTC Call Signaling ----
    socket.on('call:initiate', (data: { chatId: string; targetUserId: string; callType: 'voice' | 'video' }) => {
      const { chatId, targetUserId } = data || {};
      const callType = data?.callType === 'video' ? 'video' : 'voice';
      if (!chatId || !targetUserId || targetUserId === userId) return;

      // Check block
      const blocked = queryOne(
        'SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?',
        targetUserId,
        userId
      );
      if (blocked) {
        socket.emit('call:error', { error: 'User is unavailable' });
        return;
      }

      // Auto-clean stale call lock if activeCalls entry no longer exists
      const existingMyCallId = userInCall.get(userId);
      if (existingMyCallId && !activeCalls.has(existingMyCallId)) {
        userInCall.delete(userId);
      }
      const existingTargetCallId = userInCall.get(targetUserId);
      if (existingTargetCallId && !activeCalls.has(existingTargetCallId)) {
        userInCall.delete(targetUserId);
      }

      if (userInCall.has(userId)) {
        socket.emit('call:error', { error: 'You are already in a call' });
        return;
      }

      const callId = uuidv4();
      const startedAt = Date.now();

      if (userInCall.has(targetUserId)) {
        runQuery(
          `INSERT INTO calls (id, chat_id, caller_id, callee_id, call_type, status, started_at, ended_at)
           VALUES (?, ?, ?, ?, ?, 'busy', ?, ?)`,
          callId,
          chatId,
          userId,
          targetUserId,
          callType,
          startedAt,
          startedAt
        );
        socket.emit('call:ended', { callId, status: 'busy', durationSeconds: 0 });
        logCallMessage(chatId, userId, callType, 'busy', 0);
        return;
      }

      if (!isUserConnected(targetUserId)) {
        runQuery(
          `INSERT INTO calls (id, chat_id, caller_id, callee_id, call_type, status, started_at, ended_at)
           VALUES (?, ?, ?, ?, ?, 'missed', ?, ?)`,
          callId,
          chatId,
          userId,
          targetUserId,
          callType,
          startedAt,
          startedAt
        );
        socket.emit('call:ended', { callId, status: 'missed', durationSeconds: 0 });
        logCallMessage(chatId, userId, callType, 'missed', 0);
        const callerRow = queryOne<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', userId);
        sendPushToUser(targetUserId, {
          title: callerRow?.display_name || 'Peloro',
          body: callType === 'video' ? '📹 تماس تصویری بی‌پاسخ' : '📞 تماس صوتی بی‌پاسخ',
          chatId,
          tag: `peloro-call-${callId}`,
          requireInteraction: true,
        }).catch(() => {});
        return;
      }

      runQuery(
        `INSERT INTO calls (id, chat_id, caller_id, callee_id, call_type, status, started_at)
         VALUES (?, ?, ?, ?, ?, 'ringing', ?)`,
        callId,
        chatId,
        userId,
        targetUserId,
        callType,
        startedAt
      );

      const callObj: ActiveCall = {
        id: callId,
        chatId,
        callerId: userId,
        calleeId: targetUserId,
        callType,
        status: 'ringing',
        startedAt,
        connectedAt: 0,
      };

      // Ring timeout 45 seconds
      callObj.timeout = setTimeout(() => {
        const current = activeCalls.get(callId);
        if (current && current.status === 'ringing') {
          finalizeCall(callId, 'missed');
        }
      }, 45000);

      activeCalls.set(callId, callObj);
      userInCall.set(userId, callId);
      userInCall.set(targetUserId, callId);

      const caller = sanitizeUser(queryOne('SELECT * FROM users WHERE id = ?', userId));
      const callee = sanitizeUser(queryOne('SELECT * FROM users WHERE id = ?', targetUserId));

      socket.emit('call:ringing', { callId, chatId, callType, peer: callee });
      emitToUser(targetUserId, 'call:incoming', { callId, chatId, callType, peer: caller });
      sendPushToUser(targetUserId, {
        title: caller?.displayName || 'Peloro',
        body: callType === 'video' ? '📹 تماس تصویری ورودی...' : '📞 تماس صوتی ورودی...',
        chatId,
        tag: `peloro-call-${callId}`,
        requireInteraction: true,
      }).catch(() => {});
    });

    socket.on('call:accept', (data: { callId?: string }) => {
      const lookupId = (data?.callId && activeCalls.has(data.callId) ? data.callId : userInCall.get(userId)) || '';
      const call = activeCalls.get(lookupId);
      if (!call || call.calleeId !== userId) return;
      if (call.timeout) clearTimeout(call.timeout);

      call.status = 'connected';
      call.connectedAt = Date.now();
      runQuery('UPDATE calls SET status = ?, connected_at = ? WHERE id = ?', 'connected', call.connectedAt, call.id);

      emitToUser(call.callerId, 'call:accepted', { callId: call.id });
      emitToUser(call.calleeId, 'call:accepted', { callId: call.id });
    });

    socket.on('call:reject', (data: { callId?: string }) => {
      const lookupId = (data?.callId && activeCalls.has(data.callId) ? data.callId : userInCall.get(userId)) || '';
      const call = activeCalls.get(lookupId);
      if (!call || (call.calleeId !== userId && call.callerId !== userId)) return;
      finalizeCall(call.id, call.calleeId === userId ? 'rejected' : 'missed');
    });

    socket.on('call:end', (data: { callId?: string }) => {
      const lookupId = (data?.callId && activeCalls.has(data.callId) ? data.callId : userInCall.get(userId)) || '';
      const call = activeCalls.get(lookupId);
      if (!call || (call.calleeId !== userId && call.callerId !== userId)) return;
      finalizeCall(call.id, call.status === 'connected' ? 'ended' : 'missed');
    });

    socket.on('call:offer', (data: { callId: string; sdp: any }) => {
      const call = activeCalls.get(data?.callId);
      if (!call) return;
      const peerId = call.callerId === userId ? call.calleeId : call.callerId;
      emitToUser(peerId, 'call:offer', { callId: call.id, sdp: data.sdp });
    });

    socket.on('call:answer', (data: { callId: string; sdp: any }) => {
      const call = activeCalls.get(data?.callId);
      if (!call) return;
      const peerId = call.callerId === userId ? call.calleeId : call.callerId;
      emitToUser(peerId, 'call:answer', { callId: call.id, sdp: data.sdp });
    });

    socket.on('call:ice-candidate', (data: { callId: string; candidate: any }) => {
      const call = activeCalls.get(data?.callId);
      if (!call) return;
      const peerId = call.callerId === userId ? call.calleeId : call.callerId;
      emitToUser(peerId, 'call:ice-candidate', { callId: call.id, candidate: data.candidate });
    });

    socket.on('call:media-state', (data: { callId: string; audioEnabled?: boolean; videoEnabled?: boolean; screenSharing?: boolean }) => {
      const call = activeCalls.get(data?.callId);
      if (!call) return;
      const peerId = call.callerId === userId ? call.calleeId : call.callerId;
      emitToUser(peerId, 'call:media-state', data);
    });

    socket.on('disconnect', () => {
      clearSocketActiveChat(socket.id);
      const allOffline = unregisterUserSocket(userId, socket.id);
      if (allOffline) {
        const lastSeen = Date.now();
        runQuery('UPDATE users SET is_online = 0, last_seen = ? WHERE id = ?', lastSeen, userId);
        io.emit('user:presence', { userId, isOnline: false, lastSeen });

        const activeCallId = userInCall.get(userId);
        if (activeCallId) {
          const call = activeCalls.get(activeCallId);
          if (call) {
            finalizeCall(activeCallId, call.status === 'connected' ? 'ended' : 'missed');
          }
        }
      }
    });
  });
}
