import React, { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  BellOff,
  Camera,
  Clock,
  Copy,
  Edit3,
  FileText,
  Globe,
  Lock,
  LogOut,
  QrCode,
  RefreshCw,
  Search,
  Shield,
  ShieldOff,
  Trash2,
  UserMinus,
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
    setQrModalData,
    setProfileGallery,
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

  // Group/Channel management state
  const [editingInfo, setEditingInfo] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPublic, setEditPublic] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [savingInfo, setSavingInfo] = useState(false);
  const [revokingLink, setRevokingLink] = useState(false);

  const refreshMembers = async (chatId: string) => {
    try {
      const res = await api.get<{ chat: Chat; members: User[] }>(`/api/chats/${chatId}`);
      setMembers(res.members || []);
      if (res.chat) upsertChat(res.chat);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!chat || rightDrawer !== 'info') return;
    setEditingInfo(false);
    refreshMembers(chat.id);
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

  const isGroupOrChannel = chat.type === 'group' || chat.type === 'channel';
  const canManage = isGroupOrChannel && (chat.myRole === 'owner' || chat.myRole === 'admin');
  const isOwner = isGroupOrChannel && chat.myRole === 'owner';

  const openEditInfo = () => {
    setEditTitle(chat.title);
    setEditDesc(chat.description || '');
    setEditPublic(Boolean(chat.isPublic || chat.username));
    setEditUsername(chat.username || '');
    setEditingInfo(true);
  };

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInfo(true);
    try {
      const { chat: updated } = await api.patch(`/api/chats/${chat.id}`, {
        title: editTitle.trim(),
        description: editDesc.trim(),
        isPublic: editPublic,
        username: editPublic ? editUsername.trim() : '',
      });
      upsertChat(updated);
      setEditingInfo(false);
      showToast(t(lang, 'save'));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setSavingInfo(false);
    }
  };

  const handleGroupAvatarChange = async (file: File) => {
    try {
      const up = await api.upload(file, file.name);
      const { chat: updated } = await api.patch(`/api/chats/${chat.id}`, { avatarUrl: up.url });
      upsertChat(updated);
      showToast(t(lang, 'save'));
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleRevokeInvite = async () => {
    setRevokingLink(true);
    try {
      const { chat: updated } = await api.post(`/api/chats/${chat.id}/revoke-invite`);
      upsertChat(updated);
      showToast(t(lang, 'inviteRevoked'));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setRevokingLink(false);
    }
  };

  const handleToggleMemberRole = async (m: User) => {
    const nextRole = m.role === 'admin' ? 'member' : 'admin';
    try {
      await api.patch(`/api/chats/${chat.id}/members/${m.id}/role`, { role: nextRole });
      await refreshMembers(chat.id);
      showToast(nextRole === 'admin' ? t(lang, 'promoteAdmin') : t(lang, 'demoteAdmin'));
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleKickMember = async (m: User) => {
    try {
      await api.delete(`/api/chats/${chat.id}/members/${m.id}`);
      await refreshMembers(chat.id);
      showToast(t(lang, 'removeMember'));
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const toggleMute = async () => {
    const { chat: updated } = await api.patch(`/api/chats/${chat.id}/settings`, { muted: !chat.muted });
    upsertChat(updated);
  };

  const setAutoDelete = async (secs: number) => {
    const { chat: updated } = await api.patch(`/api/chats/${chat.id}`, { autoDeleteSeconds: secs });
    upsertChat(updated);
    showToast(t(lang, 'save'));
  };

  const setSlowMode = async (secs: number) => {
    try {
      const { chat: updated } = await api.patch(`/api/chats/${chat.id}`, { slowModeSeconds: secs });
      upsertChat(updated);
      showToast(t(lang, 'save'));
    } catch (err: any) {
      showToast(err.message);
    }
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
    await refreshMembers(chat.id);
    setShowAddMember(false);
  };

  const copyText = (val: string) => {
    navigator.clipboard?.writeText(val);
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

  const visibilityBadge = isGroupOrChannel
    ? chat.type === 'channel'
      ? chat.isPublic
        ? t(lang, 'publicChannel')
        : t(lang, 'privateChannel')
      : chat.isPublic
        ? t(lang, 'publicGroup')
        : t(lang, 'privateGroup')
    : '';

  return (
    <aside className="right-drawer">
      <div className="modal-header">
        <span>{t(lang, 'info')}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {((chat.type === 'private' && chat.username && !chat.isDeletedAccount) ||
            (isGroupOrChannel && (chat.username || chat.inviteCode))) && (
            <button
              className="icon-btn accent"
              onClick={() => {
                const isPriv = chat.type === 'private';
                const code = chat.username || chat.inviteCode;
                setQrModalData({
                  title: chat.title,
                  subtitle: chat.username ? `@${chat.username}` : chat.inviteCode,
                  url: isPriv
                    ? `${window.location.origin}/?u=${encodeURIComponent(chat.username)}`
                    : `${window.location.origin}/?join=${encodeURIComponent(code)}`,
                  avatarName: chat.title,
                  avatarUrl: chat.avatarUrl,
                  avatarColor: chat.avatarColor,
                  type: chat.type === 'group' ? 'group' : chat.type === 'channel' ? 'channel' : 'private',
                });
              }}
              title={t(lang, 'qrCode')}
            >
              <QrCode size={18} />
            </button>
          )}
          {canManage && !editingInfo && (
            <button className="icon-btn accent" onClick={openEditInfo} title={t(lang, 'editInfo')}>
              <Edit3 size={18} />
            </button>
          )}
          <button className="icon-btn" onClick={() => setRightDrawer('none')}>
            <X size={20} />
          </button>
        </div>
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
          {canManage ? (
            <label style={{ position: 'relative', cursor: 'pointer' }}>
              <Avatar
                name={chat.title}
                url={chat.avatarUrl}
                color={chat.avatarColor}
                size={84}
                type={chat.type}
              />
              <span
                style={{
                  position: 'absolute',
                  bottom: 0,
                  insetInlineEnd: 0,
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: 'var(--accent-bright)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
                }}
              >
                <Camera size={15} />
              </span>
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleGroupAvatarChange(f);
                  e.target.value = '';
                }}
              />
            </label>
          ) : (
            <div
              style={{
                cursor:
                  (chat.type === 'private' && chat.peer && !chat.isDeletedAccount && !chat.blockedByPeer) ||
                  Boolean(chat.avatarUrl)
                    ? 'pointer'
                    : 'default',
              }}
              onClick={() => {
                if (chat.type === 'private' && chat.peer && !chat.isDeletedAccount && !chat.blockedByPeer) {
                  setProfileGallery({
                    userId: chat.peer.id,
                    displayName: chat.peer.displayName,
                    avatarColor: chat.peer.avatarColor,
                    fallbackUrl: chat.peer.avatarUrl,
                  });
                } else if (chat.avatarUrl) {
                  setLightboxUrl(chat.avatarUrl);
                }
              }}
              title={t(lang, 'profilePhotos')}
            >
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
                isOnline={Boolean(chat.peer?.isOnline && !chat.blockedByPeer && !chat.peer?.lastSeenHidden)}
                type={chat.type}
                deleted={Boolean(chat.isDeletedAccount)}
              />
            </div>
          )}

          <div style={{ fontWeight: 700, fontSize: 18, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>
              {chat.type === 'saved'
                ? t(lang, 'savedMessages')
                : chat.isDeletedAccount
                  ? t(lang, 'deletedAccount')
                  : chat.title}
            </span>
            {chat.peer?.statusEmoji && !chat.isDeletedAccount && !chat.blockedByPeer && (
              <span>{chat.peer.statusEmoji}</span>
            )}
            {chat.peer?.isAdmin && !chat.isDeletedAccount && <AdminStar size={17} />}
          </div>

          {visibilityBadge && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12,
                fontWeight: 600,
                padding: '3px 10px',
                borderRadius: 12,
                background: chat.isPublic ? 'rgba(51,144,236,0.16)' : 'rgba(127,145,164,0.18)',
                color: chat.isPublic ? 'var(--accent-bright)' : 'var(--text-secondary)',
              }}
            >
              {chat.isPublic ? <Globe size={12} /> : <Lock size={12} />}
              {visibilityBadge}
            </span>
          )}

          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {chat.isDeletedAccount || chat.blockedByPeer
              ? t(lang, 'lastSeenLongTimeAgo')
              : chat.type === 'private' && chat.peer
                ? formatLastSeen(
                    chat.peer.lastSeen,
                    Boolean(chat.peer.isOnline && !chat.peer.lastSeenHidden),
                    lang,
                    Boolean(chat.peer.lastSeenHidden)
                  )
                : chat.type === 'channel'
                  ? `${chat.memberCount} ${t(lang, 'subscribers')}`
                  : chat.type === 'group'
                    ? `${chat.memberCount} ${t(lang, 'members')}`
                    : 'Cloud Storage'}
          </div>
        </div>

        {/* Inline Edit Group/Channel Form (Owner/Admin) */}
        {editingInfo && canManage && (
          <form
            onSubmit={handleSaveInfo}
            style={{
              background: 'var(--bg-surface)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(lang, 'editInfo')}</div>
            <div>
              <label className="field-label">{t(lang, 'title')}</label>
              <input className="field-input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
            </div>
            <div>
              <label className="field-label">{t(lang, 'description')}</label>
              <textarea className="field-input" rows={2} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
            </div>
            <div>
              <label className="field-label">{t(lang, 'visibility')}</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <button
                  type="button"
                  className={!editPublic ? 'btn-primary' : 'btn-secondary'}
                  style={{ padding: '7px 8px', fontSize: 12.5 }}
                  onClick={() => setEditPublic(false)}
                >
                  <Lock size={14} />
                  {t(lang, 'privateType')}
                </button>
                <button
                  type="button"
                  className={editPublic ? 'btn-primary' : 'btn-secondary'}
                  style={{ padding: '7px 8px', fontSize: 12.5 }}
                  onClick={() => setEditPublic(true)}
                >
                  <Globe size={14} />
                  {t(lang, 'publicType')}
                </button>
              </div>
            </div>
            {editPublic && (
              <div>
                <label className="field-label">{t(lang, 'publicLink')}</label>
                <input
                  className="field-input"
                  dir="ltr"
                  placeholder="group_id"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  required
                />
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={savingInfo}>
                {savingInfo ? '...' : t(lang, 'save')}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setEditingInfo(false)}>
                {t(lang, 'cancel')}
              </button>
            </div>
          </form>
        )}

        {/* Details & Invite Link */}
        {!editingInfo && (chat.username || chat.description || (isGroupOrChannel && chat.inviteCode)) && (
          <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {chat.username && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {isGroupOrChannel ? t(lang, 'publicLink') : 'Username'}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--accent-bright)' }} dir="ltr">@{chat.username}</div>
                </div>
                <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => copyText(`@${chat.username}`)}>
                  <Copy size={15} />
                </button>
              </div>
            )}
            {chat.description && (
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t(lang, 'bio')}</div>
                <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{chat.description}</div>
              </div>
            )}
            {isGroupOrChannel && chat.inviteCode && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button
                  className="btn-secondary"
                  onClick={() => copyText(chat.inviteCode)}
                  style={{ justifyContent: 'space-between', fontSize: 12.5 }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t(lang, 'inviteLink')}: <code dir="ltr">{chat.inviteCode}</code>
                  </span>
                  <Copy size={15} />
                </button>
                {canManage && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={revokingLink}
                    onClick={handleRevokeInvite}
                    style={{ fontSize: 12, padding: '6px 10px', color: 'var(--accent-bright)' }}
                  >
                    <RefreshCw size={14} />
                    {revokingLink ? '...' : t(lang, 'revokeInvite')}
                  </button>
                )}
              </div>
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

          {chat.type === 'group' && (
            <div className="popover-item" style={{ justifyContent: 'space-between', cursor: 'default' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Clock size={17} color="var(--accent-bright)" />
                {t(lang, 'slowMode')}
              </span>
              {canManage ? (
                <select
                  value={chat.slowModeSeconds || 0}
                  onChange={(e) => setSlowMode(Number(e.target.value))}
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
                  <option value={30}>30s</option>
                  <option value={60}>1m</option>
                  <option value={300}>5m</option>
                  <option value={900}>15m</option>
                </select>
              ) : (
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {chat.slowModeSeconds ? `${chat.slowModeSeconds}s` : t(lang, 'off')}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Members List (Groups/Channels) */}
        {isGroupOrChannel && (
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
              {members.slice(0, 50).map((m) => {
                const isSelf = m.id === user?.id;
                const canChangeRole =
                  canManage && !isSelf && m.role !== 'owner' && (isOwner || m.role === 'member');
                const canKick =
                  canManage && !isSelf && m.role !== 'owner' && (isOwner || m.role !== 'admin');
                const roleLabel =
                  m.role === 'owner'
                    ? t(lang, 'ownerRole')
                    : m.role === 'admin'
                      ? t(lang, 'adminRole')
                      : '';
                return (
                  <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 4px' }}>
                    <div
                      style={{ cursor: 'pointer', flexShrink: 0 }}
                      onClick={() =>
                        setProfileGallery({
                          userId: m.id,
                          displayName: m.displayName,
                          avatarColor: m.avatarColor,
                          fallbackUrl: m.avatarUrl,
                        })
                      }
                    >
                      <Avatar name={m.displayName} url={m.avatarUrl} color={m.avatarColor} size={36} isOnline={m.isOnline} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {m.displayName}
                        </span>
                        {m.statusEmoji && <span style={{ fontSize: 13 }}>{m.statusEmoji}</span>}
                        {m.isAdmin && <AdminStar size={14} />}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>@{m.username}</div>
                    </div>
                    {roleLabel && (
                      <span style={{ fontSize: 11, color: 'var(--accent-bright)', fontWeight: 600 }}>{roleLabel}</span>
                    )}
                    {canChangeRole && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 30, height: 30, color: m.role === 'admin' ? '#ff9500' : 'var(--accent-bright)' }}
                        onClick={() => handleToggleMemberRole(m)}
                        title={m.role === 'admin' ? t(lang, 'demoteAdmin') : t(lang, 'promoteAdmin')}
                      >
                        {m.role === 'admin' ? <ShieldOff size={15} /> : <Shield size={15} />}
                      </button>
                    )}
                    {canKick && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 30, height: 30, color: '#ff6b6b' }}
                        onClick={() => handleKickMember(m)}
                        title={t(lang, 'removeMember')}
                      >
                        <UserMinus size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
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
          {isGroupOrChannel && (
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
