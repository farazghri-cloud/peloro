import React, { useRef } from 'react';
import { Check, CheckCheck, Megaphone, Pin, Users, VolumeX } from 'lucide-react';
import { Chat } from '../types';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';
import { formatChatDate } from '../lib/format';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';

interface ChatListItemProps {
  chat: Chat;
  active: boolean;
  onSelect: () => void;
}

export const ChatListItem: React.FC<ChatListItemProps> = ({ chat, active, onSelect }) => {
  const { user, lang, activitiesByChat, draftsByChat, peekChatId, setPeekChatId } = useStore();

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
  const isPeeking = peekChatId === chat.id;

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
      setPeekChatId(chat.id);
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

  return (
    <div
      className={`chat-item ${active ? 'active' : ''} ${isPeeking ? 'context-open' : ''}`}
      onClick={handleClick}
      onContextMenu={(e) => {
        e.preventDefault();
        setPeekChatId(chat.id);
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
        isOnline={Boolean(chat.peer?.isOnline && !chat.blockedByPeer && !chat.peer?.lastSeenHidden)}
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
  );
};
