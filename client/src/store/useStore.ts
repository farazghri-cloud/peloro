import { create } from 'zustand';
import {
  ActiveCallState,
  Chat,
  ChatActivity,
  FolderTab,
  LangCode,
  Message,
  ThemeMode,
  User,
  WallpaperStyle,
} from '../types';
import { api, getToken, setToken } from '../lib/api';
import { connectSocket, disconnectSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';

interface PeloroStore {
  user: User | null;
  authChecked: boolean;
  chats: Chat[];
  activeChatId: string | null;
  messagesByChat: Record<string, Message[]>;
  activitiesByChat: Record<string, ChatActivity[]>;
  activeCall: ActiveCallState | null;
  replyToMessage: Message | null;
  editingMessage: Message | null;
  forwardMessage: Message | null;
  lightboxUrl: string | null;
  rightDrawer: 'none' | 'info' | 'search';
  activeModal:
    | 'none'
    | 'settings'
    | 'admin'
    | 'new_group'
    | 'new_channel'
    | 'new_chat'
    | 'contacts'
    | 'calls'
    | 'poll'
    | 'join';
  folderTab: FolderTab;
  theme: ThemeMode;
  wallpaper: WallpaperStyle;
  lang: LangCode;
  soundEnabled: boolean;
  mobileView: 'list' | 'chat';
  toast: string | null;

  initAuth: () => Promise<void>;
  setAuth: (token: string, user: User) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: User) => void;

  fetchChats: () => Promise<void>;
  selectChat: (chatId: string | null) => Promise<void>;
  fetchMessages: (chatId: string, before?: number) => Promise<boolean>;
  upsertChat: (chat: Chat) => void;
  removeChat: (chatId: string) => void;

  onNewMessage: (msg: Message) => void;
  onUpdatedMessage: (msg: Message) => void;
  onDeletedMessage: (chatId: string, messageId: string) => void;
  onChatRead: (chatId: string, readerId: string) => void;
  onPresence: (userId: string, isOnline: boolean, lastSeen: number) => void;
  onActivity: (chatId: string, userId: string, displayName: string, activity: ChatActivity['activity']) => void;

  setReplyTo: (msg: Message | null) => void;
  setEditingMessage: (msg: Message | null) => void;
  setForwardMessage: (msg: Message | null) => void;
  setLightboxUrl: (url: string | null) => void;
  setRightDrawer: (mode: 'none' | 'info' | 'search') => void;
  setActiveModal: (modal: PeloroStore['activeModal']) => void;
  setFolderTab: (tab: FolderTab) => void;
  setTheme: (theme: ThemeMode) => void;
  setWallpaper: (wp: WallpaperStyle) => void;
  setLang: (lang: LangCode) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setMobileView: (view: 'list' | 'chat') => void;
  setActiveCall: (call: ActiveCallState | null) => void;
  patchActiveCall: (patch: Partial<ActiveCallState>) => void;
  showToast: (text: string) => void;
}

const savedTheme = (localStorage.getItem('peloro_theme') as ThemeMode) || 'night';
const savedWallpaper = (localStorage.getItem('peloro_wallpaper') as WallpaperStyle) || 'doodle';
const savedLang = (localStorage.getItem('peloro_lang') as LangCode) || 'fa';
const savedSound = localStorage.getItem('peloro_sound') !== 'false';
sounds.enabled = savedSound;

