import React, { useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCheck,
  Mail,
  MailOpen,
  Megaphone,
  Pin,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Chat } from '../types';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';
import { formatChatDate } from '../lib/format';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';

interface ChatListItemProps {
  chat: Chat;
  active: boolean;
  onSelect: () => void;
}

export const ChatListItem: React.FC<ChatListItemProps> = ({ chat, active, onSelect }) => {
  const { user, lang, activitiesByChat, draftsByChat, upsertChat, removeChat, showToast } = useStore();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number; mobile?: boolean } | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteForEveryone, setDeleteForEveryone] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);

  const activities = (activitiesByChat[chat.id] || []).filter((a) => a.expiresAt > Date.now());
  const displayName =
    chat.type === 'saved'
      ? t(lang, 'savedMessages')
      : chat.isDeletedAccount
        ? t(lang, 'deletedAccount')
        : chat.title;
  const isUnread = chat.unreadCount > 0 || chat.unreadMark;

  const renderPreview = () => {
    const draftText = (draftsByChat[chat.id] || '').trim();
    if (!active && draftText) {
      return (
        <>
          <span style={{ color: '#ff5252', fontWeight: 600 }}>{t(lang, 'draft')}: </span>
          <span>{draftText}</span>
        </>
      );
    }

    if (activities.length > 0) {
      const a = activities[0];
      const text =
        a.activity === 'recording_voice'
          ? t(lang, 'recordingVoice')
          : a.activity === 'recording_video'
            ? t(lang, 'recordingVideo')
            : t(lang, 'typing');
      return <span className="chat-typing-text">{chat.type === 'group' ? `${a.displayName}: ${text}` : text}</span>;
    }

    const m = chat.lastMessage;
    if (!m) return <span style={{ opacity: 0.7 }}>{chat.description || 'Peloro'}</span>;

    const senderPrefix =
      chat.type === 'group' && m.sender && m.type !== 'system'
        ? `${m.senderId === user?.id ? (lang === 'fa' ? 'شما' : 'You') : m.sender.displayName}: `
        : '';

    let body = (m.content || '').replace(/\*\*(.*?)\*\*/g, '$1').replace(/~~(.*?)~~/g, '$1').replace(/\|\|(.*?)\|\|/g, '•••');
    if (m.type === 'voice') body = `🎙️ ${t(lang, 'voiceMessage')}`;
    else if (m.type === 'video_note') body = `⭕ ${t(lang, 'videoMessage')}`;
    else if (m.metadata?.viewOnce) body = `🔥 ${m.type === 'video' ? t(lang, 'viewOnceVideo') : t(lang, 'viewOncePhoto')}`;
    else if (m.type === 'image') body = `🖼️ ${m.content || t(lang, 'photo')}`;
    else if (m.type === 'video') body = `🎬 ${m.content || t(lang, 'video')}`;
    else if (m.type === 'file') body = `📎 ${m.mediaName || t(lang, 'file')}`;
    else if (m.type === 'sticker') body = `${m.metadata?.emoji || '✨'} ${t(lang, 'sticker')}`;
    else if (m.type === 'poll') body = `📊 ${m.poll?.question || t(lang, 'poll')}`;
    else if (m.type === 'location') body = `📍 ${t(lang, 'location')}`;
    else if (m.type === 'call') {
      const isVid = m.metadata?.callType === 'video';
      body = `${isVid ? '📹' : '📞'} ${isVid ? t(lang, 'videoCall') : t(lang, 'voiceCall')}`;
    }

    return (
      <>
        {senderPrefix && <span style={{ color: active ? '#fff' : 'var(--accent-bright)' }}>{senderPrefix}</span>}
        {body}
      </>
    );
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    longPressTriggeredRef.current = false;
    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      window.getSelection()?.removeAllRanges();
      navigator.vibrate?.(15);
      setMenuPos({ x: touch.clientX, y: touch.clientY, mobile: true });
    }, 420);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = touchStartPosRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
      cancelLongPress();
    }
  };

  const handleTouchEnd = () => {
    cancelLongPress();
  };

  const handleClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    onSelect();
  };

  const toggleSetting = async (patch: Record<string, any>) => {
    setMenuPos(null);
    try {
      const { chat: updated } = await api.patch<{ chat: Chat }>(`/api/chats/${chat.id}/settings`, patch);
      upsertChat(updated);
    } catch {
      // ignore
    }
  };

  const toggleUnread = async () => {
    setMenuPos(null);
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

  return (
    <>
      <div
        className={`chat-item ${active ? 'active' : ''} ${menuPos ? 'context-open' : ''}`}
        onClick={handleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuPos({ x: e.clientX, y: e.clientY, mobile: window.innerWidth <= 860 });
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <Avatar
          name={displayName}
          url={chat.avatarUrl}
          color={chat.avatarColor}
          size={50}
          isOnline={Boolean(chat.peer?.isOnline && !chat.blockedByPeer)}
          type={chat.type}
          deleted={Boolean(chat.isDeletedAccount)}
        />

        <div className="chat-info">
          <div className="chat-row-top">
            <div className="chat-title">
              {chat.type === 'group' && <Users size={14} style={{ opacity: 0.75, flexShrink: 0 }} />}
              {chat.type === 'channel' && <Megaphone size={14} style={{ opacity: 0.75, flexShrink: 0 }} />}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</span>
              {chat.peer?.statusEmoji && !chat.isDeletedAccount && !chat.blockedByPeer && (
                <span style={{ fontSize: 13.5, flexShrink: 0 }}>{chat.peer.statusEmoji}</span>
              )}
              {chat.peer?.isAdmin && !chat.isDeletedAccount && <AdminStar size={14} />}
              {chat.muted && <VolumeX size={13} className="chat-muted-icon" style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
            </div>

            <div className="chat-time">
              {chat.lastMessage && chat.lastMessage.senderId === user?.id && chat.lastMessage.type !== 'system' && (
                chat.lastMessage.isRead ? (
                  <CheckCheck size={14} color={active ? '#fff' : 'var(--accent-bright)'} />
                ) : (
                  <Check size={14} />
                )
              )}
              <span>{formatChatDate(chat.updatedAt, lang)}</span>
            </div>
          </div>

          <div className="chat-row-bottom">
            <div className="chat-sub">{renderPreview()}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {chat.pinned && (
                <Pin size={13} style={{ color: active ? '#fff' : 'var(--text-muted)', transform: 'rotate(35deg)' }} />
              )}
              {isUnread && (
                <span className={`unread-pill ${chat.muted ? 'muted' : ''} ${chat.unreadCount === 0 ? 'dot' : ''}`}>
                  {chat.unreadCount > 0 ? chat.unreadCount : ''}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Chat Long-Press (Telegram iOS Spotlight Sheet) / Desktop Right-Click Context Menu */}
      {menuPos && (
        menuPos.mobile ? (
          <div
            className="chat-context-sheet-backdrop"
            onClick={() => setMenuPos(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenuPos(null);
            }}
          >
            {/* Highlighted Selected Profile Preview Card */}
            <div className="chat-context-preview" onClick={(e) => e.stopPropagation()}>
              <Avatar
                name={displayName}
                url={chat.avatarUrl}
                color={chat.avatarColor}
                size={48}
                isOnline={Boolean(chat.peer?.isOnline && !chat.blockedByPeer)}
                type={chat.type}
                deleted={Boolean(chat.isDeletedAccount)}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</span>
                  {chat.peer?.isAdmin && !chat.isDeletedAccount && <AdminStar size={15} />}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
                  {chat.username ? `@${chat.username}` : renderPreview()}
                </div>
              </div>
            </div>

            {/* Action Menu Card */}
            <div className="chat-context-actions" onClick={(e) => e.stopPropagation()}>
              <button className="popover-item" onClick={() => toggleSetting({ pinned: !chat.pinned })}>
                <Pin size={17} />
                {chat.pinned ? t(lang, 'unpinChat') : t(lang, 'pinChat')}
              </button>
              <button className="popover-item" onClick={toggleUnread}>
                {isUnread ? <MailOpen size={17} /> : <Mail size={17} />}
                {isUnread ? t(lang, 'markRead') : t(lang, 'markUnread')}
              </button>
              <button className="popover-item" onClick={() => toggleSetting({ muted: !chat.muted })}>
                {chat.muted ? <Volume2 size={17} /> : <VolumeX size={17} />}
                {chat.muted ? t(lang, 'unmuteChat') : t(lang, 'muteChat')}
              </button>
              <button className="popover-item" onClick={() => toggleSetting({ archived: !chat.archived })}>
                <Archive size={17} />
                {chat.archived ? t(lang, 'unarchiveChat') : t(lang, 'archiveChat')}
              </button>

              <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 6px' }} />

              <button
                className="popover-item danger"
                onClick={() => {
                  setMenuPos(null);
                  setDeleteForEveryone(false);
                  setDeleteDialogOpen(true);
                }}
              >
                <Trash2 size={17} />
                {chat.type === 'saved' ? t(lang, 'clearHistory') : t(lang, 'deleteChat')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              style={{ position: 'fixed', inset: 0, zIndex: 199 }}
              onClick={() => setMenuPos(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenuPos(null);
              }}
            />
            <div
              className="popover-menu"
              style={{
                top: Math.max(16, Math.min(menuPos.y, window.innerHeight - 310)),
                left: Math.max(12, Math.min(menuPos.x - 95, window.innerWidth - 225)),
                minWidth: 220,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '6px 10px 8px',
                  borderBottom: '1px solid var(--border-subtle)',
                  marginBottom: 4,
                }}
              >
                <Avatar
                  name={displayName}
                  url={chat.avatarUrl}
                  color={chat.avatarColor}
                  size={28}
                  type={chat.type}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {displayName}
                  </div>
                </div>
              </div>

              <button className="popover-item" onClick={() => toggleSetting({ pinned: !chat.pinned })}>
                <Pin size={16} />
                {chat.pinned ? t(lang, 'unpinChat') : t(lang, 'pinChat')}
              </button>
              <button className="popover-item" onClick={toggleUnread}>
                {isUnread ? <MailOpen size={16} /> : <Mail size={16} />}
                {isUnread ? t(lang, 'markRead') : t(lang, 'markUnread')}
              </button>
              <button className="popover-item" onClick={() => toggleSetting({ muted: !chat.muted })}>
                {chat.muted ? <Volume2 size={16} /> : <VolumeX size={16} />}
                {chat.muted ? t(lang, 'unmuteChat') : t(lang, 'muteChat')}
              </button>
              <button className="popover-item" onClick={() => toggleSetting({ archived: !chat.archived })}>
                <Archive size={16} />
                {chat.archived ? t(lang, 'unarchiveChat') : t(lang, 'archiveChat')}
              </button>

              <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 6px' }} />

              <button
                className="popover-item danger"
                onClick={() => {
                  setMenuPos(null);
                  setDeleteForEveryone(false);
                  setDeleteDialogOpen(true);
                }}
              >
                <Trash2 size={16} />
                {chat.type === 'saved' ? t(lang, 'clearHistory') : t(lang, 'deleteChat')}
              </button>
            </div>
          </>
        )
      )}

      {/* Telegram-style Delete Chat Confirmation Dialog */}
      {deleteDialogOpen && (
        <div className="modal-backdrop" onClick={() => setDeleteDialogOpen(false)}>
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
