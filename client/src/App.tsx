import React, { useEffect } from 'react';
import { useStore } from './store/useStore';
import { connectSocket } from './lib/socket';
import { sounds } from './lib/sounds';
import { showPeloroNotification } from './lib/notifications';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar } from './components/Sidebar';
import { ChatWindow } from './components/ChatWindow';
import { RightDrawer } from './components/RightDrawer';
import { CallOverlay } from './components/CallOverlay';
import { Modals } from './components/Modals';
import { FoldersModal } from './components/FoldersModal';
import { CommentsModal } from './components/CommentsModal';
import { QrCodeModal } from './components/QrCodeModal';
import { ProfilePhotosModal } from './components/ProfilePhotosModal';
import { MessageEffectsOverlay } from './components/MessageEffectsOverlay';
import { AdminPanel } from './components/AdminPanel';
import { ChatPeekOverlay } from './components/ChatPeekOverlay';
import { IosInstallBanner, PermissionsModal } from './components/PermissionsModal';

export const App: React.FC = () => {
  const {
    user,
    authChecked,
    initAuth,
    theme,
    accentPreset,
    fontSize,
    lang,
    mobileView,
    toast,
    onNewMessage,
    onUpdatedMessage,
    onDeletedMessage,
    onChatRead,
    onPresence,
    onUserStatusEmoji,
    onUserAvatarColor,
    onUserAvatar,
    fetchStories,
    onActivity,
    upsertChat,
    removeChat,
    setActiveCall,
    patchActiveCall,
    showToast,
  } = useStore();

  useEffect(() => {
    initAuth();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-accent', accentPreset);
    document.documentElement.setAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('lang', lang);
    const themeColors: Record<string, string> = {
      night: '#111924',
      day: '#ffffff',
      tinted: '#16212e',
      midnight: '#09090c',
    };
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeColors[theme] || '#17212b');
    }
  }, [theme, accentPreset, lang]);

  useEffect(() => {
    document.documentElement.style.setProperty('--msg-font-size', `${fontSize}px`);
  }, [fontSize]);

  // Listen for Service Worker notification click messages
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'PELORO_OPEN_CHAT' && ev.data?.chatId) {
        useStore.getState().selectChat(ev.data.chatId);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  // Sync active viewing chat with server on tab visibility changes so push only fires when away
  useEffect(() => {
    if (!user) return;
    const syncActive = () => {
      const s = useStore.getState();
      const viewing =
        !document.hidden &&
        (window.innerWidth > 860 || s.mobileView === 'chat') &&
        s.peekChatId !== s.activeChatId
          ? s.activeChatId
          : null;
      connectSocket().emit('chat:active', { chatId: viewing });
    };
    document.addEventListener('visibilitychange', syncActive);
    window.addEventListener('focus', syncActive);
    return () => {
      document.removeEventListener('visibilitychange', syncActive);
      window.removeEventListener('focus', syncActive);
    };
  }, [user?.id]);

  // Global Socket.IO event wiring
  useEffect(() => {
    if (!user) return;
    const sock = connectSocket();
    if (!sock) return;

    const handleNewMsg = (msg: any) => onNewMessage(msg);
    const handleUpdMsg = (msg: any) => onUpdatedMessage(msg);
    const handleDelMsg = (d: any) => onDeletedMessage(d.chatId, d.messageId);
    const handleChatNew = (chat: any) => upsertChat(chat);
    const handleChatUpd = (chat: any) => upsertChat(chat);
    const handleChatRem = (d: any) => removeChat(d.chatId);
    const handleChatRead = (d: any) => onChatRead(d.chatId, d.userId);
    const handlePresence = (d: any) => onPresence(d.userId, d.isOnline, d.lastSeen, d.lastSeenHidden);
    const handleUserStatus = (d: any) => onUserStatusEmoji(d.userId, d.statusEmoji || '');
    const handleUserAvatarColor = (d: any) => onUserAvatarColor(d.userId, d.avatarColor || '#65aadd');
    const handleUserAvatar = (d: any) => onUserAvatar(d.userId, d.avatarUrl || '');
    const handleStoriesUpdated = () => fetchStories();
    const handleActivity = (d: any) => onActivity(d.chatId, d.userId, d.displayName, d.activity);

    const handleCallRinging = (d: any) => {
      patchActiveCall({ callId: d.callId, status: 'ringing' });
    };

    const handleCallIncoming = (d: any) => {
      sounds.startRingtone(true);
      setActiveCall({
        callId: d.callId,
        chatId: d.chatId,
        callType: d.callType,
        direction: 'incoming',
        status: 'ringing',
        peer: d.peer,
        startedAt: Date.now(),
        connectedAt: 0,
        minimized: false,
      });
      if (useStore.getState().notificationsEnabled) {
        showPeloroNotification({
          title: d.peer?.displayName || 'Peloro',
          body:
            d.callType === 'video'
              ? lang === 'fa' ? '📹 تماس تصویری ورودی...' : '📹 Incoming video call...'
              : lang === 'fa' ? '📞 تماس صوتی ورودی...' : '📞 Incoming voice call...',
          chatId: d.chatId,
          tag: `peloro-call-${d.callId}`,
          requireInteraction: true,
        });
      }
    };

    const handleCallEnded = (d: any) => {
      sounds.stopRingtone();
      setActiveCall(null);
      if (d?.status === 'busy') showToast('User is busy');
      else if (d?.status === 'rejected') showToast('Call declined');
      else if (d?.status === 'missed') showToast('No answer');
    };

    const handleCallError = (d: any) => {
      sounds.stopRingtone();
      setActiveCall(null);
      if (d?.error) showToast(d.error);
    };

    const handleBanned = () => {
      showToast('Account suspended by administrator');
      useStore.getState().logout();
    };

    sock.on('message:new', handleNewMsg);
    sock.on('message:updated', handleUpdMsg);
    sock.on('message:deleted', handleDelMsg);
    sock.on('chat:new', handleChatNew);
    sock.on('chat:updated', handleChatUpd);
    sock.on('chat:removed', handleChatRem);
    sock.on('chat:read', handleChatRead);
    sock.on('user:presence', handlePresence);
    sock.on('user:status', handleUserStatus);
    sock.on('user:avatar_color', handleUserAvatarColor);
    sock.on('user:avatar', handleUserAvatar);
    sock.on('stories:updated', handleStoriesUpdated);
    sock.on('chat:activity', handleActivity);
    sock.on('call:ringing', handleCallRinging);
    sock.on('call:incoming', handleCallIncoming);
    sock.on('call:ended', handleCallEnded);
    sock.on('call:error', handleCallError);
    sock.on('account:banned', handleBanned);

    return () => {
      sock.off('message:new', handleNewMsg);
      sock.off('message:updated', handleUpdMsg);
      sock.off('message:deleted', handleDelMsg);
      sock.off('chat:new', handleChatNew);
      sock.off('chat:updated', handleChatUpd);
      sock.off('chat:removed', handleChatRem);
      sock.off('chat:read', handleChatRead);
      sock.off('user:presence', handlePresence);
      sock.off('user:status', handleUserStatus);
      sock.off('user:avatar_color', handleUserAvatarColor);
      sock.off('user:avatar', handleUserAvatar);
      sock.off('stories:updated', handleStoriesUpdated);
      sock.off('chat:activity', handleActivity);
      sock.off('call:ringing', handleCallRinging);
      sock.off('call:incoming', handleCallIncoming);
      sock.off('call:ended', handleCallEnded);
      sock.off('call:error', handleCallError);
      sock.off('account:banned', handleBanned);
    };
  }, [user?.id]);

  if (!authChecked) {
    return (
      <div
        style={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)',
        }}
      >
        Peloro...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <div className="peloro-app" data-mobile-view={mobileView}>
      <Sidebar />
      <ChatWindow />
      <RightDrawer />
      <CallOverlay />
      <Modals />
      <FoldersModal />
      <CommentsModal />
      <QrCodeModal />
      <ProfilePhotosModal />
      <ChatPeekOverlay />
      <MessageEffectsOverlay />
      <AdminPanel />
      <PermissionsModal />
      <IosInstallBanner />
      {toast && <div className="peloro-toast">{toast}</div>}
    </div>
  );
};

export default App;
