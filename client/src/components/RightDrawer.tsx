import React, { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  BellOff,
  Clock,
  Copy,
  FileText,
  LogOut,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { Chat, Message, User } from '../types';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';
import { formatChatDate, formatFileSize, formatLastSeen } from '../lib/format';

export const RightDrawer: React.FC = () => {
  const {
    user,
    chats,
    activeChatId,
    rightDrawer,
    setRightDrawer,
    upsertChat,
    removeChat,
    setLightboxUrl,
    lang,
    showToast,
  } = useStore();

  const chat = chats.find((c) => c.id === activeChatId) || null;

  const [members, setMembers] = useState<User[]>([]);
  const [mediaTab, setMediaTab] = useState<'photos' | 'videos' | 'voice' | 'files' | 'links'>('photos');
  const [mediaItems, setMediaItems] = useState<Message[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Message[]>([]);
  const [addMemberQuery, setAddMemberQuery] = useState('');
  const [addCandidates, setAddCandidates] = useState<User[]>([]);
  const [showAddMember, setShowAddMember] = useState(false);

  useEffect(() => {
    if (!chat || rightDrawer !== 'info') return;
    api
      .get<{ chat: Chat; members: User[] }>(`/api/chats/${chat.id}`)
      .then((res) => setMembers(res.members || []))
      .catch(() => {});
  }, [chat?.id, rightDrawer]);

  useEffect(() => {
    if (!chat || rightDrawer !== 'info') return;
    api
      .get<{ items: Message[] }>(`/api/chats/${chat.id}/media?category=${mediaTab}`)
      .then((res) => setMediaItems(res.items || []))
      .catch(() => {});
  }, [chat?.id, rightDrawer, mediaTab]);

  useEffect(() => {
    if (!chat || rightDrawer !== 'search' || !searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get<{ messages: Message[] }>(`/api/chats/${chat.id}/search?q=${encodeURIComponent(searchQuery)}`)
        .then((res) => setSearchResults(res.messages || []))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [chat?.id, rightDrawer, searchQuery]);

  useEffect(() => {
    if (!showAddMember) return;
    const timer = setTimeout(() => {
      api
        .get<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(addMemberQuery)}`)
        .then((res) => {
          const existingIds = new Set(members.map((m) => m.id));
          setAddCandidates((res.users || []).filter((u) => !existingIds.has(u.id)));
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [showAddMember, addMemberQuery, members]);

  if (rightDrawer === 'none' || !chat) return null;

  const toggleMute = async () => {
    const { chat: updated } = await api.patch(`/api/chats/${chat.id}/settings`, { muted: !chat.muted });
    upsertChat(updated);
  };

  const setAutoDelete = async (secs: number) => {
    const { chat: updated } = await api.patch(`/api/chats/${chat.id}`, { autoDeleteSeconds: secs });
    upsertChat(updated);
    showToast(t(lang, 'save'));
  };

  const handleClearHistory = async () => {
    await api.delete(`/api/chats/${chat.id}/history`);
    showToast(t(lang, 'clearHistory'));
    window.location.reload();
  };

  const handleLeave = async () => {
    if (!user) return;
    await api.delete(`/api/chats/${chat.id}/members/${user.id}`);
    removeChat(chat.id);
    setRightDrawer('none');
  };

  const handleToggleBlock = async () => {
    if (!chat.peer) return;
    if (chat.blockedByMe) {
      await api.delete(`/api/users/me/blocked/${chat.peer.id}`);
      showToast(t(lang, 'unblockUser'));
    } else {
      await api.post(`/api/users/me/blocked/${chat.peer.id}`);
      showToast(t(lang, 'blockUser'));
    }
  };

  const handleAddMember = async (uid: string) => {
    await api.post(`/api/chats/${chat.id}/members`, { userIds: [uid] });
    const res = await api.get<{ chat: Chat; members: User[] }>(`/api/chats/${chat.id}`);
    setMembers(res.members || []);
    upsertChat(res.chat);
    setShowAddMember(false);
  };

  const copyInvite = () => {
    const text = chat.username ? `@${chat.username}` : chat.inviteCode;
    navigator.clipboard?.writeText(text);
    showToast(t(lang, 'copied'));
  };

  const jumpTo = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  if (rightDrawer === 'search') {
    return (
      <aside className="right-drawer">
        <div className="modal-header">
          <span>{t(lang, 'searchInChat')}</span>
          <button className="icon-btn" onClick={() => setRightDrawer('none')}>
            <X size={20} />
          </button>
        </div>
        <div style={{ padding: 12 }}>
          <div className="search-box">
            <Search size={17} color="var(--text-secondary)" />
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
            />
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px' }}>
          {searchResults.map((m) => (
            <div key={m.id} className="chat-item" onClick={() => jumpTo(m.id)}>
              <div className="chat-info">
                <div className="chat-row-top">
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{m.sender?.displayName || 'Peloro'}</span>
                  <span className="chat-time">{formatChatDate(m.createdAt, lang)}</span>
                </div>
                <div className="chat-sub">{m.content || m.mediaName}</div>
              </div>
            </div>
          ))}
        </div>
      </aside>
    );
  }

  return (
    <aside className="right-drawer">
      <div className="modal-header">
        <span>{t(lang, 'info')}</span>
        <button className="icon-btn" onClick={() => setRightDrawer('none')}>
          <X size={20} />
        </button>
      </div>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px 16px calc(24px + env(safe-area-inset-bottom))',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {/* Header Profile */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <Avatar
            name={
              chat.type === 'saved'
                ? t(lang, 'savedMessages')
                : chat.isDeletedAccount
                  ? t(lang, 'deletedAccount')
                  : chat.title
            }
            url={chat.avatarUrl}
            color={chat.avatarColor}
            size={84}
            isOnline={Boolean(chat.peer?.isOnline && !chat.blockedByPeer)}
            type={chat.type}
            deleted={Boolean(chat.isDeletedAccount)}
          />
          <div style={{ fontWeight: 700, fontSize: 18, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>
              {chat.type === 'saved'
                ? t(lang, 'savedMessages')
                : chat.isDeletedAccount
                  ? t(lang, 'deletedAccount')
                  : chat.title}
            </span>
            {chat.peer?.isAdmin && !chat.isDeletedAccount && <AdminStar size={17} />}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {chat.isDeletedAccount || chat.blockedByPeer
              ? t(lang, 'lastSeenLongTimeAgo')
              : chat.type === 'private' && chat.peer
                ? formatLastSeen(chat.peer.lastSeen, chat.peer.isOnline, lang)
                : chat.type === 'channel'
                  ? `${chat.memberCount} ${t(lang, 'subscribers')}`
                  : chat.type === 'group'
                    ? `${chat.memberCount} ${t(lang, 'members')}`
                    : 'Cloud Storage'}
          </div>
        </div>

        {/* Details */}
        {(chat.username || chat.description || chat.inviteCode) && (
          <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {chat.username && (
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Username</div>
                <div style={{ fontSize: 14, color: 'var(--accent-bright)' }} dir="ltr">@{chat.username}</div>
              </div>
            )}
            {chat.description && (
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t(lang, 'bio')}</div>
                <div style={{ fontSize: 13.5 }}>{chat.description}</div>
              </div>
            )}
            {(chat.type === 'group' || chat.type === 'channel') && (chat.inviteCode || chat.username) && (
              <button className="btn-secondary" onClick={copyInvite} style={{ justifyContent: 'space-between' }}>
                <span>{t(lang, 'inviteLink')}: {chat.username ? `@${chat.username}` : chat.inviteCode}</span>
                <Copy size={15} />
              </button>
            )}
          </div>
        )}

        {/* Controls */}
        <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 6 }}>
          <button className="popover-item" onClick={toggleMute}>
            {chat.muted ? <BellOff size={17} /> : <Bell size={17} />}
            <span>{chat.muted ? t(lang, 'unmuteChat') : t(lang, 'muteChat')}</span>
          </button>

          <div className="popover-item" style={{ justifyContent: 'space-between', cursor: 'default' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Clock size={17} />
              {t(lang, 'autoDelete')}
            </span>
            <select
              value={chat.autoDeleteSeconds || 0}
              onChange={(e) => setAutoDelete(Number(e.target.value))}
              style={{
                background: 'var(--bg-modal)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 8,
                padding: '3px 6px',
                fontSize: 12.5,
              }}
            >
              <option value={0}>{t(lang, 'off')}</option>
              <option value={10}>10s</option>
              <option value={60}>1m</option>
              <option value={3600}>1h</option>
              <option value={86400}>24h</option>
            </select>
          </div>
        </div>

        {/* Members List (Groups/Channels) */}
        {(chat.type === 'group' || chat.type === 'channel') && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                {members.length} {chat.type === 'channel' ? t(lang, 'subscribers') : t(lang, 'members')}
              </span>
              <button className="icon-btn accent" onClick={() => setShowAddMember((v) => !v)} title={t(lang, 'addMembers')}>
                <UserPlus size={18} />
              </button>
            </div>

            {showAddMember && (
              <div style={{ marginBottom: 10 }}>
                <input
                  className="field-input"
                  placeholder={lang === 'fa' ? 'آیدی دقیق (@username) یا شماره تماس...' : 'Exact @username or phone...'}
                  value={addMemberQuery}
                  onChange={(e) => setAddMemberQuery(e.target.value)}
                />
                <div style={{ maxHeight: 150, overflowY: 'auto', marginTop: 6 }}>
                  {addCandidates.map((u) => (
                    <div key={u.id} className="chat-item" onClick={() => handleAddMember(u.id)}>
                      <Avatar name={u.displayName} url={u.avatarUrl} color={u.avatarColor} size={34} />
                      <div style={{ fontSize: 13.5 }}>{u.displayName} (@{u.username})</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {members.slice(0, 25).map((m) => (
                <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 4px' }}>
                  <Avatar name={m.displayName} url={m.avatarUrl} color={m.avatarColor} size={36} isOnline={m.isOnline} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span>{m.displayName}</span>
                      {m.isAdmin && <AdminStar size={14} />}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>@{m.username}</div>
                  </div>
                  {m.role !== 'member' && (
                    <span style={{ fontSize: 11, color: 'var(--accent-bright)', fontWeight: 600 }}>{m.role}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Shared Media Tabs */}
        <div>
          <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 8 }}>{t(lang, 'sharedMedia')}</div>
          <div className="folder-tabs" style={{ marginBottom: 10 }}>
            {(['photos', 'videos', 'voice', 'files', 'links'] as const).map((tab) => (
              <button
                key={tab}
                className={`folder-tab ${mediaTab === tab ? 'active' : ''}`}
                onClick={() => setMediaTab(tab)}
                style={{ padding: '6px 9px', fontSize: 12 }}
              >
                {t(lang, tab === 'voice' ? 'voices' : tab)}
              </button>
            ))}
          </div>

          {mediaTab === 'photos' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {mediaItems.map((m) => (
                <img
                  key={m.id}
                  src={m.mediaUrl}
                  alt=""
                  onClick={() => setLightboxUrl(m.mediaUrl)}
                  style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 6, cursor: 'pointer' }}
                />
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {mediaItems.map((m) => (
                <div
                  key={m.id}
                  style={{
                    background: 'var(--bg-surface)',
                    padding: '8px 10px',
                    borderRadius: 10,
                    fontSize: 12.5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <FileText size={16} color="var(--accent-bright)" />
                  <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {m.mediaName || m.content || m.type}
                  </div>
                  {m.mediaSize > 0 && <span style={{ color: 'var(--text-muted)' }}>{formatFileSize(m.mediaSize)}</span>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Danger Actions */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
          <button className="popover-item danger" onClick={handleClearHistory}>
            <Trash2 size={17} />
            {t(lang, 'clearHistory')}
          </button>
          {chat.type === 'private' && chat.peer && !chat.isDeletedAccount && (
            <button className={`popover-item ${chat.blockedByMe ? '' : 'danger'}`} onClick={handleToggleBlock}>
              <Ban size={17} />
              {chat.blockedByMe ? t(lang, 'unblockUser') : t(lang, 'blockUser')}
            </button>
          )}
          {(chat.type === 'group' || chat.type === 'channel') && (
            <button className="popover-item danger" onClick={handleLeave}>
              <LogOut size={17} />
              {t(lang, 'leaveChat')}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