function sortChats(chats: Chat[]): Chat[] {
  return [...chats].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

export const useStore = create<PeloroStore>((set, get) => ({
  user: null,
  authChecked: false,
  chats: [],
  activeChatId: null,
  messagesByChat: {},
  activitiesByChat: {},
  activeCall: null,
  replyToMessage: null,
  editingMessage: null,
  forwardMessage: null,
  lightboxUrl: null,
  rightDrawer: 'none',
  activeModal: 'none',
  folderTab: 'all',
  theme: savedTheme,
  wallpaper: savedWallpaper,
  lang: savedLang,
  soundEnabled: savedSound,
  mobileView: 'list',
  toast: null,

  initAuth: async () => {
    const token = getToken();
    if (!token) {
      set({ user: null, authChecked: true });
      return;
    }
    try {
      const { user } = await api.get<{ user: User }>('/api/auth/me');
      set({ user, authChecked: true });
      connectSocket();
      await get().fetchChats();
    } catch {
      setToken('');
      set({ user: null, authChecked: true });
    }
  },

  setAuth: async (token, user) => {
    setToken(token);
    set({ user, authChecked: true });
    connectSocket();
    await get().fetchChats();
  },

  logout: async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore
    }
    disconnectSocket();
    setToken('');
    set({
      user: null,
      chats: [],
      activeChatId: null,
      messagesByChat: {},
      activeCall: null,
      rightDrawer: 'none',
      activeModal: 'none',
    });
  },

  updateUser: (user) => set({ user }),

  fetchChats: async () => {
    try {
      const { chats } = await api.get<{ chats: Chat[] }>('/api/chats');
      set({ chats: sortChats(chats) });
    } catch (e) {
      console.error('fetchChats failed:', e);
    }
  },

  selectChat: async (chatId) => {
    set({
      activeChatId: chatId,
      replyToMessage: null,
      editingMessage: null,
      mobileView: chatId ? 'chat' : 'list',
      rightDrawer: 'none',
    });
    if (!chatId) return;

    await get().fetchMessages(chatId);
    try {
      await api.post(`/api/chats/${chatId}/read`);
      set((s) => ({
        chats: s.chats.map((c) => (c.id === chatId ? { ...c, unreadCount: 0, unreadMark: false } : c)),
      }));
    } catch {
      // ignore
    }
  },

  fetchMessages: async (chatId, before) => {
    const query = before ? `?before=${before}&limit=50` : '?limit=50';
    const { messages, hasMore } = await api.get<{ messages: Message[]; hasMore: boolean }>(
      `/api/chats/${chatId}/messages${query}`
    );
    set((s) => {
      const existing = before ? s.messagesByChat[chatId] || [] : [];
      const merged = before ? [...messages, ...existing] : messages;
      const seen = new Set<string>();
      const deduped = merged.filter((m) => {
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return true;
      });
      return {
        messagesByChat: {
          ...s.messagesByChat,
          [chatId]: deduped,
        },
      };
    });
    return hasMore;
  },

  upsertChat: (chat) =>
    set((s) => {
      const idx = s.chats.findIndex((c) => c.id === chat.id);
      const next = idx >= 0 ? s.chats.map((c) => (c.id === chat.id ? chat : c)) : [chat, ...s.chats];
      return { chats: sortChats(next) };
    }),

  removeChat: (chatId) =>
    set((s) => ({
      chats: s.chats.filter((c) => c.id !== chatId),
      activeChatId: s.activeChatId === chatId ? null : s.activeChatId,
    })),

  onNewMessage: (msg) => {
    const state = get();
    const isActive = state.activeChatId === msg.chatId;
    const isMine = msg.senderId === state.user?.id;

    set((s) => {
      const prevMsgs = s.messagesByChat[msg.chatId] || [];
      const exists = prevMsgs.some((m) => m.id === msg.id);
      const nextMsgs = exists ? prevMsgs : [...prevMsgs, msg];

      const chatExists = s.chats.some((c) => c.id === msg.chatId);
      const nextChats = s.chats.map((c) => {
        if (c.id !== msg.chatId) return c;
        return {
          ...c,
          lastMessage: msg,
          updatedAt: msg.createdAt,
          unreadCount: isActive || isMine ? 0 : c.unreadCount + 1,
        };
      });

      if (!chatExists) {
        get().fetchChats();
      }

      return {
        messagesByChat: { ...s.messagesByChat, [msg.chatId]: nextMsgs },
        chats: sortChats(nextChats),
      };
    });

    if (isActive && !isMine) {
      api.post(`/api/chats/${msg.chatId}/read`).catch(() => {});
    }

    const chat = get().chats.find((c) => c.id === msg.chatId);
    if (!isMine && !chat?.muted) {
      sounds.playMessagePop();
    }
  },

  onUpdatedMessage: (msg) => {
    set((s) => {
      const prevMsgs = s.messagesByChat[msg.chatId] || [];
      const nextMsgs = prevMsgs.map((m) => (m.id === msg.id ? msg : m));
      const nextChats = s.chats.map((c) => {
        if (c.id !== msg.chatId) return c;
        let pinnedMessages = c.pinnedMessages || [];
        if (msg.isPinned) {
          const has = pinnedMessages.some((p) => p.id === msg.id);
          pinnedMessages = has
            ? pinnedMessages.map((p) => (p.id === msg.id ? msg : p))
            : [msg, ...pinnedMessages];
        } else {
          pinnedMessages = pinnedMessages.filter((p) => p.id !== msg.id);
        }
        return {
          ...c,
          pinnedMessages,
          lastMessage: c.lastMessage?.id === msg.id ? msg : c.lastMessage,
        };
      });
      return {
        messagesByChat: { ...s.messagesByChat, [msg.chatId]: nextMsgs },
        chats: nextChats,
      };
    });
  },

  onDeletedMessage: (chatId, messageId) => {
    set((s) => {
      const nextMsgs = (s.messagesByChat[chatId] || []).filter((m) => m.id !== messageId);
      const nextChats = s.chats.map((c) => {
        if (c.id !== chatId) return c;
        return {
          ...c,
          pinnedMessages: (c.pinnedMessages || []).filter((p) => p.id !== messageId),
          lastMessage:
            c.lastMessage?.id === messageId
              ? nextMsgs[nextMsgs.length - 1] || null
              : c.lastMessage,
        };
      });
      return {
        messagesByChat: { ...s.messagesByChat, [chatId]: nextMsgs },
        chats: nextChats,
      };
    });
  },

  onChatRead: (chatId, readerId) => {
    const me = get().user?.id;
    if (readerId === me) return;
    set((s) => {
      const msgs = s.messagesByChat[chatId];
      if (!msgs) return s;
      return {
        messagesByChat: {
          ...s.messagesByChat,
          [chatId]: msgs.map((m) => (m.senderId === me ? { ...m, isRead: true } : m)),
        },
        chats: s.chats.map((c) =>
          c.id === chatId && c.lastMessage && c.lastMessage.senderId === me
            ? { ...c, lastMessage: { ...c.lastMessage, isRead: true } }
            : c
        ),
      };
    });
  },

  onPresence: (userId, isOnline, lastSeen) => {
    set((s) => ({
      chats: s.chats.map((c) =>
        c.peer?.id === userId
          ? { ...c, peer: { ...c.peer, isOnline, lastSeen } }
          : c
      ),
    }));
  },

  onActivity: (chatId, userId, displayName, activity) => {
    if (userId === get().user?.id) return;
    set((s) => {
      const list = (s.activitiesByChat[chatId] || []).filter((a) => a.userId !== userId && a.expiresAt > Date.now());
      if (activity !== 'idle') {
        list.push({ userId, displayName, activity, expiresAt: Date.now() + 5000 });
      }
      return {
        activitiesByChat: { ...s.activitiesByChat, [chatId]: list },
      };
    });
  },

  setReplyTo: (msg) => set({ replyToMessage: msg, editingMessage: null }),
  setEditingMessage: (msg) => set({ editingMessage: msg, replyToMessage: null }),
  setForwardMessage: (msg) => set({ forwardMessage: msg }),
  setLightboxUrl: (url) => set({ lightboxUrl: url }),
  setRightDrawer: (mode) => set({ rightDrawer: mode }),
  setActiveModal: (modal) => set({ activeModal: modal }),
  setFolderTab: (tab) => set({ folderTab: tab }),
  setTheme: (theme) => {
    localStorage.setItem('peloro_theme', theme);
    set({ theme });
  },
  setWallpaper: (wallpaper) => {
    localStorage.setItem('peloro_wallpaper', wallpaper);
    set({ wallpaper });
  },
  setLang: (lang) => {
    localStorage.setItem('peloro_lang', lang);
    set({ lang });
  },
  setSoundEnabled: (soundEnabled) => {
    localStorage.setItem('peloro_sound', String(soundEnabled));
    sounds.enabled = soundEnabled;
    set({ soundEnabled });
  },
  setMobileView: (mobileView) => set({ mobileView }),
  setActiveCall: (activeCall) => set({ activeCall }),
  patchActiveCall: (patch) =>
    set((s) => ({ activeCall: s.activeCall ? { ...s.activeCall, ...patch } : null })),
  showToast: (text) => {
    set({ toast: text });
    setTimeout(() => {
      if (get().toast === text) set({ toast: null });
    }, 3200);
  },
}));
