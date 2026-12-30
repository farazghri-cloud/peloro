import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  FolderPlus,
  Link2,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  PenSquare,
  Phone,
  Plus,
  QrCode,
  Search,
  Settings,
  Shield,
  Sun,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { FolderTab, User } from '../types';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';
import { ChatListItem } from './ChatListItem';
import { StoriesBar } from './StoriesBar';
import { api } from '../lib/api';

export const Sidebar: React.FC = () => {
  const {
    user,
    chats,
    customFolders,
    storyGroups,
    activeChatId,
    selectChat,
    upsertChat,
    folderTab,
    setFolderTab,
    setActiveModal,
    setQrModalData,
    setProfileGallery,
    theme,
    setTheme,
    lang,
    logout,
  } = useStore();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fabMenuOpen, setFabMenuOpen] = useState(false);
  const [storiesOpen, setStoriesOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchUsers, setSearchUsers] = useState<User[]>([]);
  const [searchPublicChats, setSearchPublicChats] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  const chatListRef = useRef<HTMLDivElement | null>(null);
  const pullStartRef = useRef<{ x: number; y: number; scrollTop: number } | null>(null);

  const handleSidebarTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    pullStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      scrollTop: chatListRef.current?.scrollTop || 0,
    };
  };

  const handleSidebarTouchMove = (e: React.TouchEvent) => {
    const start = pullStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch || query.trim()) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dy) < Math.abs(dx) * 1.15) return;

    // Pull down at the top of the list -> reveal Telegram Stories bar
    if (!storiesOpen && start.scrollTop <= 2 && dy > 26) {
      pullStartRef.current = null;
      navigator.vibrate?.(10);
      setStoriesOpen(true);
    }
    // Swipe up while Stories bar is open -> hide Stories bar
    else if (storiesOpen && dy < -24) {
      pullStartRef.current = null;
      setStoriesOpen(false);
    }
  };

  const handleSidebarTouchEnd = () => {
    pullStartRef.current = null;
  };

  const handleChatListScroll = () => {
    if (storiesOpen && (chatListRef.current?.scrollTop || 0) > 16) {
      setStoriesOpen(false);
    }
  };

  const handleChatListWheel = (e: React.WheelEvent) => {
    if (query.trim()) return;
    const top = chatListRef.current?.scrollTop || 0;
    if (!storiesOpen && top <= 2 && e.deltaY < -20) {
      setStoriesOpen(true);
    } else if (storiesOpen && e.deltaY > 20) {
      setStoriesOpen(false);
    }
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchUsers([]);
      setSearchPublicChats([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.get<{ users: User[]; publicChats: any[] }>(
          `/api/users/search?q=${encodeURIComponent(q)}`
        );
        setSearchUsers(res.users || []);
        setSearchPublicChats(res.publicChats || []);
      } catch {
        // ignore
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  const counts = useMemo(() => {
    const nonArchived = chats.filter((c) => !c.archived);
    return {
      unread: nonArchived.filter((c) => c.unreadCount > 0 || c.unreadMark).length,
      archived: chats.filter((c) => c.archived).length,
    };
  }, [chats]);

  const filteredChats = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = chats;
    if (q) {
      return list.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.username.toLowerCase().includes(q) ||
          (c.lastMessage?.content || '').toLowerCase().includes(q)
      );
    }
    if (folderTab === 'archived') return list.filter((c) => c.archived);
    if (folderTab.startsWith('custom:')) {
      const fId = folderTab.slice('custom:'.length);
      const folder = customFolders.find((f) => f.id === fId);
      if (!folder) return list.filter((c) => !c.archived);
      const setIds = new Set(folder.chatIds);
      return list.filter((c) => setIds.has(c.id));
    }
    list = list.filter((c) => !c.archived);
    if (folderTab === 'unread') return list.filter((c) => c.unreadCount > 0 || c.unreadMark);
    if (folderTab === 'private') return list.filter((c) => c.type === 'private' || c.type === 'saved');
    if (folderTab === 'groups') return list.filter((c) => c.type === 'group');
    if (folderTab === 'channels') return list.filter((c) => c.type === 'channel');
    return list;
  }, [chats, customFolders, folderTab, query]);

  const openSavedMessages = () => {
    setDrawerOpen(false);
    const saved = chats.find((c) => c.type === 'saved');
    if (saved) selectChat(saved.id);
  };

  const startPrivateChat = async (targetUserId: string) => {
    try {
      const { chat } = await api.post('/api/chats/private', { userId: targetUserId });
      upsertChat(chat);
      setQuery('');
      await selectChat(chat.id);
    } catch {
      // ignore
    }
  };

  const joinPublicChat = async (chatId: string) => {
    try {
      const { chat } = await api.post('/api/chats/join', { chatId });
      upsertChat(chat);
      setQuery('');
      await selectChat(chat.id);
    } catch {
      // ignore
    }
  };

  const miniStoryGroups = useMemo(() => {
    if (!storyGroups.length) return [];
    const sorted = [...storyGroups].sort((a, b) => Number(b.hasUnseen) - Number(a.hasUnseen));
    return sorted.slice(0, 3);
  }, [storyGroups]);

  const tabs: Array<{ id: FolderTab; label: string; badge?: number }> = [
    { id: 'all', label: t(lang, 'all') },
    { id: 'unread', label: t(lang, 'unread'), badge: counts.unread },
    { id: 'private', label: t(lang, 'personal') },
    { id: 'groups', label: t(lang, 'groups') },
    { id: 'channels', label: t(lang, 'channels') },
    ...customFolders.map((f) => ({
      id: `custom:${f.id}` as FolderTab,
      label: `${f.emoji} ${f.name}`,
      badge: chats.filter((c) => f.chatIds.includes(c.id) && (c.unreadCount > 0 || c.unreadMark)).length,
    })),
    ...(counts.archived > 0 ? [{ id: 'archived' as FolderTab, label: t(lang, 'archived'), badge: counts.archived }] : []),
  ];

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="sidebar-top-row">
          <button className="icon-btn" onClick={() => setDrawerOpen(true)} title="Menu">
            <Menu size={22} />
          </button>

          <button
            type="button"
            className="sidebar-brand"
            onClick={() => setStoriesOpen((v) => !v)}
            title={t(lang, 'myStory')}
          >
            {miniStoryGroups.length > 0 && (
              <span
                className={`sidebar-mini-stories ${storiesOpen ? 'hidden' : ''}`}
                aria-hidden={storiesOpen}
              >
                {miniStoryGroups.map((g, idx) => (
                  <span
                    key={g.user.id}
                    className={`sidebar-mini-story-ring ${g.hasUnseen ? 'unseen' : 'seen'}`}
                    style={{ zIndex: miniStoryGroups.length - idx }}
                  >
                    <span className="sidebar-mini-story-inner">
                      <Avatar
                        name={g.user.displayName}
                        url={g.user.avatarUrl}
                        color={g.user.avatarColor}
                        size={20}
                      />
                    </span>
                  </span>
                ))}
              </span>
            )}
            <span className="sidebar-brand-title">Peloro</span>
          </button>

          <button
            className="icon-btn"
            onClick={() => setTheme(theme === 'day' ? 'night' : 'day')}
            title={t(lang, 'nightMode')}
          >
            {theme === 'day' ? <Moon size={19} /> : <Sun size={19} />}
          </button>
        </div>

        <div className="sidebar-search-row">
          <div className="search-box">
            <Search size={16} color="var(--text-secondary)" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
            />
            {query && (
              <button onClick={() => setQuery('')} style={{ color: 'var(--text-secondary)' }}>
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      </div>

      {!query && (
        <>
          <StoriesBar expanded={storiesOpen} onCollapse={() => setStoriesOpen(false)} />
          <div
            className="folder-tabs"
            onTouchStart={handleSidebarTouchStart}
            onTouchMove={handleSidebarTouchMove}
            onTouchEnd={handleSidebarTouchEnd}
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                className={`folder-tab ${folderTab === tab.id ? 'active' : ''}`}
                onClick={() => setFolderTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.badge && tab.badge > 0 ? <span className="folder-badge">{tab.badge}</span> : null}
              </button>
            ))}
            <button
              type="button"
              className="folder-tab"
              style={{ padding: '8px 10px' }}
              onClick={() => setActiveModal('folders')}
              title={t(lang, 'customFolders')}
            >
              <Plus size={15} />
            </button>
          </div>
        </>
      )}

      <div
        ref={chatListRef}
        className="chat-list"
        onScroll={handleChatListScroll}
        onWheel={handleChatListWheel}
        onTouchStart={handleSidebarTouchStart}
        onTouchMove={handleSidebarTouchMove}
        onTouchEnd={handleSidebarTouchEnd}
      >
        {filteredChats.map((chat) => (
          <ChatListItem
            key={chat.id}
            chat={chat}
            active={chat.id === activeChatId}
            onSelect={() => selectChat(chat.id)}
          />
        ))}

        {query.trim() && (
          <>
            {searchUsers.length > 0 && (
              <div style={{ padding: '10px 12px 4px', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                {lang === 'fa' ? 'کاربران پلورو' : 'Global Users'}
              </div>
            )}
            {searchUsers.map((u) => (
              <div key={u.id} className="chat-item" onClick={() => startPrivateChat(u.id)}>
                <Avatar name={u.displayName} url={u.avatarUrl} color={u.avatarColor} size={44} isOnline={u.isOnline} />
                <div className="chat-info">
                  <div className="chat-title">
                    <span>{u.displayName}</span>
                    {u.isAdmin && <AdminStar size={14} />}
                  </div>
                  <div className="chat-sub">@{u.username}</div>
                </div>
              </div>
            ))}

            {searchPublicChats.length > 0 && (
              <div style={{ padding: '10px 12px 4px', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                {lang === 'fa' ? 'گروه‌ها و کانال‌های عمومی' : 'Public Groups & Channels'}
              </div>
            )}
            {searchPublicChats.map((c) => (
              <div key={c.id} className="chat-item" onClick={() => joinPublicChat(c.id)}>
                <Avatar name={c.title} url={c.avatarUrl} color={c.avatarColor} size={44} type={c.type} />
                <div className="chat-info">
                  <div className="chat-title">{c.title}</div>
                  <div className="chat-sub">
                    {c.username ? `@${c.username} • ` : ''}
                    {c.memberCount} {c.type === 'channel' ? t(lang, 'subscribers') : t(lang, 'members')}
                  </div>
                </div>
                {!c.isMember && (
                  <span className="btn-primary" style={{ padding: '4px 10px', fontSize: 12 }}>
                    {t(lang, 'join')}
                  </span>
                )}
              </div>
            ))}

            {!searching && filteredChats.length === 0 && searchUsers.length === 0 && searchPublicChats.length === 0 && (
              <div style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.7 }}>
                {lang === 'fa'
                  ? 'نتیجه‌ای یافت نشد.\nبرای پیدا کردن کاربر جدید، آیدی دقیق (@username) یا شماره تماس کامل را وارد کنید.'
                  : 'No results found.\nEnter exact @username or full phone number to find a user.'}
              </div>
            )}
          </>
        )}
      </div>

      {/* Floating Compose Menu */}
      <button className="fab" onClick={() => setFabMenuOpen((v) => !v)} title={t(lang, 'newMessage')}>
        {fabMenuOpen ? <X size={24} /> : <PenSquare size={22} />}
      </button>

      {fabMenuOpen && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 14 }} onClick={() => setFabMenuOpen(false)} />
          <div
            className="popover-menu"
            style={{
              position: 'absolute',
              bottom: 84,
              insetInlineEnd: 20,
              zIndex: 16,
            }}
          >
            <button
              className="popover-item"
              onClick={() => {
                setFabMenuOpen(false);
                setActiveModal('new_chat');
              }}
            >
              <UserPlus size={17} />
              {t(lang, 'newMessage')}
            </button>
            <button
              className="popover-item"
              onClick={() => {
                setFabMenuOpen(false);
                setActiveModal('new_group');
              }}
            >
              <Users size={17} />
              {t(lang, 'newGroup')}
            </button>
            <button
              className="popover-item"
              onClick={() => {
                setFabMenuOpen(false);
                setActiveModal('new_channel');
              }}
            >
              <Megaphone size={17} />
              {t(lang, 'newChannel')}
            </button>
            <button
              className="popover-item"
              onClick={() => {
                setFabMenuOpen(false);
                setActiveModal('join');
              }}
            >
              <Link2 size={17} />
              {t(lang, 'joinByCode')}
            </button>
          </div>
        </>
      )}

      {/* Telegram-style Left Navigation Drawer */}
      {drawerOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.52)',
            zIndex: 250,
            display: 'flex',
          }}
          onClick={() => setDrawerOpen(false)}
        >
          <div
            style={{
              width: 290,
              maxWidth: '82vw',
              height: '100%',
              background: 'var(--bg-modal)',
              boxShadow: 'var(--shadow)',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: 'calc(22px + env(safe-area-inset-top)) 18px 16px',
                background: 'linear-gradient(135deg, #2b5278, #1e3a56)',
                color: '#fff',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <div
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    if (!user) return;
                    setDrawerOpen(false);
                    setProfileGallery({
                      userId: user.id,
                      displayName: user.displayName,
                      avatarColor: user.avatarColor,
                      fallbackUrl: user.avatarUrl,
                    });
                  }}
                  title={t(lang, 'profilePhotos')}
                >
                  <Avatar
                    name={user?.displayName || 'U'}
                    url={user?.avatarUrl}
                    color={user?.avatarColor}
                    size={56}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {user && (
                    <button
                      className="icon-btn"
                      style={{ color: '#fff' }}
                      onClick={() => {
                        setDrawerOpen(false);
                        setQrModalData({
                          title: user.displayName,
                          subtitle: `@${user.username}`,
                          url: `${window.location.origin}/?u=${encodeURIComponent(user.username)}`,
                          avatarName: user.displayName,
                          avatarUrl: user.avatarUrl,
                          avatarColor: user.avatarColor,
                          type: 'private',
                        });
                      }}
                      title={t(lang, 'qrCode')}
                    >
                      <QrCode size={19} />
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    style={{ color: '#fff' }}
                    onClick={() => setTheme(theme === 'day' ? 'night' : 'day')}
                    title={t(lang, 'nightMode')}
                  >
                    {theme === 'day' ? <Moon size={20} /> : <Sun size={20} />}
                  </button>
                </div>
              </div>
              <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>{user?.displayName}</span>
                {user?.statusEmoji && <span>{user.statusEmoji}</span>}
                {user?.isAdmin && <AdminStar size={16} />}
              </div>
              <div style={{ fontSize: 13, opacity: 0.8 }}>@{user?.username}</div>
            </div>

            <div style={{ padding: 8, flex: 1, overflowY: 'auto' }}>
              {user?.isAdmin && (
                <button
                  className="popover-item"
                  style={{ color: 'var(--accent-bright)', fontWeight: 600 }}
                  onClick={() => {
                    setDrawerOpen(false);
                    setActiveModal('admin');
                  }}
                >
                  <Shield size={18} color="var(--accent-bright)" />
                  {t(lang, 'adminPanel')}
                </button>
              )}
              <button className="popover-item" onClick={openSavedMessages}>
                <Bookmark size={18} color="var(--accent-bright)" />
                {t(lang, 'savedMessages')}
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setDrawerOpen(false);
                  setActiveModal('new_group');
                }}
              >
                <Users size={18} />
                {t(lang, 'newGroup')}
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setDrawerOpen(false);
                  setActiveModal('new_channel');
                }}
              >
                <Megaphone size={18} />
                {t(lang, 'newChannel')}
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setDrawerOpen(false);
                  setActiveModal('contacts');
                }}
              >
                <UserPlus size={18} />
                {t(lang, 'contacts')}
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setDrawerOpen(false);
                  setActiveModal('calls');
                }}
              >
                <Phone size={18} />
                {t(lang, 'calls')}
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setDrawerOpen(false);
                  setActiveModal('folders');
                }}
              >
                <FolderPlus size={18} />
                {t(lang, 'customFolders')}
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setDrawerOpen(false);
                  setActiveModal('settings');
                }}
              >
                <Settings size={18} />
                {t(lang, 'settings')}
              </button>

              <div style={{ height: 1, background: 'var(--border-subtle)', margin: '8px 6px' }} />

              <button
                className="popover-item danger"
                onClick={() => {
                  setDrawerOpen(false);
                  logout();
                }}
              >
                <LogOut size={18} />
                {t(lang, 'logout')}
              </button>
            </div>

            <div style={{ padding: '12px 18px', fontSize: 12, color: 'var(--text-muted)' }}>
              Peloro Web v1.0 • Self-Hosted
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
