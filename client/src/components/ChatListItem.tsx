import React, { useState } from 'react';
import {
  Archive,
  Check,
  CheckCheck,
  Megaphone,
  Mic,
  Pin,
  Users,
  Video,
  VolumeX,
} from 'lucide-react';
import { Chat } from '../types';
import { Avatar } from './Avatar';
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
  const { user, lang, activitiesByChat, upsertChat } = useStore();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  const activities = (activitiesByChat[chat.id] || []).filter((a) => a.expiresAt > Date.now());
  const displayName = chat.type === 'saved' ? t(lang, 'savedMessages') : chat.title;

  const renderPreview = () => {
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

  const toggleSetting = async (patch: Record<string, any>) => {
    setMenuPos(null);
    try {
      const { chat: updated } = await api.patch<{ chat: Chat }>(`/api/chats/${chat.id}/settings`, patch);
      upsertChat(updated);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <div
        className={`chat-item ${active ? 'active' : ''}`}
        onClick={onSelect}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuPos({ x: e.clientX, y: e.clientY });
        }}
      >
        <Avatar
          name={displayName}
          url={chat.avatarUrl}
          color={chat.avatarColor}
          size={50}
          isOnline={Boolean(chat.peer?.isOnline)}
          type={chat.type}
        />

        <div className="chat-info">
          <div className="chat-row-top">
            <div className="chat-title">
              {chat.type === 'group' && <Users size={14} style={{ opacity: 0.75, flexShrink: 0 }} />}
              {chat.type === 'channel' && <Megaphone size={14} style={{ opacity: 0.75, flexShrink: 0 }} />}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</span>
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {chat.pinned && !chat.unreadCount && (
                <Pin size={13} style={{ color: active ? '#fff' : 'var(--text-muted)', transform: 'rotate(35deg)' }} />
              )}
              {(chat.unreadCount > 0 || chat.unreadMark) && (
                <span className={`unread-pill ${chat.muted ? 'muted' : ''}`}>
                  {chat.unreadCount > 0 ? chat.unreadCount : ''}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {menuPos && (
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
              top: Math.min(menuPos.y, window.innerHeight - 190),
              left: Math.min(menuPos.x, window.innerWidth - 210),
            }}
          >
            <button className="popover-item" onClick={() => toggleSetting({ pinned: !chat.pinned })}>
              <Pin size={16} />
              {chat.pinned ? t(lang, 'unpinChat') : t(lang, 'pinChat')}
            </button>
            <button className="popover-item" onClick={() => toggleSetting({ muted: !chat.muted })}>
              <VolumeX size={16} />
              {chat.muted ? t(lang, 'unmuteChat') : t(lang, 'muteChat')}
            </button>
            <button className="popover-item" onClick={() => toggleSetting({ archived: !chat.archived })}>
              <Archive size={16} />
              {chat.archived ? t(lang, 'unarchiveChat') : t(lang, 'archiveChat')}
            </button>
          </div>
        </>
      )}
    </>
  );
};
