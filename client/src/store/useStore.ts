import { create } from 'zustand';
import {
  AccentPreset,
  ActiveCallState,
  Chat,
  ChatActivity,
  CustomFolder,
  FolderTab,
  LangCode,
  Message,
  MessageEffectType,
  ProfileGalleryTarget,
  QrModalData,
  StoryGroup,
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
  customFolders: CustomFolder[];
  storyGroups: StoryGroup[];
  activeChatId: string | null;
  peekChatId: string | null;
  messagesByChat: Record<string, Message[]>;
  activitiesByChat: Record<string, ChatActivity[]>;
  activeCall: ActiveCallState | null;
  replyToMessage: Message | null;
  editingMessage: Message | null;
  forwardMessage: Message | null;
  forwardMessageIds: string[];
  commentsMessage: Message | null;
  qrModalData: QrModalData | null;
  profileGallery: ProfileGalleryTarget | null;
  activeEffect: { id: number; type: MessageEffectType } | null;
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
    | 'join'
    | 'folders';
  showPermissionsModal: boolean;
  folderTab: FolderTab;
  theme: ThemeMode;
  accentPreset: AccentPreset;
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
  fetchFolders: () => Promise<void>;
  fetchStories: () => Promise<void>;
  selectChat: (chatId: string | null) => Promise<void>;
  setPeekChatId: (chatId: string | null) => void;
  fetchMessages: (chatId: string, before?: number, peek?: boolean) => Promise<boolean>;
  upsertChat: (chat: Chat) => void;
  removeChat: (chatId: string) => void;

  onNewMessage: (msg: Message) => void;
  onUpdatedMessage: (msg: Message) => void;
  onDeletedMessage: (chatId: string, messageId: string) => void;
  onChatRead: (chatId: string, readerId: string) => void;
  onPresence: (userId: string, isOnline: boolean, lastSeen: number, lastSeenHidden?: boolean) => void;
  onUserStatusEmoji: (userId: string, statusEmoji: string) => void;
  onUserAvatarColor: (userId: string, avatarColor: string) => void;
  onUserAvatar: (userId: string, avatarUrl: string) => void;
  onActivity: (chatId: string, userId: string, displayName: string, activity: ChatActivity['activity']) => void;

  setReplyTo: (msg: Message | null) => void;
  setEditingMessage: (msg: Message | null) => void;
  setForwardMessage: (msg: Message | null) => void;
  setForwardMessageIds: (ids: string[]) => void;
  setCommentsMessage: (msg: Message | null) => void;
  setQrModalData: (data: QrModalData | null) => void;
  setProfileGallery: (target: ProfileGalleryTarget | null) => void;
  triggerEffect: (type: MessageEffectType) => void;
  clearEffect: (id: number) => void;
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
  setAccentPreset: (accent: AccentPreset) => void;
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
const savedAccent = (localStorage.getItem('peloro_accent_preset') as AccentPreset) || 'blue';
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
  if (msg.metadata?.viewOnce) {
    return msg.type === 'video'
      ? lang === 'fa'
        ? '🔥 ویدیو یک‌بارمصرف'
        : '🔥 View-once video'
      : lang === 'fa'
        ? '🔥 عکس یک‌بارمصرف'
        : '🔥 View-once photo';
  }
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
  customFolders: [],
  storyGroups: [],
  activeChatId: null,
  peekChatId: null,
  messagesByChat: {},
  activitiesByChat: {},
  activeCall: null,
  replyToMessage: null,
  editingMessage: null,
  forwardMessage: null,
  forwardMessageIds: [],
  commentsMessage: null,
  qrModalData: null,
  profileGallery: null,
  activeEffect: null,
  selectedMessageIds: [],
  draftsByChat: savedDrafts,
  lightboxUrl: null,
  viewOnceMedia: null,
  rightDrawer: 'none',
  activeModal: 'none',
  showPermissionsModal: false,
  folderTab: 'all',
  theme: savedTheme,
  accentPreset: savedAccent,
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
      get().fetchFolders().catch(() => {});
      get().fetchStories().catch(() => {});
      if (get().notificationsEnabled && getNotificationPermission() === 'granted') {
        subscribeToWebPush().catch(() => {});
      }
      // Handle cold-start deep links (?chat=..., ?u=username, ?join=code)
      const params = new URLSearchParams(window.location.search);
      const targetChat = params.get('chat');
      const targetUser = params.get('u');
      const joinCode = params.get('join');
      if (targetChat) {
        get().selectChat(targetChat).catch(() => {});
        window.history.replaceState({}, '', '/');
      } else if (joinCode) {
        api
          .post<{ chat: Chat }>('/api/chats/join', { inviteCode: joinCode, username: joinCode })
          .then(({ chat }) => {
            get().upsertChat(chat);
            get().selectChat(chat.id);
          })
          .catch(() => {});
        window.history.replaceState({}, '', '/');
      } else if (targetUser) {
        api
          .get<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(targetUser)}`)
          .then(async (res) => {
            const match = (res.users || []).find(
              (u) => u.username.toLowerCase() === targetUser.replace(/^@/, '').toLowerCase()
            );
            if (match) {
              const { chat } = await api.post<{ chat: Chat }>('/api/chats/private', { userId: match.id });
              get().upsertChat(chat);
              await get().selectChat(chat.id);
            }
          })
          .catch(() => {});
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
    get().fetchFolders().catch(() => {});
    get().fetchStories().catch(() => {});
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
      customFolders: [],
      storyGroups: [],
      activeChatId: null,
      messagesByChat: {},
      activeCall: null,
      commentsMessage: null,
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

  fetchFolders: async () => {
    try {
      const { folders } = await api.get<{ folders: CustomFolder[] }>('/api/folders');
      set({ customFolders: folders || [] });
    } catch {
      // ignore
    }
  },

  fetchStories: async () => {
    try {
      const { groups } = await api.get<{ groups: StoryGroup[] }>('/api/stories');
      set({ storyGroups: groups || [] });
    } catch {
      // ignore
    }
  },

  selectChat: async (chatId) => {
    set({
      activeChatId: chatId,
      peekChatId: null,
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

  setPeekChatId: (chatId) => {
    set({ peekChatId: chatId });
    const s = get();
    if (chatId) {
      if (s.activeChatId === chatId) {
        getSocket()?.emit('chat:active', { chatId: null });
      }
    } else {
      const viewing =
        !document.hidden && (window.innerWidth > 860 || s.mobileView === 'chat') ? s.activeChatId : null;
      getSocket()?.emit('chat:active', { chatId: viewing });
    }
  },

  fetchMessages: async (chatId, before, peek = false) => {
    const params = new URLSearchParams({ limit: '50' });
    if (before) params.set('before', String(before));
    if (peek) params.set('peek', '1');
    const { messages, hasMore } = await api.get<{ messages: Message[]; hasMore: boolean }>(
      `/api/chats/${chatId}/messages?${params.toString()}`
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
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 860;
    const isViewingList = isMobileViewport && state.mobileView === 'list';
    const isPeekingThisChat = state.peekChatId === msg.chatId;
    const isActive =
      state.activeChatId === msg.chatId &&
      !isViewingList &&
      !isPeekingThisChat &&
      !document.hidden;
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

    if (isActive && msg.metadata?.effect) {
      get().triggerEffect(msg.metadata.effect as MessageEffectType);
    }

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

  onPresence: (userId, isOnline, lastSeen, lastSeenHidden = false) => {
    set((s) => ({
      chats: s.chats.map((c) =>
        c.peer?.id === userId && !c.blockedByPeer && !c.isDeletedAccount
          ? {
              ...c,
              peer: {
                ...c.peer,
                isOnline: lastSeenHidden ? false : isOnline,
                lastSeen: lastSeenHidden ? 0 : lastSeen,
                lastSeenHidden: Boolean(lastSeenHidden),
              },
            }
          : c
      ),
    }));
  },

  onUserStatusEmoji: (userId, statusEmoji) => {
    set((s) => ({
      user: s.user && s.user.id === userId ? { ...s.user, statusEmoji } : s.user,
      chats: s.chats.map((c) =>
        c.peer?.id === userId ? { ...c, peer: { ...c.peer, statusEmoji } } : c
      ),
    }));
  },

  onUserAvatarColor: (userId, avatarColor) => {
    set((s) => ({
      user: s.user && s.user.id === userId ? { ...s.user, avatarColor } : s.user,
      chats: s.chats.map((c) =>
        c.peer?.id === userId && !c.blockedByPeer && !c.isDeletedAccount
          ? { ...c, avatarColor, peer: { ...c.peer, avatarColor } }
          : c
      ),
    }));
  },

  onUserAvatar: (userId, avatarUrl) => {
    set((s) => ({
      user: s.user && s.user.id === userId ? { ...s.user, avatarUrl } : s.user,
      chats: s.chats.map((c) =>
        c.peer?.id === userId && !c.blockedByPeer && !c.isDeletedAccount
          ? { ...c, avatarUrl, peer: { ...c.peer, avatarUrl } }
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
  setCommentsMessage: (commentsMessage) => set({ commentsMessage }),
  setQrModalData: (qrModalData) => set({ qrModalData }),
  setProfileGallery: (profileGallery) => set({ profileGallery }),
  triggerEffect: (type) => set({ activeEffect: { id: Date.now() + Math.floor(Math.random() * 1000), type } }),
  clearEffect: (id) => set((s) => (s.activeEffect?.id === id ? { activeEffect: null } : s)),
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
  setAccentPreset: (accentPreset) => {
    localStorage.setItem('peloro_accent_preset', accentPreset);
    set({ accentPreset });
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
