import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Forward,
  Info,
  Phone,
  Pin,
  Search,
  Send,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { formatDateDivider, formatLastSeen } from '../lib/format';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';
import { MessageBubble } from './MessageBubble';
import { MessageComposer } from './MessageComposer';
import { api } from '../lib/api';
import { uploadEncryptedMedia } from '../lib/mediaCrypto';
import { getSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';
import { startPreAcquireCallMedia } from '../lib/callMedia';

export const ChatWindow: React.FC = () => {
  const {
    user,
    chats,
    activeChatId,
    messagesByChat,
    activitiesByChat,
    selectedMessageIds,
    clearSelectedMessages,
    setForwardMessageIds,
    fetchMessages,
    rightDrawer,
    setRightDrawer,
    setMobileView,
    wallpaper,
    customWallpaperUrl,
    lang,
    setActiveCall,
    showToast,
  } = useStore();

  const chat = chats.find((c) => c.id === activeChatId) || null;
  const messages = activeChatId ? messagesByChat[activeChatId] || [] : [];
  const activities = activeChatId
    ? (activitiesByChat[activeChatId] || []).filter((a) => a.expiresAt > Date.now())
    : [];

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const needsInitialScrollRef = useRef<boolean>(true);
  const lastSeenMsgIdRef = useRef<string | null>(null);

  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [newWhileScrolledUp, setNewWhileScrolledUp] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [pinIndex, setPinIndex] = useState(0);
  const [dragging, setDragging] = useState(false);

  const scrollToBottom = (smooth = true) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setNewWhileScrolledUp(0);
    setShowScrollBottom(false);
  };

  // Reset scroll tracking every time the user switches or opens a chat
  useEffect(() => {
    needsInitialScrollRef.current = true;
    lastSeenMsgIdRef.current = null;
    setHasMore(true);
    setPinIndex(0);
    setNewWhileScrolledUp(0);
    setShowScrollBottom(false);
    if (messages.length > 0) {
      needsInitialScrollRef.current = false;
      lastSeenMsgIdRef.current = messages[messages.length - 1].id;
      requestAnimationFrame(() => scrollToBottom(false));
      setTimeout(() => scrollToBottom(false), 60);
    }
  }, [activeChatId]);

  // Handle initial message hydration + new incoming messages while scrolled up
  useEffect(() => {
    if (!activeChatId || messages.length === 0) return;
    const latest = messages[messages.length - 1];

    // First batch loaded after opening chat (including after app restart!) -> jump straight to latest!
    if (needsInitialScrollRef.current) {
      needsInitialScrollRef.current = false;
      lastSeenMsgIdRef.current = latest.id;
      requestAnimationFrame(() => scrollToBottom(false));
      setTimeout(() => scrollToBottom(false), 70);
      return;
    }

    // Only react if a genuinely newer message arrived at the bottom (not when loading older history at top)
    if (latest.id === lastSeenMsgIdRef.current) return;
    lastSeenMsgIdRef.current = latest.id;

    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isMine = latest.senderId === user?.id;

    if (isMine || distFromBottom < 180) {
      requestAnimationFrame(() => scrollToBottom(true));
    } else {
      // User is reading older messages -> keep scroll position and increment Telegram unread badge!
      setNewWhileScrolledUp((n) => n + 1);
      setShowScrollBottom(true);
    }
  }, [messages, activeChatId, user?.id]);

  const handleScroll = async () => {
    const el = scrollRef.current;
    if (!el || !chat) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const farFromBottom = distFromBottom > 180;
    setShowScrollBottom(farFromBottom);
    if (!farFromBottom && newWhileScrolledUp > 0) {
      setNewWhileScrolledUp(0);
    }

    if (el.scrollTop < 90 && hasMore && !loadingMore && messages.length > 0) {
      setLoadingMore(true);
      const prevHeight = el.scrollHeight;
      try {
        const more = await fetchMessages(chat.id, messages[0].createdAt);
        setHasMore(more);
        requestAnimationFrame(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight;
          }
        });
      } finally {
        setLoadingMore(false);
      }
    }
  };

  const jumpToMessage = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedId(id);
      setTimeout(() => setHighlightedId(null), 1800);
    }
  };

  const initiateCall = async (callType: 'voice' | 'video') => {
    if (!chat || chat.type !== 'private' || !chat.peer) return;
    const sock = getSocket();
    if (!sock) return;

    // Acquire mic/camera synchronously inside user click gesture (critical for iOS Safari / PWA!)
    try {
      await startPreAcquireCallMedia(callType === 'video');
    } catch {
      showToast(t(lang, 'httpsWarning'));
      return;
    }

    sounds.startRingtone(false);
    sock.emit('call:initiate', {
      chatId: chat.id,
      targetUserId: chat.peer.id,
      callType,
    });
    setActiveCall({
      callId: 'pending',
      chatId: chat.id,
      callType,
      direction: 'outgoing',
      status: 'ringing',
      peer: chat.peer,
      startedAt: Date.now(),
      connectedAt: 0,
      minimized: false,
    });
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!chat) return;
    const files = Array.from(e.dataTransfer.files || []);
    for (const file of files.slice(0, 5)) {
      try {
        const uploaded = await uploadEncryptedMedia(file, file.name);
        const type = file.type.startsWith('image/')
          ? 'image'
          : file.type.startsWith('video/')
            ? 'video'
            : file.type.startsWith('audio/')
              ? 'audio'
              : 'file';
        await api.post(`/api/chats/${chat.id}/messages`, {
          type,
          mediaUrl: uploaded.url,
          mediaName: uploaded.name,
          mediaSize: uploaded.size,
          mediaMime: uploaded.mime,
          metadata: uploaded.e2e ? { e2e: uploaded.e2e } : {},
        });
      } catch (err: any) {
        showToast(err.message || 'Upload failed');
      }
    }
  };

  const customWallpaperStyle: React.CSSProperties | undefined = customWallpaperUrl
    ? {
        backgroundImage: `linear-gradient(var(--wallpaper-overlay, rgba(10,16,26,0.42)), var(--wallpaper-overlay, rgba(10,16,26,0.42))), url(${customWallpaperUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }
    : undefined;

  if (!chat) {
    return (
      <main className="chat-main" data-wallpaper={customWallpaperUrl ? 'custom' : wallpaper} style={customWallpaperStyle}>
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            textAlign: 'center',
          }}
        >
          <div
            style={{
              background: 'var(--bg-pill)',
              color: '#fff',
              padding: '22px 28px',
              borderRadius: 20,
              backdropFilter: 'blur(10px)',
              maxWidth: 380,
            }}
          >
            <div
              style={{
                width: 60,
                height: 60,
                borderRadius: '50%',
                background: 'linear-gradient(135deg,#37aee2,#1e96c8)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 14,
              }}
            >
              <Send size={28} color="#fff" />
            </div>
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>{t(lang, 'selectChatPrompt')}</div>
            <div style={{ fontSize: 13, opacity: 0.85 }}>{t(lang, 'selectChatSub')}</div>
          </div>
        </div>
      </main>
    );
  }

  const displayName =
    chat.type === 'saved'
      ? t(lang, 'savedMessages')
      : chat.isDeletedAccount
        ? t(lang, 'deletedAccount')
        : chat.title;

  const renderSubtitle = () => {
    if (chat.isDeletedAccount || chat.blockedByPeer) {
      return <span>{t(lang, 'lastSeenLongTimeAgo')}</span>;
    }
    if (activities.length > 0) {
      const a = activities[0];
      const actText =
        a.activity === 'recording_voice'
          ? t(lang, 'recordingVoice')
          : a.activity === 'recording_video'
            ? t(lang, 'recordingVideo')
            : t(lang, 'typing');
      return (
        <span className="typing-status">
          <span className="typing-dots">
            <span />
            <span />
            <span />
          </span>
          <span>{chat.type === 'group' ? `${a.displayName} ${actText}` : actText}</span>
        </span>
      );
    }
    if (chat.type === 'saved') return 'Peloro Cloud';
    if (chat.isDeletedAccount || chat.blockedByPeer) {
      return <span style={{ color: 'var(--text-secondary)' }}>{t(lang, 'lastSeenLongTimeAgo')}</span>;
    }
    if (chat.type === 'private' && chat.peer) {
      const showOnline = Boolean(chat.peer.isOnline && !chat.peer.lastSeenHidden);
      return (
        <span style={{ color: showOnline ? 'var(--accent-bright)' : 'var(--text-secondary)' }}>
          {formatLastSeen(chat.peer.lastSeen, showOnline, lang, Boolean(chat.peer.lastSeenHidden))}
        </span>
      );
    }
    if (chat.type === 'channel') {
      return `${chat.memberCount} ${t(lang, 'subscribers')}`;
    }
    const baseMembers = `${chat.memberCount} ${t(lang, 'members')}`;
    return chat.slowModeSeconds ? `${baseMembers} • ⏱ ${chat.slowModeSeconds}s` : baseMembers;
  };

  const pinnedList = chat.pinnedMessages || [];
  const currentPinned = pinnedList[pinIndex % Math.max(1, pinnedList.length)];

  return (
    <main
      className="chat-main"
      data-wallpaper={customWallpaperUrl ? 'custom' : wallpaper}
      style={customWallpaperStyle}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Chat Header — switches to Telegram Multi-Select Action Bar when messages are selected */}
      <header className="chat-header">
        {selectedMessageIds.length > 0 ? (
          <div className="chat-header-inner" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button className="icon-btn" onClick={clearSelectedMessages} title={t(lang, 'cancel')}>
                <X size={21} />
              </button>
              <span style={{ fontWeight: 700, fontSize: 15.5 }}>
                {selectedMessageIds.length} {t(lang, 'selectedCount')}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: 13 }}
                onClick={() => setForwardMessageIds(selectedMessageIds)}
              >
                <Forward size={16} />
                {t(lang, 'forward')}
              </button>
              <button
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: 13, color: '#ff6b6b' }}
                onClick={async () => {
                  const forAll = window.confirm(
                    lang === 'fa'
                      ? `آیا ${selectedMessageIds.length} پیام انتخاب‌شده برای همه حذف شود؟ (انصراف = فقط برای من)`
                      : `Delete ${selectedMessageIds.length} selected messages for everyone? (Cancel = for me only)`
                  );
                  try {
                    await api.post('/api/messages/batch-delete', {
                      messageIds: selectedMessageIds,
                      forEveryone: forAll,
                    });
                    clearSelectedMessages();
                  } catch (e: any) {
                    showToast(e.message);
                  }
                }}
              >
                <Trash2 size={16} />
                {lang === 'fa' ? 'حذف' : 'Delete'}
              </button>
            </div>
          </div>
        ) : (
          <div className="chat-header-inner">
            <button
              className="icon-btn mobile-back-btn"
              onClick={() => setMobileView('list')}
              aria-label="Back"
            >
              {lang === 'fa' ? <ArrowRight size={22} /> : <ArrowLeft size={22} />}
            </button>

            <div
              className="chat-header-profile"
              onClick={() => setRightDrawer(rightDrawer === 'info' ? 'none' : 'info')}
            >
              <Avatar
                name={displayName}
                url={chat.avatarUrl}
                color={chat.avatarColor}
                size={38}
                isOnline={Boolean(chat.peer?.isOnline && !chat.blockedByPeer && !chat.peer?.lastSeenHidden)}
                type={chat.type}
                deleted={Boolean(chat.isDeletedAccount)}
              />

              <div className="chat-header-meta">
                <div className="chat-header-title" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</span>
                  {chat.peer?.statusEmoji && !chat.isDeletedAccount && !chat.blockedByPeer && (
                    <span style={{ fontSize: 15, flexShrink: 0 }}>{chat.peer.statusEmoji}</span>
                  )}
                  {chat.peer?.isAdmin && !chat.isDeletedAccount && <AdminStar size={15} />}
                </div>
                <div className="chat-header-subtitle">{renderSubtitle()}</div>
              </div>
            </div>

            <div className="chat-header-actions">
              {chat.type === 'private' && chat.peer && !chat.isDeletedAccount && !chat.blockedByMe && (
                <>
                  <button className="icon-btn" onClick={() => initiateCall('voice')} title={t(lang, 'voiceCall')}>
                    <Phone size={19} />
                  </button>
                  <button className="icon-btn" onClick={() => initiateCall('video')} title={t(lang, 'videoCall')}>
                    <Video size={19} />
                  </button>
                </>
              )}
              <button
                className={`icon-btn ${rightDrawer === 'search' ? 'accent' : ''}`}
                onClick={() => setRightDrawer(rightDrawer === 'search' ? 'none' : 'search')}
                title={t(lang, 'searchInChat')}
              >
                <Search size={19} />
              </button>
              <button
                className={`icon-btn chat-info-btn ${rightDrawer === 'info' ? 'accent' : ''}`}
                onClick={() => setRightDrawer(rightDrawer === 'info' ? 'none' : 'info')}
                title={t(lang, 'info')}
              >
                <Info size={19} />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Pinned Message Banner */}
      {currentPinned && (
        <div
          className="pinned-bar"
          onClick={() => {
            jumpToMessage(currentPinned.id);
            if (pinnedList.length > 1) setPinIndex((i) => (i + 1) % pinnedList.length);
          }}
        >
          <div className="pinned-bar-content">
            <div style={{ fontWeight: 600, color: 'var(--accent-bright)', fontSize: 12 }}>
              {t(lang, 'pinnedMessage')} {pinnedList.length > 1 ? `#${(pinIndex % pinnedList.length) + 1}` : ''}
            </div>
            <div
              style={{
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {currentPinned.content || currentPinned.mediaName || currentPinned.type}
            </div>
          </div>
          <Pin size={16} color="var(--accent-bright)" />
        </div>
      )}

      {/* Messages List */}
      <div ref={scrollRef} className="messages-scroll" onScroll={handleScroll}>
        <div className="messages-inner">
          <div className="messages-spacer" />
          {messages.length === 0 ? (
            <div className="system-msg" style={{ marginBottom: 24 }}>
              {t(lang, 'noMessagesYet')}
            </div>
          ) : (
            messages.map((m, idx) => {
              const prev = messages[idx - 1];
              const showDate =
                !prev ||
                new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();

              return (
                <React.Fragment key={m.id}>
                  {showDate && <div className="date-divider">{formatDateDivider(m.createdAt, lang)}</div>}
                  <MessageBubble
                    message={m}
                    chat={chat}
                    highlighted={highlightedId === m.id}
                    onJumpTo={jumpToMessage}
                    onRedial={initiateCall}
                  />
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>

      {/* Scroll to Bottom FAB with Telegram-style unread counter badge */}
      {(showScrollBottom || newWhileScrolledUp > 0) && (
        <button
          onClick={() => scrollToBottom(true)}
          className="scroll-bottom-fab"
        >
          {newWhileScrolledUp > 0 && (
            <span className="scroll-bottom-badge">{newWhileScrolledUp}</span>
          )}
          <ArrowDown size={20} />
        </button>
      )}

      {/* Drag & Drop File Overlay */}
      {dragging && (
        <div
          style={{
            position: 'absolute',
            inset: 14,
            borderRadius: 20,
            border: '3px dashed var(--accent-bright)',
            background: 'rgba(14, 22, 33, 0.85)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            zIndex: 40,
            pointerEvents: 'none',
            color: '#fff',
          }}
        >
          <Upload size={44} color="var(--accent-bright)" />
          <div style={{ fontWeight: 700, fontSize: 17 }}>{t(lang, 'dropFilesHere')}</div>
        </div>
      )}

      <MessageComposer chat={chat} />
    </main>
  );
};
