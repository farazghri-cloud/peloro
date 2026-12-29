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
import { connectSocket, disconnectSocket, getSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';
import {
  getNotificationPermission,
  showPeloroNotification,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from '../lib/notifications';

const activityTimers = new Map<string, number>();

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
  forwardMessageIds: string[];
  selectedMessageIds: string[];
  draftsByChat: Record<string, string>;
  lightboxUrl: string | null;
  viewOnceMedia: { url: string; type: 'image' | 'video'; caption?: string } | null;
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
  showPermissionsModal: boolean;
  folderTab: FolderTab;
  theme: ThemeMode;
  wallpaper: WallpaperStyle;
  customWallpaperUrl: string;
  fontSize: number;
  lang: LangCode;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
  notificationPreview: boolean;
  autoDownloadPhotos: boolean;
  autoDownloadVideos: boolean;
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
  setForwardMessageIds: (ids: string[]) => void;
  toggleSelectMessage: (id: string) => void;
  clearSelectedMessages: () => void;
  setDraft: (chatId: string, text: string) => void;
  setLightboxUrl: (url: string | null) => void;
  setViewOnceMedia: (media: { url: string; type: 'image' | 'video'; caption?: string } | null) => void;
  setRightDrawer: (mode: 'none' | 'info' | 'search') => void;
  setActiveModal: (modal: PeloroStore['activeModal']) => void;
  setShowPermissionsModal: (show: boolean) => void;
  setFolderTab: (tab: FolderTab) => void;
  setTheme: (theme: ThemeMode) => void;
  setWallpaper: (wp: WallpaperStyle) => void;
  setCustomWallpaperUrl: (url: string) => void;
  setFontSize: (px: number) => void;
  setLang: (lang: LangCode) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setNotificationPreview: (enabled: boolean) => void;
  setAutoDownloadPhotos: (enabled: boolean) => void;
  setAutoDownloadVideos: (enabled: boolean) => void;
  setMobileView: (view: 'list' | 'chat') => void;
  setActiveCall: (call: ActiveCallState | null) => void;
  patchActiveCall: (patch: Partial<ActiveCallState>) => void;
  showToast: (text: string) => void;
}

const savedTheme = (localStorage.getItem('peloro_theme') as ThemeMode) || 'night';
const savedWallpaper = (localStorage.getItem('peloro_wallpaper') as WallpaperStyle) || 'doodle';
const savedCustomWallpaper = localStorage.getItem('peloro_custom_wallpaper') || '';
const savedFontSize = (() => {
  const n = Number(localStorage.getItem('peloro_font_size'));
  return Number.isFinite(n) && n >= 12 && n <= 20 ? n : 14.5;
})();
const savedLang = (localStorage.getItem('peloro_lang') as LangCode) || 'fa';
const savedSound = localStorage.getItem('peloro_sound') !== 'false';
const savedNotif = localStorage.getItem('peloro_notifications') !== 'false';
const savedPreview = localStorage.getItem('peloro_notif_preview') !== 'false';
const savedAutoPhoto = localStorage.getItem('peloro_auto_dl_photo') === 'true';
const savedAutoVideo = localStorage.getItem('peloro_auto_dl_video') === 'true';
const savedDrafts: Record<string, string> = (() => {
  try {
    return JSON.parse(localStorage.getItem('peloro_drafts_v1') || '{}') || {};
  } catch {
    return {};
  }
})();
sounds.enabled = savedSound;

function sortChats(chats: Chat[]): Chat[] {
  return [...chats].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

function summarizeMessageForNotification(msg: Message, lang: LangCode, showPreview: boolean): string {
  if (!showPreview) return lang === 'fa' ? 'پیام جدید' : 'New message';
  if (msg.type === 'voice') return lang === 'fa' ? '🎙️ پیام صوتی' : '🎙️ Voice message';
  if (msg.type === 'video_note') return lang === 'fa' ? '⭕ ویدیو مسیج' : '⭕ Video message';
  if (msg.type === 'image') return lang === 'fa' ? '🖼️ تصویر' : '🖼️ Photo';
  if (msg.type === 'video') return lang === 'fa' ? '🎬 ویدیو' : '🎬 Video';
  if (msg.type === 'file') return `📎 ${msg.mediaName || (lang === 'fa' ? 'فایل' : 'File')}`;
  if (msg.type === 'sticker') return lang === 'fa' ? '✨ استیکر' : '✨ Sticker';
  if (msg.type === 'poll') return `📊 ${msg.poll?.question || (lang === 'fa' ? 'نظرسنجی' : 'Poll')}`;
  if (msg.type === 'location') return lang === 'fa' ? '📍 موقعیت مکانی' : '📍 Location';
  if (msg.type === 'call') return lang === 'fa' ? '📞 تماس' : '📞 Call';
  return msg.content.slice(0, 120);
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
  forwardMessageIds: [],
  selectedMessageIds: [],
  draftsByChat: savedDrafts,
  lightboxUrl: null,
  viewOnceMedia: null,
  rightDrawer: 'none',
  activeModal: 'none',
  showPermissionsModal: false,
  folderTab: 'all',
  theme: savedTheme,
  wallpaper: savedWallpaper,
  customWallpaperUrl: savedCustomWallpaper,
  fontSize: savedFontSize,
  lang: savedLang,
  soundEnabled: savedSound,
  notificationsEnabled: savedNotif,
  notificationPreview: savedPreview,
  autoDownloadPhotos: savedAutoPhoto,
  autoDownloadVideos: savedAutoVideo,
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
      connectSocket();
      const shouldPrompt = !localStorage.getItem('peloro_permissions_prompted');
      set({ user, authChecked: true, showPermissionsModal: shouldPrompt });
      await get().fetchChats();
      if (get().notificationsEnabled && getNotificationPermission() === 'granted') {
        subscribeToWebPush().catch(() => {});
      }
      // Handle cold-start deep link when user tapped a push notification while app was closed
      const params = new URLSearchParams(window.location.search);
      const targetChat = params.get('chat');
      if (targetChat) {
        get().selectChat(targetChat).catch(() => {});
        window.history.replaceState({}, '', '/');
      }
    } catch {
      setToken('');
      set({ user: null, authChecked: true });
    }
  },

  setAuth: async (token, user) => {
    setToken(token);
    connectSocket();
    const shouldPrompt = !localStorage.getItem('peloro_permissions_prompted');
    set({ user, authChecked: true, showPermissionsModal: shouldPrompt });
    await get().fetchChats();
    if (get().notificationsEnabled && getNotificationPermission() === 'granted') {
      subscribeToWebPush().catch(() => {});
    }
  },

  logout: async () => {
    await unsubscribeFromWebPush();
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
      showPermissionsModal: false,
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
      selectedMessageIds: [],
      mobileView: chatId ? 'chat' : 'list',
      rightDrawer: 'none',
    });
    getSocket()?.emit('chat:active', { chatId: document.hidden ? null : chatId });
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

      // Clear sender's typing indicator immediately on new message
      const curActs = s.activitiesByChat[msg.chatId] || [];
      const filteredActs = msg.senderId ? curActs.filter((a) => a.userId !== msg.senderId) : curActs;

      return {
        messagesByChat: { ...s.messagesByChat, [msg.chatId]: nextMsgs },
        activitiesByChat: { ...s.activitiesByChat, [msg.chatId]: filteredActs },
        chats: sortChats(nextChats),
      };
    });

    if (isActive && !isMine) {
      api.post(`/api/chats/${msg.chatId}/read`).catch(() => {});
    }

    const chat = get().chats.find((c) => c.id === msg.chatId);
    const categoryAllowed =
      !chat ||
      (chat.type === 'private' && state.user?.notifyPrivate !== false) ||
      (chat.type === 'group' && state.user?.notifyGroups !== false) ||
      (chat.type === 'channel' && state.user?.notifyChannels !== false);

    if (!isMine && !chat?.muted && categoryAllowed) {
      sounds.playMessagePop();
      if (state.notificationsEnabled && (document.hidden || !isActive)) {
        const title =
          chat && chat.type === 'group'
            ? `${msg.sender?.displayName || 'Peloro'} (${chat.title})`
            : msg.sender?.displayName || chat?.title || 'Peloro';
        const body = summarizeMessageForNotification(msg, state.lang, state.notificationPreview);
        showPeloroNotification({
          title,
          body,
          chatId: msg.chatId,
          onClick: () => get().selectChat(msg.chatId),
        });
      }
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
        c.peer?.id === userId && !c.blockedByPeer && !c.isDeletedAccount
          ? { ...c, peer: { ...c.peer, isOnline, lastSeen } }
          : c
      ),
    }));
  },

  onActivity: (chatId, userId, displayName, activity) => {
    if (userId === get().user?.id) return;
    const timerKey = `${chatId}:${userId}`;
    const prevTimer = activityTimers.get(timerKey);
    if (prevTimer) {
      clearTimeout(prevTimer);
      activityTimers.delete(timerKey);
    }

    set((s) => {
      const list = (s.activitiesByChat[chatId] || []).filter(
        (a) => a.userId !== userId && a.expiresAt > Date.now()
      );
      if (activity !== 'idle') {
        list.push({ userId, displayName, activity, expiresAt: Date.now() + 4500 });
      }
      return {
        activitiesByChat: { ...s.activitiesByChat, [chatId]: list },
      };
    });

    if (activity !== 'idle') {
      const tId = window.setTimeout(() => {
        activityTimers.delete(timerKey);
        set((s) => ({
          activitiesByChat: {
            ...s.activitiesByChat,
            [chatId]: (s.activitiesByChat[chatId] || []).filter((a) => a.userId !== userId),
          },
        }));
      }, 4500);
      activityTimers.set(timerKey, tId);
    }
  },

  setReplyTo: (msg) => set({ replyToMessage: msg, editingMessage: null }),
  setEditingMessage: (msg) => set({ editingMessage: msg, replyToMessage: null }),
  setForwardMessage: (msg) => set({ forwardMessage: msg, forwardMessageIds: msg ? [msg.id] : [] }),
  setForwardMessageIds: (ids) => set({ forwardMessageIds: ids, forwardMessage: null }),
  toggleSelectMessage: (id) =>
    set((s) => ({
      selectedMessageIds: s.selectedMessageIds.includes(id)
        ? s.selectedMessageIds.filter((x) => x !== id)
        : [...s.selectedMessageIds, id],
    })),
  clearSelectedMessages: () => set({ selectedMessageIds: [] }),
  setDraft: (chatId, text) =>
    set((s) => {
      const next = { ...s.draftsByChat };
      if (text) next[chatId] = text;
      else delete next[chatId];
      try {
        localStorage.setItem('peloro_drafts_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return { draftsByChat: next };
    }),
  setLightboxUrl: (url) => set({ lightboxUrl: url }),
  setViewOnceMedia: (viewOnceMedia) => set({ viewOnceMedia }),
  setRightDrawer: (mode) => set({ rightDrawer: mode }),
  setActiveModal: (modal) => set({ activeModal: modal }),
  setShowPermissionsModal: (showPermissionsModal) => set({ showPermissionsModal }),
  setFolderTab: (tab) => set({ folderTab: tab }),
  setTheme: (theme) => {
    localStorage.setItem('peloro_theme', theme);
    set({ theme });
  },
  setWallpaper: (wallpaper) => {
    localStorage.setItem('peloro_wallpaper', wallpaper);
    set({ wallpaper });
  },
  setCustomWallpaperUrl: (customWallpaperUrl) => {
    if (customWallpaperUrl) localStorage.setItem('peloro_custom_wallpaper', customWallpaperUrl);
    else localStorage.removeItem('peloro_custom_wallpaper');
    set({ customWallpaperUrl });
  },
  setFontSize: (px) => {
    const clamped = Math.max(12, Math.min(20, Math.round(px * 2) / 2));
    localStorage.setItem('peloro_font_size', String(clamped));
    set({ fontSize: clamped });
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
  setNotificationsEnabled: (notificationsEnabled) => {
    localStorage.setItem('peloro_notifications', String(notificationsEnabled));
    set({ notificationsEnabled });
  },
  setNotificationPreview: (notificationPreview) => {
    localStorage.setItem('peloro_notif_preview', String(notificationPreview));
    set({ notificationPreview });
  },
  setAutoDownloadPhotos: (autoDownloadPhotos) => {
    localStorage.setItem('peloro_auto_dl_photo', String(autoDownloadPhotos));
    set({ autoDownloadPhotos });
  },
  setAutoDownloadVideos: (autoDownloadVideos) => {
    localStorage.setItem('peloro_auto_dl_video', String(autoDownloadVideos));
    set({ autoDownloadVideos });
  },
  setMobileView: (mobileView) => {
    set({ mobileView });
    const active = mobileView === 'chat' && !document.hidden ? get().activeChatId : null;
    getSocket()?.emit('chat:active', { chatId: active });
  },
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
