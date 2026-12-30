import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  Download,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Lock,
  Mic,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  QrCode,
  Search,
  Smartphone,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {
  getNotificationPermission,
  isWebPushSubscribed,
  requestMediaPermission,
  requestNotificationPermission,
  showPeloroNotification,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from '../lib/notifications';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { AccentPreset, CallRecord, ThemeMode, User, UserPhoto, WallpaperStyle } from '../types';
import { Avatar } from './Avatar';
import { saveMediaSafely } from './MediaCard';
import { formatChatDate, formatDuration } from '../lib/format';
import { getSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';
import { startPreAcquireCallMedia } from '../lib/callMedia';

export const Modals: React.FC = () => {
  const {
    user,
    chats,
    activeChatId,
    activeModal,
    setActiveModal,
    forwardMessage,
    forwardMessageIds,
    setForwardMessage,
    setForwardMessageIds,
    clearSelectedMessages,
    lightboxUrl,
    setLightboxUrl,
    viewOnceMedia,
    setViewOnceMedia,
    upsertChat,
    selectChat,
    updateUser,
    theme,
    setTheme,
    accentPreset,
    setAccentPreset,
    wallpaper,
    setWallpaper,
    customWallpaperUrl,
    setCustomWallpaperUrl,
    fontSize,
    setFontSize,
    setQrModalData,
    profileGallery,
    setProfileGallery,
    lang,
    setLang,
    soundEnabled,
    setSoundEnabled,
    notificationsEnabled,
    setNotificationsEnabled,
    notificationPreview,
    setNotificationPreview,
    autoDownloadPhotos,
    setAutoDownloadPhotos,
    autoDownloadVideos,
    setAutoDownloadVideos,
    setShowPermissionsModal,
    setActiveCall,
    logout,
    showToast,
  } = useStore();

  // Settings state
  const [settingsTab, setSettingsTab] = useState<'profile' | 'notifications' | 'appearance' | 'privacy'>('profile');
  const [notifPerm, setNotifPerm] = useState(getNotificationPermission());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deletePass, setDeletePass] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [profName, setProfName] = useState(user?.displayName || '');
  const [profUser, setProfUser] = useState(user?.username || '');
  const [profBio, setProfBio] = useState(user?.bio || '');
  const [profPhone, setProfPhone] = useState(user?.phone || '');
  const [profStatusEmoji, setProfStatusEmoji] = useState(user?.statusEmoji || '');
  const [profAvatarColor, setProfAvatarColor] = useState(user?.avatarColor || '#65aadd');
  const [myPhotos, setMyPhotos] = useState<UserPhoto[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [blockedList, setBlockedList] = useState<User[]>([]);
  const [lastSeenPrivacy, setLastSeenPrivacy] = useState<'everyone' | 'contacts' | 'nobody'>(
    user?.lastSeenPrivacy || 'everyone'
  );
  const [lastSeenExceptions, setLastSeenExceptions] = useState<User[]>([]);
  const [showExceptionPicker, setShowExceptionPicker] = useState(false);
  const [exceptionSearch, setExceptionSearch] = useState('');
  const [exceptionFound, setExceptionFound] = useState<User[]>([]);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  // Create group/channel state
  const [title, setTitle] = useState('');
  const [username, setUsername] = useState('');
  const [description, setDescription] = useState('');
  const [chatIsPublic, setChatIsPublic] = useState(false);
  const [chatAvatarUrl, setChatAvatarUrl] = useState('');
  const [uploadingChatAvatar, setUploadingChatAvatar] = useState(false);
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<User[]>([]);

  // Join by code state
  const [joinInput, setJoinInput] = useState('');

  // Poll state
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollAnonymous, setPollAnonymous] = useState(false);
  const [pollMultiple, setPollMultiple] = useState(false);
  const [pollQuiz, setPollQuiz] = useState(false);
  const [pollCorrectIdx, setPollCorrectIdx] = useState(0);

  // Calls & Contacts state
  const [callHistory, setCallHistory] = useState<CallRecord[]>([]);
  const [contacts, setContacts] = useState<User[]>([]);

  // Forward selected targets
  const [forwardTargets, setForwardTargets] = useState<string[]>([]);

  useEffect(() => {
    if (activeModal === 'settings' && user) {
      setProfName(user.displayName);
      setProfUser(user.username);
      setProfBio(user.bio);
      setProfPhone(user.phone);
      setProfStatusEmoji(user.statusEmoji || '');
      setProfAvatarColor(user.avatarColor || '#65aadd');
      setShowDeleteAccount(false);
      setDeletePass('');
      api.get('/api/auth/sessions').then((r) => setSessions(r.sessions || [])).catch(() => {});
      api.get('/api/users/me/blocked').then((r) => setBlockedList(r.blocked || [])).catch(() => {});
      api
        .get<{ lastSeenPrivacy: 'everyone' | 'contacts' | 'nobody'; exceptions: User[] }>('/api/users/me/privacy')
        .then((r) => {
          setLastSeenPrivacy(r.lastSeenPrivacy || 'everyone');
          setLastSeenExceptions(r.exceptions || []);
        })
        .catch(() => {});
      setShowExceptionPicker(false);
      setExceptionSearch('');
      setExceptionFound([]);
      api.get<{ photos: UserPhoto[] }>(`/api/users/${user.id}/photos`).then((r) => setMyPhotos(r.photos || [])).catch(() => {});
    }
    if (activeModal === 'calls') {
      api.get('/api/calls').then((r) => setCallHistory(r.calls || [])).catch(() => {});
    }
    if (activeModal === 'contacts') {
      api.get('/api/users/me/contacts').then((r) => setContacts(r.contacts || [])).catch(() => {});
    }
    if (activeModal === 'new_group' || activeModal === 'new_chat') {
      api.get('/api/users/search?q=').then((r) => setFoundUsers(r.users || [])).catch(() => {});
      setTitle('');
      setUsername('');
      setDescription('');
      setChatIsPublic(false);
      setChatAvatarUrl('');
      setSelectedIds([]);
      setUserSearch('');
    }
    if (activeModal === 'new_channel') {
      setTitle('');
      setUsername('');
      setDescription('');
      setChatIsPublic(false);
      setChatAvatarUrl('');
    }
    if (activeModal === 'poll') {
      setPollQuestion('');
      setPollOptions(['', '']);
      setPollAnonymous(false);
      setPollMultiple(false);
      setPollQuiz(false);
      setPollCorrectIdx(0);
    }
  }, [activeModal]);

  useEffect(() => {
    if (activeModal === 'settings' && !profileGallery && user) {
      api.get<{ photos: UserPhoto[] }>(`/api/users/${user.id}/photos`).then((r) => setMyPhotos(r.photos || [])).catch(() => {});
    }
  }, [profileGallery]);

  useEffect(() => {
    if (activeModal !== 'new_group' && activeModal !== 'new_chat' && activeModal !== 'contacts') return;
    const timer = setTimeout(() => {
      api
        .get(`/api/users/search?q=${encodeURIComponent(userSearch)}`)
        .then((r) => setFoundUsers(r.users || []))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [userSearch, activeModal]);

  useEffect(() => {
    if (!showExceptionPicker || !exceptionSearch.trim()) {
      setExceptionFound([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get(`/api/users/search?q=${encodeURIComponent(exceptionSearch.trim())}`)
        .then((r) => setExceptionFound(r.users || []))
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [showExceptionPicker, exceptionSearch]);

  const updateLastSeenPrivacySetting = async (nextPrivacy: 'everyone' | 'contacts' | 'nobody') => {
    setSavingPrivacy(true);
    setLastSeenPrivacy(nextPrivacy);
    try {
      const res = await api.patch<{
        user: User;
        lastSeenPrivacy: 'everyone' | 'contacts' | 'nobody';
        exceptions: User[];
      }>('/api/users/me/privacy', { lastSeenPrivacy: nextPrivacy });
      if (res.user) updateUser(res.user);
      setLastSeenPrivacy(res.lastSeenPrivacy || nextPrivacy);
      setLastSeenExceptions(res.exceptions || []);
      showToast(
        nextPrivacy === 'nobody'
          ? lang === 'fa'
            ? 'وضعیت روی «آخرین بازدید اخیراً» قرار گرفت ✓'
            : 'Status set to Last seen recently ✓'
          : lang === 'fa'
            ? 'نمایش وضعیت آنلاین برای همه فعال شد ✓'
            : 'Online status visible to everyone ✓'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const toggleLastSeenException = async (targetUser: User) => {
    const exists = lastSeenExceptions.some((u) => u.id === targetUser.id);
    const nextIds = exists
      ? lastSeenExceptions.filter((u) => u.id !== targetUser.id).map((u) => u.id)
      : [...lastSeenExceptions.map((u) => u.id), targetUser.id];
    setSavingPrivacy(true);
    try {
      const res = await api.patch<{
        user: User;
        lastSeenPrivacy: 'everyone' | 'contacts' | 'nobody';
        exceptions: User[];
      }>('/api/users/me/privacy', { exceptionIds: nextIds });
      if (res.user) updateUser(res.user);
      setLastSeenExceptions(res.exceptions || []);
    } catch (err: any) {
      showToast(err.message || 'Failed');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const close = () => setActiveModal('none');

  const handleAvatarChange = async (file: File) => {
    try {
      const up = await api.upload(file, file.name);
      const res = await api.post<{ photos: UserPhoto[]; user: User }>('/api/users/me/photos', { url: up.url });
      setMyPhotos(res.photos || []);
      if (res.user) updateUser(res.user);
      showToast(t(lang, 'save'));
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { user: updated } = await api.patch('/api/users/me', {
        displayName: profName,
        username: profUser,
        bio: profBio,
        phone: profPhone,
        statusEmoji: profStatusEmoji,
        avatarColor: profAvatarColor,
      });
      updateUser(updated);
      showToast(t(lang, 'save'));
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/auth/change-password', { currentPassword: curPass, newPassword: newPass });
      setCurPass('');
      setNewPass('');
      showToast(t(lang, 'save'));
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePass) return;
    setDeletingAccount(true);
    try {
      await api.post('/api/auth/delete-account', { password: deletePass });
      setDeletePass('');
      setShowDeleteAccount(false);
      close();
      showToast(t(lang, 'accountDeleted'));
      await logout();
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setDeletingAccount(false);
    }
  };

  const startDM = async (uid: string) => {
    try {
      const { chat } = await api.post('/api/chats/private', { userId: uid });
      upsertChat(chat);
      close();
      await selectChat(chat.id);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleChatAvatarUpload = async (file: File) => {
    setUploadingChatAvatar(true);
    try {
      const up = await api.upload(file, file.name);
      setChatAvatarUrl(up.url);
    } catch (e: any) {
      showToast(e.message || 'Upload failed');
    } finally {
      setUploadingChatAvatar(false);
    }
  };

  const handleCustomWallpaperUpload = async (file: File) => {
    setUploadingWallpaper(true);
    try {
      const up = await api.upload(file, file.name);
      setCustomWallpaperUrl(up.url);
      showToast(t(lang, 'save'));
    } catch (e: any) {
      showToast(e.message || 'Upload failed');
    } finally {
      setUploadingWallpaper(false);
    }
  };

  const createGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { chat } = await api.post('/api/chats/group', {
        title,
        isPublic: chatIsPublic,
        username: chatIsPublic ? username : '',
        description,
        avatarUrl: chatAvatarUrl,
        memberIds: selectedIds,
      });
      upsertChat(chat);
      close();
      await selectChat(chat.id);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const createChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { chat } = await api.post('/api/chats/channel', {
        title,
        isPublic: chatIsPublic,
        username: chatIsPublic ? username : '',
        description,
        avatarUrl: chatAvatarUrl,
      });
      upsertChat(chat);
      close();
      await selectChat(chat.id);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = joinInput.trim();
    if (!val) return;
    try {
      const payload = val.startsWith('@') ? { username: val.slice(1) } : { inviteCode: val, username: val };
      const { chat } = await api.post('/api/chats/join', payload);
      upsertChat(chat);
      setJoinInput('');
      close();
      await selectChat(chat.id);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const submitPoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChatId) return;
    const validOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || validOpts.length < 2) return;
    try {
      await api.post(`/api/chats/${activeChatId}/messages`, {
        type: 'poll',
        content: pollQuestion.trim(),
        poll: {
          question: pollQuestion.trim(),
          options: validOpts,
          isAnonymous: pollAnonymous,
          allowsMultiple: pollMultiple && !pollQuiz,
          isQuiz: pollQuiz,
          correctIndex: pollQuiz ? pollCorrectIdx : -1,
        },
      });
      close();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleForward = async () => {
    const ids = forwardMessageIds.length > 0 ? forwardMessageIds : forwardMessage ? [forwardMessage.id] : [];
    if (ids.length === 0 || forwardTargets.length === 0) return;
    try {
      if (ids.length === 1) {
        await api.post(`/api/messages/${ids[0]}/forward`, { targetChatIds: forwardTargets });
      } else {
        await api.post('/api/messages/batch-forward', { messageIds: ids, targetChatIds: forwardTargets });
      }
      setForwardMessage(null);
      setForwardMessageIds([]);
      clearSelectedMessages();
      setForwardTargets([]);
      showToast(t(lang, 'forward'));
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const redial = async (rec: CallRecord) => {
    if (!rec.peer) return;
    try {
      await startPreAcquireCallMedia(rec.callType === 'video');
    } catch {
      showToast(t(lang, 'httpsWarning'));
      return;
    }
    close();
    sounds.startRingtone(false);
    getSocket()?.emit('call:initiate', {
      chatId: rec.chatId,
      targetUserId: rec.peer.id,
      callType: rec.callType,
    });
    setActiveCall({
      callId: 'pending',
      chatId: rec.chatId,
      callType: rec.callType,
      direction: 'outgoing',
      status: 'ringing',
      peer: rec.peer,
      startedAt: Date.now(),
      connectedAt: 0,
      minimized: false,
    });
  };

  return (
    <>
      {/* Image Lightbox */}
      {lightboxUrl && (
        <div className="modal-backdrop" onClick={() => setLightboxUrl(null)} style={{ zIndex: 600 }}>
          <div style={{ position: 'fixed', top: 'calc(16px + env(safe-area-inset-top, 0px))', insetInlineEnd: 16, display: 'flex', gap: 8, zIndex: 605 }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                saveMediaSafely(lightboxUrl, 'peloro-photo.jpg');
              }}
              className="icon-btn"
              style={{ color: '#fff', background: 'rgba(0,0,0,0.55)' }}
              title={lang === 'fa' ? 'ذخیره تصویر' : 'Save photo'}
            >
              <Download size={21} />
            </button>
            <button
              className="icon-btn"
              style={{ color: '#fff', background: 'rgba(0,0,0,0.55)' }}
              onClick={() => setLightboxUrl(null)}
            >
              <X size={24} />
            </button>
          </div>
          <img
            src={lightboxUrl}
            alt=""
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '94vw', maxHeight: '88vh', borderRadius: 12, boxShadow: 'var(--shadow)' }}
          />
        </div>
      )}

      {/* Protected View-Once Media Viewer (No Download, disappears on close!) */}
      {viewOnceMedia && (
        <div
          className="modal-backdrop"
          onClick={() => setViewOnceMedia(null)}
          onContextMenu={(e) => e.preventDefault()}
          style={{ zIndex: 650, background: 'rgba(0,0,0,0.94)', flexDirection: 'column', gap: 14 }}
        >
          <div
            style={{
              position: 'fixed',
              top: 'calc(16px + env(safe-area-inset-top, 0px))',
              left: 16,
              right: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              zIndex: 655,
            }}
          >
            <span
              style={{
                background: 'rgba(255, 149, 0, 0.2)',
                border: '1px solid #ff9500',
                color: '#ffb143',
                fontSize: 12.5,
                fontWeight: 600,
                padding: '4px 12px',
                borderRadius: 14,
              }}
            >
              🔥 {t(lang, 'viewOnce')}
            </span>
            <button
              className="icon-btn"
              style={{ color: '#fff', background: 'rgba(255,255,255,0.14)' }}
              onClick={() => setViewOnceMedia(null)}
            >
              <X size={22} />
            </button>
          </div>

          {viewOnceMedia.type === 'video' ? (
            <video
              src={viewOnceMedia.url}
              autoPlay
              controls
              controlsList="nodownload"
              playsInline
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '94vw', maxHeight: '78vh', borderRadius: 12 }}
            />
          ) : (
            <img
              src={viewOnceMedia.url}
              alt=""
              draggable={false}
              style={{ maxWidth: '94vw', maxHeight: '78vh', borderRadius: 12, pointerEvents: 'none' }}
            />
          )}

          {viewOnceMedia.caption && (
            <div style={{ color: '#fff', fontSize: 14.5, textAlign: 'center', maxWidth: '90vw' }}>
              {viewOnceMedia.caption}
            </div>
          )}
        </div>
      )}

      {/* Forward Message Modal (Single or Multi-Select) */}
      {(forwardMessage || forwardMessageIds.length > 0) && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setForwardMessage(null);
            setForwardMessageIds([]);
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>
                {t(lang, 'forwardTo')}{' '}
                {forwardMessageIds.length > 1 ? `(${forwardMessageIds.length})` : ''}
              </span>
              <button
                className="icon-btn"
                onClick={() => {
                  setForwardMessage(null);
                  setForwardMessageIds([]);
                }}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal-body" style={{ maxHeight: 380 }}>
              {chats.map((c) => {
                const picked = forwardTargets.includes(c.id);
                return (
                  <div
                    key={c.id}
                    className="chat-item"
                    onClick={() =>
                      setForwardTargets((prev) =>
                        picked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                      )
                    }
                  >
                    <Avatar name={c.title} url={c.avatarUrl} color={c.avatarColor} size={40} type={c.type} />
                    <div style={{ flex: 1, fontWeight: 600 }}>
                      {c.type === 'saved' ? t(lang, 'savedMessages') : c.title}
                    </div>
                    {picked && <Check size={20} color="var(--accent-bright)" />}
                  </div>
                );
              })}
            </div>
            <div style={{ padding: 14, borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                className="btn-secondary"
                onClick={() => {
                  setForwardMessage(null);
                  setForwardMessageIds([]);
                }}
              >
                {t(lang, 'cancel')}
              </button>
              <button className="btn-primary" disabled={forwardTargets.length === 0} onClick={handleForward}>
                {t(lang, 'forward')} ({forwardTargets.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {activeModal === 'settings' && user && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{t(lang, 'settings')}</span>
              <button className="icon-btn" onClick={close}>
                <X size={20} />
              </button>
            </div>
            <div className="folder-tabs">
              <button className={`folder-tab ${settingsTab === 'profile' ? 'active' : ''}`} onClick={() => setSettingsTab('profile')}>
                {t(lang, 'profile')}
              </button>
              <button
                className={`folder-tab ${settingsTab === 'notifications' ? 'active' : ''}`}
                onClick={() => {
                  setNotifPerm(getNotificationPermission());
                  isWebPushSubscribed().then(setPushSubscribed).catch(() => {});
                  setSettingsTab('notifications');
                }}
              >
                {t(lang, 'notifications')}
              </button>
              <button className={`folder-tab ${settingsTab === 'appearance' ? 'active' : ''}`} onClick={() => setSettingsTab('appearance')}>
                {t(lang, 'appearance')}
              </button>
              <button className={`folder-tab ${settingsTab === 'privacy' ? 'active' : ''}`} onClick={() => setSettingsTab('privacy')}>
                {t(lang, 'privacy')}
              </button>
            </div>

            <div className="modal-body">
              {settingsTab === 'profile' && (
                <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <label style={{ position: 'relative', cursor: 'pointer' }}>
                      <Avatar name={user.displayName} url={user.avatarUrl} color={user.avatarColor} size={68} />
                      <span
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          insetInlineEnd: 0,
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          background: 'var(--accent-bright)',
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Camera size={14} />
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleAvatarChange(f);
                        }}
                      />
                    </label>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 16 }}>{user.displayName}</div>
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>@{user.username}</div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn accent"
                      onClick={() =>
                        setQrModalData({
                          title: user.displayName,
                          subtitle: `@${user.username}`,
                          url: `${window.location.origin}/?u=${encodeURIComponent(user.username)}`,
                          avatarName: user.displayName,
                          avatarUrl: user.avatarUrl,
                          avatarColor: profAvatarColor || user.avatarColor,
                          type: 'private',
                        })
                      }
                      title={t(lang, 'qrCode')}
                    >
                      <QrCode size={21} />
                    </button>
                  </div>

                  {/* Multi-Photo Profile Gallery Manager */}
                  <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {t(lang, 'profilePhotos')} ({myPhotos.length})
                      </span>
                      <label className="btn-secondary" style={{ padding: '4px 9px', fontSize: 11.5, cursor: 'pointer' }}>
                        <Plus size={13} />
                        {t(lang, 'addProfilePhoto')}
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleAvatarChange(f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    {myPhotos.length > 0 && (
                      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
                        {myPhotos.map((p) => (
                          <div
                            key={p.id}
                            onClick={() =>
                              setProfileGallery({
                                userId: user.id,
                                displayName: user.displayName,
                                avatarColor: user.avatarColor,
                                fallbackUrl: user.avatarUrl,
                                initialPhotoId: p.id,
                              })
                            }
                            style={{
                              position: 'relative',
                              width: 56,
                              height: 56,
                              borderRadius: 12,
                              overflow: 'hidden',
                              flexShrink: 0,
                              cursor: 'pointer',
                              border: p.isMain ? '2px solid var(--accent-bright)' : '1px solid var(--border-subtle)',
                            }}
                          >
                            <img src={p.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                            {p.isMain && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: 3,
                                  right: 3,
                                  width: 18,
                                  height: 18,
                                  borderRadius: '50%',
                                  background: 'rgba(0,0,0,0.7)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Star size={11} fill="#facc15" color="#facc15" />
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="field-label">{t(lang, 'displayName')}</label>
                    <input className="field-input" value={profName} onChange={(e) => setProfName(e.target.value)} required />
                  </div>
                  <div>
                    <label className="field-label">{t(lang, 'username')}</label>
                    <input className="field-input" dir="ltr" value={profUser} onChange={(e) => setProfUser(e.target.value)} required />
                  </div>
                  <div>
                    <label className="field-label">{t(lang, 'bio')}</label>
                    <textarea className="field-input" rows={2} value={profBio} onChange={(e) => setProfBio(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">{t(lang, 'phoneOptional')}</label>
                    <input className="field-input" dir="ltr" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">{t(lang, 'statusEmoji')}</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {['', '💎', '🔥', '⚡', '👑', '🎯', '🌙', '💻', '🎧', '✈️', '☕', '❤️', '😎', '🚀', '🎮'].map((em) => (
                        <button
                          key={em || 'none'}
                          type="button"
                          onClick={() => setProfStatusEmoji(em)}
                          style={{
                            padding: em ? '5px 8px' : '5px 10px',
                            borderRadius: 9,
                            fontSize: em ? 17 : 12,
                            background: profStatusEmoji === em ? 'var(--accent-bright)' : 'var(--bg-surface)',
                            color: profStatusEmoji === em ? '#fff' : 'var(--text-primary)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          {em || t(lang, 'noEmoji')}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="field-label">{t(lang, 'profileColor')}</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {['#65aadd', '#e17076', '#faa774', '#a695e7', '#7bc862', '#6ec9cb', '#ee7aae', '#f39c12', '#2ecc71'].map(
                        (col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => setProfAvatarColor(col)}
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: '50%',
                              background: col,
                              border: profAvatarColor === col ? '3px solid #fff' : '2px solid transparent',
                              boxShadow: profAvatarColor === col ? '0 0 0 2px var(--accent-bright)' : 'none',
                            }}
                          />
                        )
                      )}
                    </div>
                  </div>
                  <button type="submit" className="btn-primary">{t(lang, 'save')}</button>
                </form>
              )}

              {settingsTab === 'notifications' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Bell size={19} color="#3390ec" />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>
                          {lang === 'fa' ? 'نوتیفیکیشن پیام و تماس' : 'Push & Desktop Notifications'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {notifPerm === 'granted'
                            ? pushSubscribed
                              ? lang === 'fa' ? 'فعال (حتی وقتی برنامه بسته است) ✓' : 'Active (even when app is closed) ✓'
                              : lang === 'fa' ? 'مجاز ✓ (برای ثبت پس‌زمینه تست بزنید)' : 'Granted ✓ (tap Test to register push)'
                            : notifPerm === 'denied'
                              ? lang === 'fa' ? 'مسدود شده در تنظیمات مرورگر' : 'Blocked in browser settings'
                              : lang === 'fa' ? 'نیازمند اجازه مرورگر' : 'Permission not requested yet'}
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={notificationsEnabled && notifPerm === 'granted'}
                      onChange={async (e) => {
                        if (e.target.checked) {
                          const res = await requestNotificationPermission();
                          setNotifPerm(res);
                          if (res === 'granted') {
                            setNotificationsEnabled(true);
                            const ok = await subscribeToWebPush();
                            setPushSubscribed(ok);
                            showToast(
                              ok
                                ? lang === 'fa' ? 'نوتیفیکیشن پس‌زمینه فعال شد ✓' : 'Background push enabled ✓'
                                : lang === 'fa' ? 'نوتیفیکیشن فعال شد' : 'Notifications enabled'
                            );
                          } else {
                            showToast(
                              lang === 'fa'
                                ? 'اجازه نوتیفیکیشن داده نشد (در آیفون ابتدا Add to Home Screen کنید)'
                                : 'Notification permission not granted'
                            );
                          }
                        } else {
                          setNotificationsEnabled(false);
                          await unsubscribeFromWebPush();
                          setPushSubscribed(false);
                        }
                      }}
                    />
                  </div>

                  <label
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>
                      {lang === 'fa' ? 'نمایش متن پیام در نوتیفیکیشن' : 'Show message preview in notifications'}
                    </span>
                    <input
                      type="checkbox"
                      checked={notificationPreview}
                      onChange={(e) => setNotificationPreview(e.target.checked)}
                    />
                  </label>

                  {/* Per-Category Notification Toggles (Private / Groups / Channels) */}
                  <div
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: '4px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    <label
                      style={{
                        padding: '10px 0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--border-subtle)',
                      }}
                    >
                      <span style={{ fontSize: 14 }}>
                        {lang === 'fa' ? 'نوتیفیکیشن چت‌های شخصی' : 'Private Chats Notifications'}
                      </span>
                      <input
                        type="checkbox"
                        checked={user.notifyPrivate !== false}
                        onChange={async (e) => {
                          const val = e.target.checked;
                          const { user: updated } = await api.patch('/api/users/me', { notifyPrivate: val });
                          updateUser(updated);
                        }}
                      />
                    </label>
                    <label
                      style={{
                        padding: '10px 0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--border-subtle)',
                      }}
                    >
                      <span style={{ fontSize: 14 }}>
                        {lang === 'fa' ? 'نوتیفیکیشن گروه‌ها' : 'Groups Notifications'}
                      </span>
                      <input
                        type="checkbox"
                        checked={user.notifyGroups !== false}
                        onChange={async (e) => {
                          const val = e.target.checked;
                          const { user: updated } = await api.patch('/api/users/me', { notifyGroups: val });
                          updateUser(updated);
                        }}
                      />
                    </label>
                    <label
                      style={{
                        padding: '10px 0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ fontSize: 14 }}>
                        {lang === 'fa' ? 'نوتیفیکیشن کانال‌ها' : 'Channels Notifications'}
                      </span>
                      <input
                        type="checkbox"
                        checked={user.notifyChannels !== false}
                        onChange={async (e) => {
                          const val = e.target.checked;
                          const { user: updated } = await api.patch('/api/users/me', { notifyChannels: val });
                          updateUser(updated);
                        }}
                      />
                    </label>
                  </div>

                  <label
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>{t(lang, 'soundEffects')}</span>
                    <input
                      type="checkbox"
                      checked={soundEnabled}
                      onChange={(e) => setSoundEnabled(e.target.checked)}
                    />
                  </label>

                  <label
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>
                      {lang === 'fa' ? 'دانلود خودکار عکس‌ها' : 'Auto-download photos'}
                    </span>
                    <input
                      type="checkbox"
                      checked={autoDownloadPhotos}
                      onChange={(e) => setAutoDownloadPhotos(e.target.checked)}
                    />
                  </label>

                  <label
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>
                      {lang === 'fa' ? 'دانلود خودکار ویدیوها' : 'Auto-download videos'}
                    </span>
                    <input
                      type="checkbox"
                      checked={autoDownloadVideos}
                      onChange={(e) => setAutoDownloadVideos(e.target.checked)}
                    />
                  </label>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        const res = await requestNotificationPermission();
                        setNotifPerm(res);
                        if (res === 'granted') {
                          setNotificationsEnabled(true);
                          const subOk = await subscribeToWebPush();
                          setPushSubscribed(subOk);
                          if (subOk) {
                            try {
                              const r = await api.post('/api/push/test');
                              if (r.ok) {
                                showToast(lang === 'fa' ? 'پوش آزمایشی از سرور ارسال شد 🔔' : 'Server push sent 🔔');
                                return;
                              }
                            } catch {
                              // fallback below
                            }
                          }
                          showPeloroNotification({
                            title: 'Peloro',
                            body: lang === 'fa' ? 'این یک اعلان آزمایشی از پلورو است 🔔' : 'Test notification from Peloro 🔔',
                          });
                        } else {
                          showToast(lang === 'fa' ? 'ابتدا دسترسی نوتیفیکیشن را مجاز کنید' : 'Allow notifications first');
                        }
                      }}
                    >
                      <Bell size={15} />
                      {lang === 'fa' ? 'تست نوتیفیکیشن' : 'Test Notification'}
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        const ok = await requestMediaPermission('audio');
                        showToast(ok ? (lang === 'fa' ? 'میکروفون مجاز شد ✓' : 'Mic granted ✓') : (lang === 'fa' ? 'دسترسی میکروفون رد شد' : 'Mic denied'));
                      }}
                    >
                      <Mic size={15} />
                      {lang === 'fa' ? 'میکروفون' : 'Mic'}
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        const ok = await requestMediaPermission('video');
                        showToast(ok ? (lang === 'fa' ? 'دوربین مجاز شد ✓' : 'Camera granted ✓') : (lang === 'fa' ? 'دسترسی دوربین رد شد' : 'Camera denied'));
                      }}
                    >
                      <Camera size={15} />
                      {lang === 'fa' ? 'دوربین' : 'Camera'}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      close();
                      setShowPermissionsModal(true);
                    }}
                  >
                    <Smartphone size={16} />
                    {lang === 'fa' ? 'راهنمای نصب روی آیفون و مدیریت دسترسی‌ها' : 'iPhone Add to Home Screen & Permissions'}
                  </button>
                </div>
              )}

              {settingsTab === 'appearance' && (
                <>
                  <div>
                    <label className="field-label">{t(lang, 'language')}</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className={lang === 'fa' ? 'btn-primary' : 'btn-secondary'}
                        style={{ flex: 1 }}
                        onClick={() => setLang('fa')}
                      >
                        فارسی (RTL)
                      </button>
                      <button
                        className={lang === 'en' ? 'btn-primary' : 'btn-secondary'}
                        style={{ flex: 1 }}
                        onClick={() => setLang('en')}
                      >
                        English (LTR)
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="field-label">{t(lang, 'theme')}</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                      {([
                        { id: 'night', label: 'Night Blue', color: '#17212b' },
                        { id: 'day', label: 'Day Classic', color: '#eef3f7' },
                        { id: 'tinted', label: 'Tinted Dark', color: '#1b2633' },
                        { id: 'midnight', label: 'Midnight OLED', color: '#080808' },
                      ] as Array<{ id: ThemeMode; label: string; color: string }>).map((th) => (
                        <button
                          key={th.id}
                          onClick={() => setTheme(th.id)}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: 'var(--bg-surface)',
                            border: theme === th.id ? '2px solid var(--accent-bright)' : '1px solid var(--border-subtle)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                          }}
                        >
                          <span style={{ width: 20, height: 20, borderRadius: '50%', background: th.color, border: '1px solid rgba(128,128,128,0.4)' }} />
                          <span style={{ fontSize: 13.5, fontWeight: 500 }}>{th.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Custom App & Bubble Accent Color */}
                  <div>
                    <label className="field-label">{t(lang, 'accentColor')}</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                      {([
                        { id: 'blue', color: '#3390ec' },
                        { id: 'purple', color: '#8774e1' },
                        { id: 'green', color: '#2ecc71' },
                        { id: 'orange', color: '#f39c12' },
                        { id: 'pink', color: '#ee5a9c' },
                        { id: 'red', color: '#e53935' },
                        { id: 'teal', color: '#00acc1' },
                      ] as Array<{ id: AccentPreset; color: string }>).map((ac) => (
                        <button
                          key={ac.id}
                          type="button"
                          onClick={() => setAccentPreset(ac.id)}
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: '50%',
                            background: ac.color,
                            border: accentPreset === ac.id ? '3px solid #fff' : '2px solid transparent',
                            boxShadow: accentPreset === ac.id ? `0 0 0 2px ${ac.color}` : '0 2px 6px rgba(0,0,0,0.25)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          title={ac.id}
                        >
                          {accentPreset === ac.id && <Check size={16} color="#fff" strokeWidth={3} />}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="field-label">{t(lang, 'wallpaper')}</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                      {(['doodle', 'gradient', 'ocean', 'minimal'] as WallpaperStyle[]).map((wp) => (
                        <button
                          key={wp}
                          className={!customWallpaperUrl && wallpaper === wp ? 'btn-primary' : 'btn-secondary'}
                          onClick={() => {
                            setCustomWallpaperUrl('');
                            setWallpaper(wp);
                          }}
                        >
                          {wp}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Custom Photo Wallpaper Upload */}
                  <div
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}>
                        <ImageIcon size={16} color="var(--accent-bright)" />
                        {t(lang, 'customWallpaper')}
                      </span>
                      <label className="btn-secondary" style={{ padding: '5px 11px', fontSize: 12.5, cursor: 'pointer' }}>
                        {uploadingWallpaper ? '...' : t(lang, 'uploadWallpaper')}
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleCustomWallpaperUpload(f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    {customWallpaperUrl && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <img
                          src={customWallpaperUrl}
                          alt=""
                          style={{ width: 64, height: 42, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border-subtle)' }}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ color: '#ff6b6b', padding: '5px 10px', fontSize: 12 }}
                          onClick={() => setCustomWallpaperUrl('')}
                        >
                          <Trash2 size={14} />
                          {t(lang, 'resetWallpaper')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Chat Font Size Slider with Live Preview */}
                  <div
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600 }}>{t(lang, 'fontSize')}</span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-bright)' }} dir="ltr">
                        {fontSize}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={20}
                      step={0.5}
                      value={fontSize}
                      onChange={(e) => setFontSize(Number(e.target.value))}
                      style={{ width: '100%', accentColor: 'var(--accent-bright)' }}
                    />
                    <div
                      style={{
                        background: 'var(--bg-bubble-out)',
                        padding: '7px 12px',
                        borderRadius: 12,
                        fontSize: `${fontSize}px`,
                        lineHeight: 1.5,
                      }}
                    >
                      {lang === 'fa' ? 'نمونه متن پیام در پلورو ✨' : 'Sample message preview in Peloro ✨'}
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 4px', cursor: 'pointer' }}>
                    <span>{t(lang, 'soundEffects')}</span>
                    <input
                      type="checkbox"
                      checked={soundEnabled}
                      onChange={(e) => setSoundEnabled(e.target.checked)}
                    />
                  </label>
                </>
              )}

              {settingsTab === 'privacy' && (
                <>
                  {/* Telegram-style Last Seen & Online Privacy + Exceptions */}
                  <div
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 14,
                      padding: 13,
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14.5 }}>
                      <EyeOff size={17} color="var(--accent-bright)" />
                      <span>
                        {lang === 'fa' ? 'آخرین بازدید و وضعیت آنلاین' : 'Last Seen & Online'}
                      </span>
                    </div>

                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        cursor: savingPrivacy ? 'wait' : 'pointer',
                        padding: '4px 0',
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13.8, fontWeight: 600 }}>
                          {lang === 'fa'
                            ? 'حالت «آخرین بازدید اخیراً» (مخفی کردن آنلاین)'
                            : 'Last seen recently (Hide Online)'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3, lineHeight: 1.5 }}>
                          {lastSeenPrivacy === 'nobody'
                            ? lang === 'fa'
                              ? 'کاربران دیگر به‌جای «آنلاین»، عبارت «آخرین بازدید اخیراً» را می‌بینند.'
                              : 'Other users see "last seen recently" instead of your live online status.'
                            : lang === 'fa'
                              ? 'همه کاربران می‌توانند آنلاین بودن و زمان آخرین بازدید شما را ببینند.'
                              : 'Everyone can see when you are online or last seen.'}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={lastSeenPrivacy === 'nobody'}
                        disabled={savingPrivacy}
                        onChange={(e) =>
                          updateLastSeenPrivacySetting(e.target.checked ? 'nobody' : 'everyone')
                        }
                        style={{ width: 18, height: 18, accentColor: 'var(--accent-bright)', flexShrink: 0 }}
                      />
                    </label>

                    {/* Exceptions: Always Share With (Exact Telegram Behavior) */}
                    {lastSeenPrivacy === 'nobody' && (
                      <div
                        style={{
                          borderTop: '1px solid var(--border-subtle)',
                          paddingTop: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                            <UserCheck size={15} color="var(--online)" />
                            <span>
                              {lang === 'fa'
                                ? `همیشه نمایش آنلاین به (${lastSeenExceptions.length})`
                                : `Always Share With (${lastSeenExceptions.length})`}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '5px 10px', fontSize: 12 }}
                            onClick={() => setShowExceptionPicker((v) => !v)}
                          >
                            <UserPlus size={14} />
                            {showExceptionPicker
                              ? lang === 'fa'
                                ? 'بستن'
                                : 'Done'
                              : lang === 'fa'
                                ? 'انتخاب کاربر'
                                : 'Add Users'}
                          </button>
                        </div>

                        <div style={{ fontSize: 11.8, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                          {lang === 'fa'
                            ? 'کاربرانی که اینجا انتخاب می‌کنید، حتی با روشن بودن حالت مخفی، آنلاین بودن شما را مستقیم می‌بینند.'
                            : 'Users selected here will always see your real online status even while hidden.'}
                        </div>

                        {/* Currently allowed exception chips/rows */}
                        {lastSeenExceptions.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {lastSeenExceptions.map((eu) => (
                              <div
                                key={eu.id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 10,
                                  padding: '6px 9px',
                                  borderRadius: 10,
                                  background: 'var(--bg-hover)',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                                  <Avatar name={eu.displayName} url={eu.avatarUrl} color={eu.avatarColor} size={30} />
                                  <div style={{ minWidth: 0 }}>
                                    <div
                                      style={{
                                        fontSize: 13,
                                        fontWeight: 600,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                      }}
                                    >
                                      {eu.displayName}
                                    </div>
                                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>@{eu.username}</div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  style={{ width: 28, height: 28, color: 'var(--danger)' }}
                                  disabled={savingPrivacy}
                                  onClick={() => toggleLastSeenException(eu)}
                                  title={lang === 'fa' ? 'حذف از استثناها' : 'Remove'}
                                >
                                  <X size={15} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Inline User Picker (Private chats + @username search) */}
                        {showExceptionPicker && (() => {
                          const qLower = exceptionSearch.trim().toLowerCase().replace(/^@/, '');
                          const chatPeers: User[] = chats
                            .filter((c) => c.type === 'private' && c.peer && !c.isDeletedAccount)
                            .map((c) => c.peer as User)
                            .filter((p) =>
                              !qLower
                                ? true
                                : p.displayName.toLowerCase().includes(qLower) ||
                                  p.username.toLowerCase().includes(qLower)
                            );
                          const mergedMap = new Map<string, User>();
                          for (const p of [...chatPeers, ...exceptionFound]) {
                            if (p.id !== user.id && !mergedMap.has(p.id)) mergedMap.set(p.id, p);
                          }
                          const candidates = Array.from(mergedMap.values());

                          return (
                            <div
                              style={{
                                marginTop: 4,
                                padding: 9,
                                borderRadius: 12,
                                background: 'var(--bg-sidebar)',
                                border: '1px solid var(--border-subtle)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 8,
                              }}
                            >
                              <div className="search-box" style={{ height: 34 }}>
                                <Search size={14} color="var(--text-secondary)" />
                                <input
                                  value={exceptionSearch}
                                  onChange={(e) => setExceptionSearch(e.target.value)}
                                  placeholder={
                                    lang === 'fa'
                                      ? 'جستجو در چت‌ها یا آیدی دقیق @username...'
                                      : 'Filter chats or enter exact @username...'
                                  }
                                />
                              </div>

                              <div style={{ maxHeight: 190, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {candidates.length === 0 ? (
                                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'center', padding: 10 }}>
                                    {lang === 'fa' ? 'کاربری یافت نشد' : 'No users found'}
                                  </div>
                                ) : (
                                  candidates.map((cand) => {
                                    const picked = lastSeenExceptions.some((u) => u.id === cand.id);
                                    return (
                                      <button
                                        key={cand.id}
                                        type="button"
                                        disabled={savingPrivacy}
                                        onClick={() => toggleLastSeenException(cand)}
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 10,
                                          padding: '6px 8px',
                                          borderRadius: 10,
                                          background: picked ? 'var(--accent-soft)' : 'transparent',
                                          textAlign: 'start',
                                          width: '100%',
                                        }}
                                      >
                                        <Avatar name={cand.displayName} url={cand.avatarUrl} color={cand.avatarColor} size={32} />
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                          <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {cand.displayName}
                                          </div>
                                          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>@{cand.username}</div>
                                        </div>
                                        {picked ? (
                                          <Check size={18} color="var(--accent-bright)" strokeWidth={2.6} />
                                        ) : (
                                          <Plus size={16} color="var(--text-secondary)" />
                                        )}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>

                  <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{t(lang, 'changePassword')}</div>
                    <input
                      className="field-input"
                      type="password"
                      placeholder={t(lang, 'currentPassword')}
                      value={curPass}
                      onChange={(e) => setCurPass(e.target.value)}
                      required
                    />
                    <input
                      className="field-input"
                      type="password"
                      placeholder={t(lang, 'newPassword')}
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      minLength={6}
                      required
                    />
                    <button type="submit" className="btn-primary">{t(lang, 'save')}</button>
                  </form>

                  <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>{t(lang, 'activeSessions')}</div>
                    {sessions.map((s) => (
                      <div
                        key={s.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          background: 'var(--bg-surface)',
                          borderRadius: 10,
                          marginBottom: 6,
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                            {s.deviceInfo}{' '}
                            {s.current && <span style={{ color: 'var(--online)', fontSize: 11.5 }}>({t(lang, 'currentSession')})</span>}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{s.ipAddress || 'Web'}</div>
                        </div>
                        {!s.current && (
                          <button
                            className="btn-secondary"
                            style={{ color: 'var(--danger)', padding: '5px 10px', fontSize: 12 }}
                            onClick={async () => {
                              await api.delete(`/api/auth/sessions/${s.id}`);
                              setSessions((prev) => prev.filter((x) => x.id !== s.id));
                            }}
                          >
                            {t(lang, 'terminate')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Blocked Users List */}
                  {blockedList.length > 0 && (
                    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>
                        {t(lang, 'blockedUsers')} ({blockedList.length})
                      </div>
                      {blockedList.map((bu) => (
                        <div
                          key={bu.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 10px',
                            background: 'var(--bg-surface)',
                            borderRadius: 10,
                            marginBottom: 6,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <Avatar name={bu.displayName} url={bu.avatarUrl} color={bu.avatarColor} size={34} />
                            <div>
                              <div style={{ fontSize: 13.5, fontWeight: 600 }}>{bu.displayName}</div>
                              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>@{bu.username}</div>
                            </div>
                          </div>
                          <button
                            className="btn-secondary"
                            style={{ padding: '5px 10px', fontSize: 12 }}
                            onClick={async () => {
                              await api.delete(`/api/users/me/blocked/${bu.id}`);
                              setBlockedList((prev) => prev.filter((x) => x.id !== bu.id));
                              showToast(t(lang, 'unblockUser'));
                            }}
                          >
                            {t(lang, 'unblockUser')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Delete Account Section */}
                  <div
                    style={{
                      borderTop: '1px solid var(--border-subtle)',
                      paddingTop: 14,
                      marginTop: 4,
                    }}
                  >
                    {!showDeleteAccount ? (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{
                          width: '100%',
                          color: '#ff6b6b',
                          border: '1px solid rgba(229, 57, 53, 0.35)',
                          background: 'rgba(229, 57, 53, 0.08)',
                        }}
                        onClick={() => setShowDeleteAccount(true)}
                      >
                        <Trash2 size={16} />
                        {t(lang, 'deleteAccount')}
                      </button>
                    ) : (
                      <form
                        onSubmit={handleDeleteAccount}
                        style={{
                          background: 'rgba(229, 57, 53, 0.1)',
                          border: '1px solid rgba(229, 57, 53, 0.35)',
                          borderRadius: 12,
                          padding: 12,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: 14, color: '#ff6b6b', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Trash2 size={16} />
                          {t(lang, 'deleteAccount')}
                        </div>
                        <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                          {t(lang, 'deleteAccountWarn')}
                        </p>
                        <input
                          className="field-input"
                          type="password"
                          dir="ltr"
                          placeholder={t(lang, 'currentPassword')}
                          value={deletePass}
                          onChange={(e) => setDeletePass(e.target.value)}
                          required
                          autoFocus
                        />
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="submit"
                            className="btn-primary"
                            style={{ flex: 1, background: 'var(--danger)' }}
                            disabled={deletingAccount || !deletePass}
                          >
                            {deletingAccount ? '...' : t(lang, 'confirmDeleteAccount')}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => {
                              setShowDeleteAccount(false);
                              setDeletePass('');
                            }}
                          >
                            {t(lang, 'cancel')}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* New Chat / Contacts Modal */}
      {(activeModal === 'new_chat' || activeModal === 'contacts') && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{activeModal === 'contacts' ? t(lang, 'contacts') : t(lang, 'newMessage')}</span>
              <button className="icon-btn" onClick={close}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="search-box">
                <Search size={17} color="var(--text-secondary)" />
                <input
                  autoFocus
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder={
                    lang === 'fa'
                      ? 'آیدی دقیق (@username) یا شماره تماس کامل...'
                      : 'Exact @username or full phone number...'
                  }
                />
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {lang === 'fa'
                  ? 'برای حفظ حریم خصوصی، کاربران فقط با آیدی دقیق یا شماره تماس کامل پیدا می‌شوند.'
                  : 'For privacy, users are only found by exact @username or full phone number.'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {(userSearch.trim() ? foundUsers : contacts).map((u) => (
                  <div key={u.id} className="chat-item" onClick={() => startDM(u.id)}>
                    <Avatar name={u.displayName} url={u.avatarUrl} color={u.avatarColor} size={42} isOnline={u.isOnline} />
                    <div className="chat-info">
                      <div className="chat-title">{u.displayName}</div>
                      <div className="chat-sub">@{u.username}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Group Modal */}
      {activeModal === 'new_group' && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{t(lang, 'newGroup')}</span>
              <button className="icon-btn" onClick={close}>
                <X size={20} />
              </button>
            </div>
            <form className="modal-body" onSubmit={createGroup}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <label style={{ position: 'relative', cursor: 'pointer', flexShrink: 0 }}>
                  <Avatar name={title || 'G'} url={chatAvatarUrl} color="#3390ec" size={56} type="group" />
                  <span
                    style={{
                      position: 'absolute',
                      bottom: -2,
                      insetInlineEnd: -2,
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      background: 'var(--accent-bright)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Camera size={13} />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={uploadingChatAvatar}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleChatAvatarUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                <div style={{ flex: 1 }}>
                  <label className="field-label">{t(lang, 'title')}</label>
                  <input className="field-input" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
                </div>
              </div>

              {/* Public vs Private Group Selector */}
              <div>
                <label className="field-label">{t(lang, 'visibility')}</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    className={!chatIsPublic ? 'btn-primary' : 'btn-secondary'}
                    onClick={() => setChatIsPublic(false)}
                  >
                    <Lock size={15} />
                    {t(lang, 'privateGroup')}
                  </button>
                  <button
                    type="button"
                    className={chatIsPublic ? 'btn-primary' : 'btn-secondary'}
                    onClick={() => setChatIsPublic(true)}
                  >
                    <Globe size={15} />
                    {t(lang, 'publicGroup')}
                  </button>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                  {chatIsPublic ? t(lang, 'publicHint') : t(lang, 'privateHint')}
                </div>
              </div>

              {chatIsPublic && (
                <div>
                  <label className="field-label">{t(lang, 'publicLink')}</label>
                  <input
                    className="field-input"
                    dir="ltr"
                    placeholder="my_group"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
              )}

              <div>
                <label className="field-label">{t(lang, 'description')}</label>
                <input className="field-input" value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div>
                <label className="field-label">{t(lang, 'addMembers')} ({selectedIds.length})</label>
                <input
                  className="field-input"
                  placeholder={lang === 'fa' ? 'آیدی دقیق (@username) یا شماره تماس...' : 'Exact @username or phone...'}
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
                <div style={{ maxHeight: 150, overflowY: 'auto', marginTop: 6 }}>
                  {foundUsers.map((u) => {
                    const picked = selectedIds.includes(u.id);
                    return (
                      <div
                        key={u.id}
                        className="chat-item"
                        onClick={() =>
                          setSelectedIds((prev) => (picked ? prev.filter((id) => id !== u.id) : [...prev, u.id]))
                        }
                      >
                        <Avatar name={u.displayName} url={u.avatarUrl} color={u.avatarColor} size={34} />
                        <div style={{ flex: 1, fontSize: 13.5 }}>{u.displayName} (@{u.username})</div>
                        {picked && <Check size={18} color="var(--accent-bright)" />}
                      </div>
                    );
                  })}
                </div>
              </div>
              <button type="submit" className="btn-primary" disabled={uploadingChatAvatar}>
                {t(lang, 'create')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* New Channel Modal */}
      {activeModal === 'new_channel' && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{t(lang, 'newChannel')}</span>
              <button className="icon-btn" onClick={close}>
                <X size={20} />
              </button>
            </div>
            <form className="modal-body" onSubmit={createChannel}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <label style={{ position: 'relative', cursor: 'pointer', flexShrink: 0 }}>
                  <Avatar name={title || 'C'} url={chatAvatarUrl} color="#a695e7" size={56} type="channel" />
                  <span
                    style={{
                      position: 'absolute',
                      bottom: -2,
                      insetInlineEnd: -2,
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      background: 'var(--accent-bright)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Camera size={13} />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={uploadingChatAvatar}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleChatAvatarUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                <div style={{ flex: 1 }}>
                  <label className="field-label">{t(lang, 'title')}</label>
                  <input className="field-input" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
                </div>
              </div>

              {/* Public vs Private Channel Selector */}
              <div>
                <label className="field-label">{t(lang, 'visibility')}</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    className={!chatIsPublic ? 'btn-primary' : 'btn-secondary'}
                    onClick={() => setChatIsPublic(false)}
                  >
                    <Lock size={15} />
                    {t(lang, 'privateChannel')}
                  </button>
                  <button
                    type="button"
                    className={chatIsPublic ? 'btn-primary' : 'btn-secondary'}
                    onClick={() => setChatIsPublic(true)}
                  >
                    <Globe size={15} />
                    {t(lang, 'publicChannel')}
                  </button>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                  {chatIsPublic ? t(lang, 'publicHint') : t(lang, 'privateHint')}
                </div>
              </div>

              {chatIsPublic && (
                <div>
                  <label className="field-label">{t(lang, 'publicLink')}</label>
                  <input
                    className="field-input"
                    dir="ltr"
                    placeholder="peloro_channel"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
              )}

              <div>
                <label className="field-label">{t(lang, 'description')}</label>
                <textarea className="field-input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <button type="submit" className="btn-primary" disabled={uploadingChatAvatar}>
                {t(lang, 'create')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Join Group/Channel Modal */}
      {activeModal === 'join' && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{t(lang, 'joinByCode')}</span>
              <button className="icon-btn" onClick={close}>
                <X size={20} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleJoin}>
              <input
                className="field-input"
                dir="ltr"
                placeholder="@peloro_general or invite code"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value)}
                required
                autoFocus
              />
              <button type="submit" className="btn-primary">{t(lang, 'join')}</button>
            </form>
          </div>
        </div>
      )}

      {/* Create Poll Modal */}
      {activeModal === 'poll' && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{t(lang, 'createPoll')}</span>
              <button className="icon-btn" onClick={close}>
                <X size={20} />
              </button>
            </div>
            <form className="modal-body" onSubmit={submitPoll}>
              <div>
                <label className="field-label">{t(lang, 'pollQuestion')}</label>
                <input
                  className="field-input"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {pollOptions.map((opt, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {pollQuiz && (
                      <input
                        type="radio"
                        name="quizCorrect"
                        checked={pollCorrectIdx === idx}
                        onChange={() => setPollCorrectIdx(idx)}
                      />
                    )}
                    <input
                      className="field-input"
                      placeholder={`${t(lang, 'pollOption')} ${idx + 1}`}
                      value={opt}
                      onChange={(e) =>
                        setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                      }
                      required={idx < 2}
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 8 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                  >
                    <Plus size={16} />
                    {t(lang, 'addOption')}
                  </button>
                )}
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input type="checkbox" checked={pollAnonymous} onChange={(e) => setPollAnonymous(e.target.checked)} />
                {t(lang, 'anonymousVoting')}
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input type="checkbox" checked={pollMultiple} onChange={(e) => setPollMultiple(e.target.checked)} disabled={pollQuiz} />
                {t(lang, 'multipleAnswers')}
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input type="checkbox" checked={pollQuiz} onChange={(e) => setPollQuiz(e.target.checked)} />
                {t(lang, 'quizMode')}
              </label>

              <button type="submit" className="btn-primary">{t(lang, 'create')}</button>
            </form>
          </div>
        </div>
      )}

      {/* Calls History Modal */}
      {activeModal === 'calls' && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{t(lang, 'calls')}</span>
              <button className="icon-btn" onClick={close}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              {callHistory.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)' }}>
                  {t(lang, 'noCallsYet')}
                </div>
              ) : (
                callHistory.map((c) => (
                  <div key={c.id} className="chat-item" style={{ cursor: 'default' }}>
                    <Avatar
                      name={c.peer?.displayName || '?'}
                      url={c.peer?.avatarUrl}
                      color={c.peer?.avatarColor}
                      size={44}
                      isOnline={Boolean(c.peer?.isOnline)}
                    />
                    <div className="chat-info">
                      <div className="chat-title">{c.peer?.displayName || 'User'}</div>
                      <div className="chat-sub" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        {c.status === 'missed' || c.status === 'rejected' ? (
                          <PhoneMissed size={13} color="#ff6b6b" />
                        ) : c.direction === 'outgoing' ? (
                          <PhoneOutgoing size={13} color="#4dcd5e" />
                        ) : (
                          <PhoneIncoming size={13} color="#3390ec" />
                        )}
                        <span>
                          {c.durationSeconds > 0 ? formatDuration(c.durationSeconds) : c.status} •{' '}
                          {formatChatDate(c.startedAt, lang)}
                        </span>
                      </div>
                    </div>
                    <button className="icon-btn accent" onClick={() => redial(c)}>
                      {c.callType === 'video' ? <Video size={19} /> : <Phone size={19} />}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
