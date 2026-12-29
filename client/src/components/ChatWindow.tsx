import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Info,
  Phone,
  Pin,
  Search,
  Send,
  Upload,
  Video,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { formatDateDivider, formatLastSeen } from '../lib/format';
import { Avatar } from './Avatar';
import { MessageBubble } from './MessageBubble';
import { MessageComposer } from './MessageComposer';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';

export const ChatWindow: React.FC = () => {
  const {
    chats,
    activeChatId,
    messagesByChat,
    activitiesByChat,
    fetchMessages,
    rightDrawer,
    setRightDrawer,
    setMobileView,
    wallpaper,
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
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [pinIndex, setPinIndex] = useState(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    setHasMore(true);
    setPinIndex(0);
    setTimeout(() => scrollToBottom(false), 30);
  }, [activeChatId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom < 180) {
      scrollToBottom(true);
    }
  }, [messages.length]);

  const scrollToBottom = (smooth = true) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };

  const handleScroll = async () => {
    const el = scrollRef.current;
    if (!el || !chat) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distFromBottom > 250);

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

  const initiateCall = (callType: 'voice' | 'video') => {
    if (!chat || chat.type !== 'private' || !chat.peer) return;
    const sock = getSocket();
    if (!sock) return;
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
        const uploaded = await api.upload(file, file.name);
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
        });
      } catch (err: any) {
        showToast(err.message || 'Upload failed');
      }
    }
  };

  if (!chat) {
    return (
      <main className="chat-main" data-wallpaper={wallpaper}>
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

  const displayName = chat.type === 'saved' ? t(lang, 'savedMessages') : chat.title;

  const renderSubtitle = () => {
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
    if (chat.type === 'private' && chat.peer) {
      return (
        <span style={{ color: chat.peer.isOnline ? 'var(--accent-bright)' : 'var(--text-secondary)' }}>
          {formatLastSeen(chat.peer.lastSeen, chat.peer.isOnline, lang)}
        </span>
      );
    }
    if (chat.type === 'channel') {
      return `${chat.memberCount} ${t(lang, 'subscribers')}`;
    }
    return `${chat.memberCount} ${t(lang, 'members')}`;
  };

  const pinnedList = chat.pinnedMessages || [];
  const currentPinned = pinnedList[pinIndex % Math.max(1, pinnedList.length)];

  return (
    <main
      className="chat-main"
      data-wallpaper={wallpaper}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Chat Header */}
      <header className="chat-header">
        <div className="chat-header-left" onClick={() => setRightDrawer(rightDrawer === 'info' ? 'none' : 'info')}>
          <button
            className="icon-btn"
            style={{ display: window.innerWidth <= 860 ? 'inline-flex' : 'none' }}
            onClick={(e) => {
              e.stopPropagation();
              setMobileView('list');
            }}
          >
            {lang === 'fa' ? <ArrowRight size={21} /> : <ArrowLeft size={21} />}
          </button>

          <Avatar
            name={displayName}
            url={chat.avatarUrl}
            color={chat.avatarColor}
            size={42}
            isOnline={Boolean(chat.peer?.isOnline)}
            type={chat.type}
          />

          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {displayName}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{renderSubtitle()}</div>
          </div>
        </div>

        <div className="chat-header-actions">
          {chat.type === 'private' && chat.peer && (
            <>
              <button className="icon-btn" onClick={() => initiateCall('voice')} title={t(lang, 'voiceCall')}>
                <Phone size={20} />
              </button>
              <button className="icon-btn" onClick={() => initiateCall('video')} title={t(lang, 'videoCall')}>
                <Video size={20} />
              </button>
            </>
          )}
          <button
            className={`icon-btn ${rightDrawer === 'search' ? 'accent' : ''}`}
            onClick={() => setRightDrawer(rightDrawer === 'search' ? 'none' : 'search')}
            title={t(lang, 'searchInChat')}
          >
            <Search size={20} />
          </button>
          <button
            className={`icon-btn ${rightDrawer === 'info' ? 'accent' : ''}`}
            onClick={() => setRightDrawer(rightDrawer === 'info' ? 'none' : 'info')}
            title={t(lang, 'info')}
          >
            <Info size={20} />
          </button>
        </div>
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
          {messages.length === 0 ? (
            <div className="system-msg" style={{ marginTop: 40 }}>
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

      {/* Scroll to Bottom FAB */}
      {showScrollBottom && (
        <button
          onClick={() => scrollToBottom(true)}
          style={{
            position: 'absolute',
            bottom: 84,
            insetInlineEnd: 20,
            width: 44,
            height: 44,
            borderRadius: '50%',
            background: 'var(--bg-modal)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 12,
          }}
        >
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
