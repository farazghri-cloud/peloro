import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCheck,
  EyeOff,
  FileText,
  Flame,
  Mail,
  MailOpen,
  MapPin,
  Mic,
  Phone,
  Pin,
  Play,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Chat, Message } from '../types';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { memoryBlobCache } from '../lib/mediaCrypto';
import { formatDateDivider, formatDuration, formatFileSize, formatLastSeen, formatTime } from '../lib/format';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';

function renderPeekFormattedText(text: string): React.ReactNode {
  if (!text) return null;
  const cleaned = text.replace(/\|\|(.*?)\|\|/g, '••••');
  return cleaned;
}

export const ChatPeekOverlay: React.FC = () => {
  const {
    user,
    chats,
    peekChatId,
    setPeekChatId,
    messagesByChat,
    activitiesByChat,
    fetchMessages,
    selectChat,
    upsertChat,
    removeChat,
    wallpaper,
    customWallpaperUrl,
    lang,
    showToast,
  } = useStore();

  const chat = peekChatId ? chats.find((c) => c.id === peekChatId) || null : null;
  const messages: Message[] = peekChatId ? messagesByChat[peekChatId] || [] : [];
  const activities = peekChatId
    ? (activitiesByChat[peekChatId] || []).filter((a) => a.expiresAt > Date.now())
    : [];

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const initialScrolledRef = useRef<boolean>(false);
  const lastMsgIdRef = useRef<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteForEveryone, setDeleteForEveryone] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Ghost-fetch messages via ?peek=1 (never sends read receipt or channel view)
  useEffect(() => {
    if (!peekChatId) {
      initialScrolledRef.current = false;
      lastMsgIdRef.current = null;
      setDeleteDialogOpen(false);
      return;
    }

    let cancelled = false;
    initialScrolledRef.current = false;
    lastMsgIdRef.current = null;
    setHasMore(true);
    setLoading(true);

    fetchMessages(peekChatId, undefined, true)
      .then((more) => {
        if (!cancelled) setHasMore(more);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPeekChatId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [peekChatId]);

  // Keep scroll anchored at bottom on initial load & when live incoming messages arrive while near bottom
  useLayoutEffect(() => {
    if (!peekChatId || messages.length === 0) return;
    const el = scrollRef.current;
    if (!el) return;
    const latest = messages[messages.length - 1];

    if (!initialScrolledRef.current) {
      initialScrolledRef.current = true;
      lastMsgIdRef.current = latest.id;
      el.scrollTop = el.scrollHeight;
      requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      });
      return;
    }

    if (latest.id !== lastMsgIdRef.current) {
      lastMsgIdRef.current = latest.id;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distFromBottom < 140) {
        requestAnimationFrame(() => {
          scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
        });
      }
    }
  }, [peekChatId, messages.length]);

  if (!peekChatId || !chat) return null;

  const displayName =
    chat.type === 'saved'
      ? t(lang, 'savedMessages')
      : chat.isDeletedAccount
        ? t(lang, 'deletedAccount')
        : chat.title;
  const isUnread = chat.unreadCount > 0 || chat.unreadMark;
  const pinnedList = chat.pinnedMessages || [];
  const latestPinned = pinnedList[0];

  const handleScroll = async () => {
    const el = scrollRef.current;
    if (!el || loadingMore || !hasMore || messages.length === 0) return;
    if (el.scrollTop < 60) {
      const prevHeight = el.scrollHeight;
      setLoadingMore(true);
      try {
        const more = await fetchMessages(chat.id, messages[0].createdAt, true);
        setHasMore(more);
        requestAnimationFrame(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight + el.scrollTop;
          }
        });
      } catch {
        // ignore
      } finally {
        setLoadingMore(false);
      }
    }
  };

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
        <span className="chat-typing-text">
          {chat.type === 'group' ? `${a.displayName} ${actText}` : actText}
        </span>
      );
    }
    if (chat.type === 'saved') return 'Peloro Cloud';
    if (chat.isDeletedAccount) return t(lang, 'deletedAccount');
    if (chat.type === 'private' && chat.peer) {
      if (chat.blockedByPeer) return t(lang, 'lastSeenLongTimeAgo');
      const showOnline = Boolean(chat.peer.isOnline && !chat.peer.lastSeenHidden);
      return (
        <span style={{ color: showOnline ? 'var(--accent-bright)' : 'var(--text-secondary)' }}>
          {formatLastSeen(chat.peer.lastSeen, showOnline, lang, Boolean(chat.peer.lastSeenHidden))}
        </span>
      );
    }
    if (chat.type === 'channel') return `${chat.memberCount} ${t(lang, 'subscribers')}`;
    return `${chat.memberCount} ${t(lang, 'members')}`;
  };

  const toggleSetting = async (patch: Record<string, any>) => {
    setPeekChatId(null);
    try {
      const { chat: updated } = await api.patch<{ chat: Chat }>(`/api/chats/${chat.id}/settings`, patch);
      upsertChat(updated);
    } catch {
      // ignore
    }
  };

  const toggleUnread = async () => {
    setPeekChatId(null);
    try {
      if (isUnread) {
        await api.post(`/api/chats/${chat.id}/read`);
        const { chat: updated } = await api.patch<{ chat: Chat }>(`/api/chats/${chat.id}/settings`, {
          unreadMark: false,
        });
        upsertChat({ ...updated, unreadCount: 0, unreadMark: false });
      } else {
        const { chat: updated } = await api.patch<{ chat: Chat }>(`/api/chats/${chat.id}/settings`, {
          unreadMark: true,
        });
        upsertChat(updated);
      }
    } catch {
      // ignore
    }
  };

  const confirmDeleteChat = async () => {
    setDeleting(true);
    try {
      const res = await api.delete(`/api/chats/${chat.id}?forEveryone=${deleteForEveryone}`);
      setDeleteDialogOpen(false);
      setPeekChatId(null);
      if (res.clearedOnly) {
        upsertChat({ ...chat, lastMessage: null, unreadCount: 0, unreadMark: false });
        showToast(t(lang, 'clearHistory'));
      } else {
        removeChat(chat.id);
        showToast(t(lang, 'deleteChat'));
      }
    } catch (e: any) {
      showToast(e.message || 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const canDeleteForEveryone =
    chat.type === 'private' ||
    ((chat.type === 'group' || chat.type === 'channel') && (chat.myRole === 'owner' || chat.myRole === 'admin'));

  const customWallpaperStyle: React.CSSProperties | undefined = customWallpaperUrl
    ? {
        backgroundImage: `linear-gradient(var(--wallpaper-overlay, rgba(10,16,26,0.42)), var(--wallpaper-overlay, rgba(10,16,26,0.42))), url(${customWallpaperUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }
    : undefined;

  const renderPeekMessageBody = (m: Message) => {
    if (m.metadata?.viewOnce) {
      return (
        <div className="peek-media-pill">
          <Flame size={15} color="#ff9500" />
          <span>{m.type === 'video' ? t(lang, 'viewOnceVideo') : t(lang, 'viewOncePhoto')}</span>
        </div>
      );
    }

    if (m.type === 'sticker') {
      return (
        <div style={{ fontSize: 48, lineHeight: 1.1, padding: '2px 4px' }}>
          {m.mediaUrl ? (
            <img src={m.mediaUrl} alt="sticker" style={{ width: 92, height: 92, objectFit: 'contain' }} />
          ) : (
            m.metadata?.emoji || m.content || '✨'
          )}
        </div>
      );
    }

    if (m.type === 'image' && m.mediaUrl) {
      const cached = memoryBlobCache.get(m.mediaUrl)?.url;
      if (m.metadata?.e2e && !cached) {
        return (
          <div className="peek-media-pill">
            <span>🔒 🖼️</span>
            <span>{m.content || t(lang, 'photo')}</span>
          </div>
        );
      }
      return (
        <div className="peek-media-box">
          <img src={cached || m.mediaUrl} alt={m.content || 'photo'} loading="lazy" />
          {m.content && <div className="peek-caption">{renderPeekFormattedText(m.content)}</div>}
        </div>
      );
    }

    if (m.type === 'video' && m.mediaUrl) {
      const cached = memoryBlobCache.get(m.mediaUrl)?.url;
      if (m.metadata?.e2e && !cached) {
        return (
          <div className="peek-media-pill">
            <span>🔒 🎬</span>
            <span>{m.content || t(lang, 'video')}</span>
          </div>
        );
      }
      return (
        <div className="peek-media-box">
          <div className="peek-video-thumb">
            <video src={cached || m.mediaUrl} preload="metadata" muted playsInline />
            <span className="peek-play-badge">
              <Play size={16} fill="#fff" color="#fff" />
            </span>
          </div>
          {m.content && <div className="peek-caption">{renderPeekFormattedText(m.content)}</div>}
        </div>
      );
    }

    if (m.type === 'video_note') {
      const cached = m.mediaUrl ? memoryBlobCache.get(m.mediaUrl)?.url : undefined;
      return (
        <div className="peek-video-note">
          {(cached || (!m.metadata?.e2e && m.mediaUrl)) ? (
            <video src={cached || m.mediaUrl} preload="metadata" muted playsInline />
          ) : (
            <Video size={26} color="#fff" />
          )}
          <span className="peek-play-badge">
            <Play size={15} fill="#fff" color="#fff" />
          </span>
        </div>
      );
    }

    if (m.type === 'voice') {
      return (
        <div className="peek-media-pill">
          <Mic size={15} color="var(--accent-bright)" />
          <span>{t(lang, 'voiceMessage')}</span>
          {m.mediaDuration ? <span style={{ opacity: 0.72 }}>• {formatDuration(m.mediaDuration)}</span> : null}
        </div>
      );
    }

    if (m.type === 'file') {
      return (
        <div className="peek-media-pill">
          <FileText size={15} color="var(--accent-bright)" />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 185 }}>
            {m.mediaName || t(lang, 'file')}
          </span>
          {m.mediaSize ? <span style={{ opacity: 0.7, fontSize: 11 }}>{formatFileSize(m.mediaSize)}</span> : null}
        </div>
      );
    }

    if (m.type === 'location') {
      return (
        <div className="peek-media-pill">
          <MapPin size={15} color="#ff5252" />
          <span>{m.content || t(lang, 'location')}</span>
        </div>
      );
    }

    if (m.type === 'poll' && m.poll) {
      return (
        <div className="peek-media-pill">
          <span>📊</span>
          <span style={{ fontWeight: 600 }}>{m.poll.question}</span>
        </div>
      );
    }

    if (m.type === 'call') {
      const isVid = m.metadata?.callType === 'video';
      return (
        <div className="peek-media-pill">
          {isVid ? <Video size={14} color="var(--accent-bright)" /> : <Phone size={14} color="var(--accent-bright)" />}
          <span>{isVid ? t(lang, 'videoCall') : t(lang, 'voiceCall')}</span>
        </div>
      );
    }

    return <div className="peek-msg-text">{renderPeekFormattedText(m.content)}</div>;
  };

  let lastDay = '';

  return (
    <>
      <div
        className="chat-peek-backdrop"
        onClick={() => setPeekChatId(null)}
        onContextMenu={(e) => {
          e.preventDefault();
          setPeekChatId(null);
        }}
      >
        <div className="chat-peek-container" onClick={(e) => e.stopPropagation()}>
          {/* Telegram iOS Floating Chat Preview Card */}
          <div
            className="chat-peek-window"
            data-wallpaper={customWallpaperUrl ? 'custom' : wallpaper}
            style={customWallpaperStyle}
          >
            {/* Floating Frosted Header Pill — Tap to open chat normally */}
            <div className="chat-peek-top-overlay">
              <button
                type="button"
                className="chat-peek-header-pill"
                onClick={() => selectChat(chat.id)}
                title={lang === 'fa' ? 'باز کردن گفتگو' : 'Open chat'}
              >
                <div className="chat-peek-header-name">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {displayName}
                  </span>
                  {chat.peer?.statusEmoji && !chat.isDeletedAccount && !chat.blockedByPeer && (
                    <span style={{ fontSize: 13 }}>{chat.peer.statusEmoji}</span>
                  )}
                  {chat.peer?.isAdmin && !chat.isDeletedAccount && <AdminStar size={14} />}
                </div>
                <div className="chat-peek-header-sub">{renderSubtitle()}</div>
              </button>

              {latestPinned && (
                <div className="chat-peek-pinned-pill">
                  <div className="chat-peek-pinned-bar" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="chat-peek-pinned-label">{t(lang, 'pinnedMessage')}</div>
                    <div className="chat-peek-pinned-text">
                      {latestPinned.content || (latestPinned.type === 'image' ? t(lang, 'photo') : t(lang, 'file'))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Scrollable Ghost Message Feed */}
            <div
              ref={scrollRef}
              className="chat-peek-messages"
              onScroll={handleScroll}
            >
              <div className="chat-peek-messages-inner">
                <div className="chat-peek-spacer" />

                {loadingMore && (
                  <div className="date-divider" style={{ opacity: 0.75, fontSize: 11.5 }}>
                    ...
                  </div>
                )}

                {loading && messages.length === 0 ? (
                  <div className="date-divider" style={{ opacity: 0.85 }}>
                    {lang === 'fa' ? 'در حال بارگذاری...' : 'Loading...'}
                  </div>
                ) : messages.length === 0 ? (
                  <div className="date-divider" style={{ opacity: 0.85 }}>
                    {lang === 'fa' ? 'هنوز پیامی ارسال نشده است' : 'No messages yet'}
                  </div>
                ) : (
                  messages.map((m) => {
                    const dayKey = new Date(m.createdAt).toDateString();
                    const showDate = dayKey !== lastDay;
                    lastDay = dayKey;

                    if (m.type === 'system') {
                      return (
                        <React.Fragment key={m.id}>
                          {showDate && <div className="date-divider">{formatDateDivider(m.createdAt, lang)}</div>}
                          <div className="system-msg" style={{ fontSize: 11.5 }}>
                            {m.content}
                          </div>
                        </React.Fragment>
                      );
                    }

                    const isOut = m.senderId === user?.id;
                    const isSticker = m.type === 'sticker' || m.type === 'video_note';

                    return (
                      <React.Fragment key={m.id}>
                        {showDate && <div className="date-divider">{formatDateDivider(m.createdAt, lang)}</div>}
                        <div className={`msg-row ${isOut ? 'out' : 'in'}`}>
                          <div className={`peek-bubble ${isOut ? 'out' : 'in'} ${isSticker ? 'transparent' : ''}`}>
                            {chat.type === 'group' && !isOut && m.sender && (
                              <div className="peek-sender-name" style={{ color: m.sender.avatarColor || 'var(--accent-bright)' }}>
                                {m.sender.displayName}
                              </div>
                            )}

                            {m.replyTo && (
                              <div className="peek-reply-quote">
                                <div className="peek-reply-author">{m.replyTo.senderName}</div>
                                <div className="peek-reply-text">{m.replyTo.content || m.replyTo.type}</div>
                              </div>
                            )}

                            {renderPeekMessageBody(m)}

                            <div className="peek-meta">
                              {m.isEdited ? <span style={{ opacity: 0.7 }}>{t(lang, 'edited')}</span> : null}
                              <span>{formatTime(m.createdAt)}</span>
                              {isOut && (
                                m.isRead ? (
                                  <CheckCheck size={13} color="var(--tick-read, #4fc3f7)" />
                                ) : (
                                  <Check size={13} style={{ opacity: 0.75 }} />
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
              </div>
            </div>

            {/* Subtle Ghost-Mode Pill at Bottom Corner */}
            <div className="chat-peek-ghost-tag">
              <EyeOff size={11} />
              <span>{lang === 'fa' ? 'حالت مخفی (بدون سین)' : 'Ghost preview'}</span>
            </div>
          </div>

          {/* Telegram iOS Floating Action Sheet directly underneath */}
          <div className="chat-peek-menu">
            <button className="chat-peek-action" onClick={() => toggleSetting({ pinned: !chat.pinned })}>
              <Pin size={18} />
              <span>{chat.pinned ? t(lang, 'unpinChat') : t(lang, 'pinChat')}</span>
            </button>
            <button className="chat-peek-action" onClick={toggleUnread}>
              {isUnread ? <MailOpen size={18} /> : <Mail size={18} />}
              <span>{isUnread ? t(lang, 'markRead') : t(lang, 'markUnread')}</span>
            </button>
            <button className="chat-peek-action" onClick={() => toggleSetting({ muted: !chat.muted })}>
              {chat.muted ? <Volume2 size={18} /> : <VolumeX size={18} />}
              <span>{chat.muted ? t(lang, 'unmuteChat') : t(lang, 'muteChat')}</span>
            </button>
            <button className="chat-peek-action" onClick={() => toggleSetting({ archived: !chat.archived })}>
              <Archive size={18} />
              <span>{chat.archived ? t(lang, 'unarchiveChat') : t(lang, 'archiveChat')}</span>
            </button>

            <div className="chat-peek-divider" />

            <button
              className="chat-peek-action danger"
              onClick={() => {
                setDeleteForEveryone(false);
                setDeleteDialogOpen(true);
              }}
            >
              <Trash2 size={18} />
              <span>{chat.type === 'saved' ? t(lang, 'clearHistory') : t(lang, 'deleteChat')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Delete Chat Confirmation Dialog */}
      {deleteDialogOpen && (
        <div className="modal-backdrop" style={{ zIndex: 340 }} onClick={() => setDeleteDialogOpen(false)}>
          <div className="modal-card" style={{ maxWidth: 390 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Avatar name={displayName} url={chat.avatarUrl} color={chat.avatarColor} size={32} type={chat.type} />
                <span>{chat.type === 'saved' ? t(lang, 'clearHistory') : t(lang, 'deleteChat')}</span>
              </span>
              <button className="icon-btn" onClick={() => setDeleteDialogOpen(false)}>
                <X size={19} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                {t(lang, 'deleteChatConfirm')}
              </p>

              {canDeleteForEveryone && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    background: 'var(--bg-surface)',
                    borderRadius: 10,
                    cursor: 'pointer',
                    fontSize: 13.5,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={deleteForEveryone}
                    onChange={(e) => setDeleteForEveryone(e.target.checked)}
                  />
                  <span>
                    {chat.type === 'private'
                      ? lang === 'fa'
                        ? `برای ${displayName} هم حذف شود`
                        : `${t(lang, 'alsoDeleteFor')} ${displayName}`
                      : t(lang, 'alsoDeleteForAll')}
                  </span>
                </label>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button className="btn-secondary" onClick={() => setDeleteDialogOpen(false)}>
                  {t(lang, 'cancel')}
                </button>
                <button
                  className="btn-primary"
                  style={{ background: 'var(--danger)' }}
                  disabled={deleting}
                  onClick={confirmDeleteChat}
                >
                  <Trash2 size={15} />
                  {deleting ? '...' : chat.type === 'saved' ? t(lang, 'clearHistory') : t(lang, 'deleteChat')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
