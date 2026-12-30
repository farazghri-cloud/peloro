import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Ban,
  HardDrive,
  KeyRound,
  Lock,
  LogIn,
  Megaphone,
  MessageSquare,
  Phone,
  Search,
  Send,
  Shield,
  ShieldOff,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { api } from '../lib/api';
import { formatFileSize } from '../lib/format';
import { Avatar } from './Avatar';

interface AdminStats {
  totalUsers: number;
  onlineUsers: number;
  bannedUsers: number;
  totalChats: number;
  totalGroups: number;
  totalChannels: number;
  totalMessages: number;
  totalCalls: number;
  uploadBytes: number;
  registrationEnabled: boolean;
  mediaRetentionMode: 'delivery' | '24h' | '7d' | 'keep';
}

export const AdminPanel: React.FC = () => {
  const { user, activeModal, setActiveModal, upsertChat, selectChat, lang, showToast } = useStore();
  const [tab, setTab] = useState<'overview' | 'users' | 'chats'>('overview');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [chats, setChats] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [broadcastText, setBroadcastText] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [cleaningMedia, setCleaningMedia] = useState(false);

  const isFa = lang === 'fa';

  const loadAll = async () => {
    try {
      const [sRes, uRes, cRes] = await Promise.all([
        api.get('/api/admin/stats'),
        api.get('/api/admin/users'),
        api.get('/api/admin/chats'),
      ]);
      setStats(sRes.stats);
      setUsers(uRes.users || []);
      setChats(cRes.chats || []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load admin data');
    }
  };

  useEffect(() => {
    if (activeModal === 'admin' && user?.isAdmin) {
      loadAll();
    }
  }, [activeModal, user?.isAdmin]);

  if (activeModal !== 'admin' || !user?.isAdmin) return null;

  const close = () => setActiveModal('none');

  const toggleRegistration = async () => {
    if (!stats) return;
    try {
      const res = await api.patch('/api/admin/settings', {
        registrationEnabled: !stats.registrationEnabled,
      });
      setStats({ ...stats, registrationEnabled: res.registrationEnabled });
      showToast(
        res.registrationEnabled
          ? isFa ? 'ثبت‌نام کاربران جدید فعال شد' : 'Registration enabled'
          : isFa ? 'ثبت‌نام کاربران جدید بسته شد' : 'Registration disabled'
      );
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const setRetentionMode = async (mode: 'delivery' | '24h' | '7d' | 'keep') => {
    if (!stats) return;
    try {
      const res = await api.patch('/api/admin/settings', { mediaRetentionMode: mode });
      setStats({ ...stats, mediaRetentionMode: res.mediaRetentionMode, uploadBytes: res.uploadBytes });
      showToast(isFa ? 'سیاست نگهداری و پاک‌سازی رسانه ذخیره شد ✓' : 'Media retention policy updated ✓');
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const cleanupOrphanMedia = async () => {
    if (!stats || cleaningMedia) return;
    setCleaningMedia(true);
    try {
      const res = await api.post<{ deletedFiles: number; freedBytes: number; uploadBytes: number }>(
        '/api/admin/cleanup-media'
      );
      setStats({ ...stats, uploadBytes: res.uploadBytes });
      showToast(
        isFa
          ? `${res.deletedFiles} فایل اضافه پاک شد (${formatFileSize(res.freedBytes)} آزاد شد)`
          : `Removed ${res.deletedFiles} unused files (${formatFileSize(res.freedBytes)} freed)`
      );
    } catch (e: any) {
      showToast(e.message);
    } finally {
      setCleaningMedia(false);
    }
  };

  const sendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim()) return;
    setSendingBroadcast(true);
    try {
      const res = await api.post('/api/admin/broadcast', { content: broadcastText.trim() });
      setBroadcastText('');
      showToast(isFa ? `اعلان برای ${res.delivered} کاربر ارسال شد` : `Broadcast sent to ${res.delivered} users`);
    } catch (e: any) {
      showToast(e.message);
    } finally {
      setSendingBroadcast(false);
    }
  };

  const patchUser = async (id: string, body: Record<string, any>) => {
    try {
      const res = await api.patch(`/api/admin/users/${id}`, body);
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...res.user } : u)));
      loadAll();
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const resetPassword = async (u: any) => {
    const next = window.prompt(
      isFa ? `رمز عبور جدید برای @${u.username} (حداقل ۶ کاراکتر):` : `New password for @${u.username} (min 6 chars):`
    );
    if (!next || next.length < 6) return;
    try {
      await api.post(`/api/admin/users/${u.id}/reset-password`, { newPassword: next });
      showToast(isFa ? 'رمز عبور تغییر کرد' : 'Password reset');
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const deleteUser = async (u: any) => {
    if (!window.confirm(isFa ? `کاربر @${u.username} حذف شود؟` : `Delete user @${u.username}?`)) return;
    try {
      await api.delete(`/api/admin/users/${u.id}`);
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      loadAll();
      showToast(isFa ? 'کاربر حذف شد' : 'User deleted');
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const deleteChat = async (c: any) => {
    if (!window.confirm(isFa ? `"${c.title}" حذف شود؟` : `Delete "${c.title}"?`)) return;
    try {
      await api.delete(`/api/admin/chats/${c.id}`);
      setChats((prev) => prev.filter((x) => x.id !== c.id));
      loadAll();
      showToast(isFa ? 'حذف شد' : 'Deleted');
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const joinChatAsAdmin = async (c: any) => {
    try {
      const { chat } = await api.post(`/api/admin/chats/${c.id}/join`);
      upsertChat(chat);
      close();
      await selectChat(chat.id);
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.phone || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={20} color="var(--accent-bright)" />
            {isFa ? 'پنل مدیریت Peloro' : 'Peloro Admin Panel'}
          </span>
          <button className="icon-btn" onClick={close}>
            <X size={20} />
          </button>
        </div>

        <div className="folder-tabs">
          <button className={`folder-tab ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>
            {isFa ? 'داشبورد و تنظیمات' : 'Dashboard'}
          </button>
          <button className={`folder-tab ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
            {isFa ? `کاربران (${users.length})` : `Users (${users.length})`}
          </button>
          <button className={`folder-tab ${tab === 'chats' ? 'active' : ''}`} onClick={() => setTab('chats')}>
            {isFa ? `گروه‌ها و کانال‌ها (${chats.length})` : `Groups & Channels (${chats.length})`}
          </button>
        </div>

        <div className="modal-body" style={{ minHeight: 380 }}>
          {tab === 'overview' && stats && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 10 }}>
                <StatCard icon={<Users size={18} color="#3390ec" />} label={isFa ? 'کل کاربران' : 'Total Users'} value={`${stats.totalUsers} (${stats.onlineUsers} 🟢)`} />
                <StatCard icon={<MessageSquare size={18} color="#4dcd5e" />} label={isFa ? 'کل پیام‌ها' : 'Messages'} value={String(stats.totalMessages)} />
                <StatCard icon={<Megaphone size={18} color="#a695e7" />} label={isFa ? 'گروه / کانال' : 'Groups / Channels'} value={`${stats.totalGroups} / ${stats.totalChannels}`} />
                <StatCard icon={<Phone size={18} color="#faa774" />} label={isFa ? 'تماس‌ها' : 'Calls'} value={String(stats.totalCalls)} />
              </div>

              <div
                style={{
                  background: 'var(--bg-surface)',
                  borderRadius: 12,
                  padding: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {isFa ? 'ثبت‌نام کاربران جدید' : 'Allow New Registrations'}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    {isFa
                      ? `فضای مصرفی فایل‌ها: ${formatFileSize(stats.uploadBytes)}`
                      : `Uploaded media storage: ${formatFileSize(stats.uploadBytes)}`}
                  </div>
                </div>
                <button
                  className={stats.registrationEnabled ? 'btn-primary' : 'btn-secondary'}
                  onClick={toggleRegistration}
                >
                  {stats.registrationEnabled ? (isFa ? 'باز (فعال)' : 'Open') : isFa ? 'بسته (غیرفعال)' : 'Closed'}
                </button>
              </div>

              {/* Client-Side Media Encryption & Server Auto-Purge Card */}
              <div
                style={{
                  background: 'var(--bg-surface)',
                  borderRadius: 12,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 14 }}>
                    <Lock size={16} color="var(--online)" />
                    <span>{isFa ? 'رمزنگاری و پاک‌سازی خودکار رسانه‌ها' : 'Encrypted Media & Auto-Purge'}</span>
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: 10,
                      background: 'rgba(66, 215, 104, 0.14)',
                      color: 'var(--online)',
                    }}
                  >
                    AES-256-GCM
                  </span>
                </div>

                <div style={{ fontSize: 12.2, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {isFa
                    ? 'تمام عکس‌ها، ویدیوها، ویس‌ها و فایل‌های چت پیش از آپلود در مرورگر کاربر رمزنگاری (.enc) می‌شوند و روی دیسک سرور غیرقابل‌مشاهده هستند. همچنین می‌توانید زمان حذف خودکار فایل‌ها از هارد سرور را تعیین کنید:'
                    : 'All chat photos, videos, voice notes, and files are AES-256-GCM encrypted in the browser (.enc) before upload and unreadable on disk. Choose server disk retention:'}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 7 }}>
                  {(
                    [
                      { id: 'delivery', labelFa: 'فوری پس از دریافت (Zero-Retention)', labelEn: 'Immediate after delivery' },
                      { id: '24h', labelFa: 'پاک‌سازی خودکار بعد ۲۴ ساعت', labelEn: 'Auto-purge after 24h' },
                      { id: '7d', labelFa: 'پاک‌سازی خودکار بعد ۷ روز', labelEn: 'Auto-purge after 7 days' },
                      { id: 'keep', labelFa: 'فقط رمزنگاری‌شده (بدون حذف زمان‌دار)', labelEn: 'Keep encrypted (.enc)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={stats.mediaRetentionMode === opt.id ? 'btn-primary' : 'btn-secondary'}
                      style={{ fontSize: 12, padding: '8px 10px' }}
                      onClick={() => setRetentionMode(opt.id)}
                    >
                      {isFa ? opt.labelFa : opt.labelEn}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn-secondary"
                  disabled={cleaningMedia}
                  onClick={cleanupOrphanMedia}
                  style={{ fontSize: 12.5, padding: '7px 12px' }}
                >
                  <HardDrive size={15} />
                  {cleaningMedia
                    ? '...'
                    : isFa
                      ? `پاک‌سازی فایل‌های اضافی همین الان (${formatFileSize(stats.uploadBytes)})`
                      : `Purge Unused Disk Files Now (${formatFileSize(stats.uploadBytes)})`}
                </button>
              </div>

              <form
                onSubmit={sendBroadcast}
                style={{
                  background: 'var(--bg-surface)',
                  borderRadius: 12,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 14 }}>
                  {isFa ? 'ارسال پیام همگانی به همه کاربران' : 'Broadcast Announcement to All Users'}
                </div>
                <textarea
                  className="field-input"
                  rows={3}
                  placeholder={isFa ? 'متن اطلاعیه برای همه کاربران...' : 'Write an announcement...'}
                  value={broadcastText}
                  onChange={(e) => setBroadcastText(e.target.value)}
                />
                <button type="submit" className="btn-primary" disabled={sendingBroadcast || !broadcastText.trim()}>
                  <Send size={15} />
                  {isFa ? 'ارسال به همه' : 'Send Broadcast'}
                </button>
              </form>
            </>
          )}

          {tab === 'users' && (
            <>
              <div className="search-box">
                <Search size={17} color="var(--text-secondary)" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isFa ? 'جستجو با نام، آیدی یا شماره تماس...' : 'Search by name, @id, or phone...'}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredUsers.map((u) => {
                  const isSelf = u.id === user.id;
                  return (
                    <div
                      key={u.id}
                      style={{
                        background: 'var(--bg-surface)',
                        borderRadius: 12,
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 180 }}>
                        <Avatar name={u.displayName} url={u.avatarUrl} color={u.avatarColor} size={42} isOnline={u.isOnline} />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span>{u.displayName}</span>
                            {u.verified && <BadgeCheck size={15} color="#3390ec" />}
                            {u.isAdmin && (
                              <span style={{ fontSize: 10.5, background: 'rgba(51,144,236,0.2)', color: '#3390ec', padding: '1px 6px', borderRadius: 6 }}>
                                ADMIN
                              </span>
                            )}
                            {u.isBanned && (
                              <span style={{ fontSize: 10.5, background: 'rgba(229,57,53,0.2)', color: '#ff6b6b', padding: '1px 6px', borderRadius: 6 }}>
                                BANNED
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }} dir="ltr">
                            @{u.username} • {u.phone || '—'} • {u.messageCount} msgs
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <button
                          className="icon-btn"
                          title={isFa ? 'تیک آبی تایید' : 'Toggle Verified'}
                          onClick={() => patchUser(u.id, { verified: !u.verified })}
                          style={{ color: u.verified ? '#3390ec' : undefined }}
                        >
                          <BadgeCheck size={17} />
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              className="icon-btn"
                              title={u.isAdmin ? (isFa ? 'لغو ادمین' : 'Remove Admin') : (isFa ? 'ارتقا به ادمین' : 'Make Admin')}
                              onClick={() => patchUser(u.id, { isAdmin: !u.isAdmin })}
                              style={{ color: u.isAdmin ? '#faa774' : undefined }}
                            >
                              {u.isAdmin ? <ShieldOff size={17} /> : <Shield size={17} />}
                            </button>
                            <button
                              className="icon-btn"
                              title={isFa ? 'تغییر رمز عبور' : 'Reset Password'}
                              onClick={() => resetPassword(u)}
                            >
                              <KeyRound size={17} />
                            </button>
                            <button
                              className="icon-btn"
                              title={u.isBanned ? (isFa ? 'رفع مسدودیت' : 'Unban') : (isFa ? 'مسدود کردن' : 'Ban')}
                              onClick={() => patchUser(u.id, { isBanned: !u.isBanned })}
                              style={{ color: u.isBanned ? '#4dcd5e' : '#ff6b6b' }}
                            >
                              <Ban size={17} />
                            </button>
                            <button
                              className="icon-btn"
                              title={isFa ? 'حذف کاربر' : 'Delete User'}
                              onClick={() => deleteUser(u)}
                              style={{ color: 'var(--danger)' }}
                            >
                              <Trash2 size={17} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'chats' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {chats.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 30, color: 'var(--text-secondary)', fontSize: 13.5 }}>
                  {isFa ? 'هنوز گروه یا کانالی ساخته نشده است' : 'No groups or channels yet'}
                </div>
              ) : (
                chats.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      background: 'var(--bg-surface)',
                      borderRadius: 12,
                      padding: '10px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <Avatar name={c.title} color={c.avatarColor} size={40} type={c.type} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>
                          {c.title}{' '}
                          <span style={{ fontSize: 11, color: 'var(--accent-bright)' }}>
                            ({c.type === 'channel' ? (isFa ? 'کانال' : 'Channel') : isFa ? 'گروه' : 'Group'})
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {c.username ? `@${c.username} • ` : ''}
                          {c.memberCount} {isFa ? 'عضو' : 'members'} • {c.messageCount} {isFa ? 'پیام' : 'msgs'} • {isFa ? 'سازنده:' : 'by'} {c.ownerName}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <button
                        className="icon-btn accent"
                        title={isFa ? 'ورود به عنوان مدیر' : 'Join as Admin'}
                        onClick={() => joinChatAsAdmin(c)}
                      >
                        <LogIn size={17} />
                      </button>
                      <button
                        className="icon-btn"
                        style={{ color: 'var(--danger)' }}
                        title={isFa ? 'حذف' : 'Delete'}
                        onClick={() => deleteChat(c)}
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const StatCard: React.FC<{ icon: React.ReactNode; label: string; value: string }> = ({ icon, label, value }) => (
  <div
    style={{
      background: 'var(--bg-surface)',
      borderRadius: 12,
      padding: 12,
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-secondary)' }}>
      {icon}
      <span>{label}</span>
    </div>
    <div style={{ fontWeight: 700, fontSize: 18 }}>{value}</div>
  </div>
);
