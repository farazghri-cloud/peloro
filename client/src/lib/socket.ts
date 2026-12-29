import { io, Socket } from 'socket.io-client';
import { getToken } from './api';

let socket: Socket | null = null;
let socketToken = '';

export function connectSocket(): Socket {
  const token = getToken();
  // Always reuse the same singleton Socket instance while connecting, connected, or auto-reconnecting
  // so listeners registered in App.tsx and CallOverlay.tsx are never orphaned!
  if (socket && socketToken === token) {
    if (!socket.connected && !socket.active) {
      socket.connect();
    }
    return socket;
  }
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  socketToken = token;
  socket = io(window.location.origin, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
  return socket;
}

export function getSocket(): Socket | null {
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  socketToken = '';
}
