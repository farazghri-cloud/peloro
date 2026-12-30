import React, { useEffect, useRef, useState } from 'react';
import { Eye, Image as ImageIcon, Plus, Send, Trash2, Type, X } from 'lucide-react';
import { StoryGroup, User } from '../types';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { Avatar } from './Avatar';
import { AdminStar } from './AdminStar';
import { formatTime } from '../lib/format';

const STORY_BG_PRESETS = [
  'linear-gradient(135deg, #37aee2, #1e96c8)',
  'linear-gradient(135deg, #8e2de2, #4a00e0)',
  'linear-gradient(135deg, #f953c6, #b91d73)',
  'linear-gradient(135deg, #11998e, #38ef7d)',
  'linear-gradient(135deg, #fc4a1a, #f7b733)',
  'linear-gradient(135deg, #141e30, #243b55)',
];

interface StoriesBarProps {
  expanded: boolean;
  onCollapse?: () => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({ expanded, onCollapse }) => {
  const { user, storyGroups, fetchStories, triggerEffect, lang, showToast } = useStore();
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  // Story Viewer state
  const [viewerGroupIdx, setViewerGroupIdx] = useState<number | null>(null);
  const [viewerStoryIdx, setViewerStoryIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<Array<User & { viewedAt: number }>>([]);
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);

  // Create Story Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'text' | 'media'>('media');
  const [storyText, setStoryText] = useState('');
  const [storyBg, setStoryBg] = useState(STORY_BG_PRESETS[0]);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState('');
  const [publishing, setPublishing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const myGroup = storyGroups.find((g) => g.user.id === user?.id) || null;
  const activeGroup: StoryGroup | null =
    viewerGroupIdx !== null && storyGroups[viewerGroupIdx] ? storyGroups[viewerGroupIdx] : null;
  const activeStory = activeGroup?.stories[viewerStoryIdx] || null;

  const closeCreate = () => {
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    setMediaFile(null);
    setMediaPreviewUrl('');
    setStoryText('');
    setCreateOpen(false);
  };

  const openViewer = (groupIdx: number) => {
    const grp = storyGroups[groupIdx];
    if (!grp || grp.stories.length === 0) return;
    const firstUnseen = grp.stories.findIndex((s) => !s.viewedByMe);
    setViewerGroupIdx(groupIdx);
    setViewerStoryIdx(firstUnseen >= 0 ? firstUnseen : 0);
    setProgress(0);
    setViewersOpen(false);
  };

  const closeViewer = () => {
    setViewerGroupIdx(null);
    setViewerStoryIdx(0);
    setProgress(0);
    setViewersOpen(false);
    fetchStories();
  };

  const goNextStory = () => {
    if (viewerGroupIdx === null || !activeGroup) return;
    if (viewerStoryIdx + 1 < activeGroup.stories.length) {
      setViewerStoryIdx((i) => i + 1);
      setProgress(0);
      setViewersOpen(false);
    } else if (viewerGroupIdx + 1 < storyGroups.length) {
      setViewerGroupIdx(viewerGroupIdx + 1);
      setViewerStoryIdx(0);
      setProgress(0);
      setViewersOpen(false);
    } else {
      closeViewer();
    }
  };

  const goPrevStory = () => {
    if (viewerGroupIdx === null) return;
    if (viewerStoryIdx > 0) {
      setViewerStoryIdx((i) => i - 1);
      setProgress(0);
      setViewersOpen(false);
    } else if (viewerGroupIdx > 0) {
      const prevGrp = storyGroups[viewerGroupIdx - 1];
      setViewerGroupIdx(viewerGroupIdx - 1);
      setViewerStoryIdx(Math.max(0, prevGrp.stories.length - 1));
      setProgress(0);
      setViewersOpen(false);
    }
  };

  // Mark story viewed when displayed
  useEffect(() => {
    if (!activeStory || !user) return;
    if (activeStory.userId !== user.id) {
      api.post(`/api/stories/${activeStory.id}/view`).catch(() => {});
    }
  }, [activeStory?.id, user?.id]);

  // Auto-advance progress bar for image/text stories (paused while viewing viewers sheet or replying)
  useEffect(() => {
    if (!activeStory || viewersOpen || replyFocused || replyText.trim()) return;
    if (activeStory.mediaType === 'video') return;
    const durationMs = 6000;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / durationMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        clearInterval(timer);
        goNextStory();
      }
    }, 60);
    return () => clearInterval(timer);
  }, [activeStory?.id, viewerGroupIdx, viewerStoryIdx, viewersOpen, replyFocused, Boolean(replyText.trim())]);

  const sendStoryReply = async (textToSend: string, effect?: 'hearts' | 'fire' | 'confetti') => {
    if (!activeStory || !textToSend.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      await api.post(`/api/stories/${activeStory.id}/reply`, {
        text: textToSend.trim(),
        ...(effect ? { effect } : {}),
      });
      setReplyText('');
      setReplyFocused(false);
      if (effect) triggerEffect(effect);
      showToast(t(lang, 'storyReplySent'));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setSendingReply(false);
    }
  };

  const openViewersList = async () => {
    if (!activeStory) return;
    setViewersOpen(true);
    try {
      const res = await api.get<{ viewers: Array<User & { viewedAt: number }> }>(
        `/api/stories/${activeStory.id}/viewers`
      );
      setViewers(res.viewers || []);
    } catch {
      setViewers([]);
    }
  };

  const deleteActiveStory = async () => {
    if (!activeStory) return;
    try {
      await api.delete(`/api/stories/${activeStory.id}`);
      await fetchStories();
      closeViewer();
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const publishStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishing) return;
    setPublishing(true);
    try {
      if (createMode === 'text') {
        if (!storyText.trim()) return;
        await api.post('/api/stories', {
          mediaType: 'text',
          caption: storyText.trim(),
          bgColor: storyBg,
        });
      } else {
        if (!mediaFile) return;
        const up = await api.upload(mediaFile, mediaFile.name);
        const isVideo = mediaFile.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(mediaFile.name);
        await api.post('/api/stories', {
          mediaType: isVideo ? 'video' : 'image',
          mediaUrl: up.url,
          caption: storyText.trim(),
        });
      }
      await fetchStories();
      showToast(t(lang, 'storyPosted'));
      closeCreate();
    } catch (err: any) {
      showToast(err.message || 'Story failed');
    } finally {
      setPublishing(false);
    }
  };

  if (!user) return null;

  const otherGroups = storyGroups
    .map((g, idx) => ({ g, idx }))
    .filter(({ g }) => g.user.id !== user.id);
  const myGroupIdx = storyGroups.findIndex((g) => g.user.id === user.id);

  return (
    <>
      <div
        className={`stories-collapsible ${expanded ? 'open' : ''}`}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (touch) swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchMove={(e) => {
          const start = swipeStartRef.current;
          const touch = e.touches[0];
          if (!start || !touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (dy < -24 && Math.abs(dy) > Math.abs(dx) * 1.2) {
            swipeStartRef.current = null;
            onCollapse?.();
          }
        }}
        onTouchEnd={() => {
          swipeStartRef.current = null;
        }}
      >
        <div className="stories-bar">
          {/* My Story / Add Story Ring */}
          <div
            className="story-chip"
            onClick={() => (myGroup && myGroupIdx >= 0 ? openViewer(myGroupIdx) : setCreateOpen(true))}
          >
            <div className={`story-ring ${myGroup ? 'unseen' : 'empty'}`}>
              <div className="story-ring-inner">
                <Avatar name={user.displayName} url={user.avatarUrl} color={user.avatarColor} size={46} />
              </div>
              <button
                type="button"
                className="story-add-badge"
                onClick={(e) => {
                  e.stopPropagation();
                  setCreateOpen(true);
                }}
                title={t(lang, 'addStory')}
              >
                <Plus size={12} strokeWidth={3} />
              </button>
            </div>
            <span className="story-label">{t(lang, 'myStory')}</span>
          </div>

          {/* Peer Stories */}
          {otherGroups.map(({ g, idx }) => (
            <div key={g.user.id} className="story-chip" onClick={() => openViewer(idx)}>
              <div className={`story-ring ${g.hasUnseen ? 'unseen' : 'seen'}`}>
                <div className="story-ring-inner">
                  <Avatar name={g.user.displayName} url={g.user.avatarUrl} color={g.user.avatarColor} size={46} />
                </div>
              </div>
              <span className="story-label">{g.user.displayName}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Create Story Modal */}
      {createOpen && (
        <div className="modal-backdrop" onClick={() => !publishing && closeCreate()}>
          <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{t(lang, 'addStory')}</span>
              <button className="icon-btn" disabled={publishing} onClick={closeCreate}>
                <X size={20} />
              </button>
            </div>
            <form className="modal-body" onSubmit={publishStory}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  className={createMode === 'media' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => setCreateMode('media')}
                >
                  <ImageIcon size={16} />
                  {t(lang, 'storyMediaMode')}
                </button>
                <button
                  type="button"
                  className={createMode === 'text' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => setCreateMode('text')}
                >
                  <Type size={16} />
                  {t(lang, 'storyTextMode')}
                </button>
              </div>

              {createMode === 'text' ? (
                <>
                  <div
                    style={{
                      background: storyBg,
                      borderRadius: 16,
                      minHeight: 200,
                      padding: 20,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <textarea
                      value={storyText}
                      onChange={(e) => setStoryText(e.target.value)}
                      placeholder={lang === 'fa' ? 'متن استوری خود را بنویسید...' : 'Write your story...'}
                      rows={4}
                      maxLength={300}
                      required
                      autoFocus
                      style={{
                        width: '100%',
                        background: 'transparent',
                        border: 'none',
                        outline: 'none',
                        color: '#fff',
                        fontSize: 19,
                        fontWeight: 700,
                        textAlign: 'center',
                        resize: 'none',
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                    {STORY_BG_PRESETS.map((bg) => (
                      <button
                        key={bg}
                        type="button"
                        onClick={() => setStoryBg(bg)}
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: '50%',
                          background: bg,
                          border: storyBg === bg ? '3px solid #fff' : '2px solid transparent',
                          boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
                        }}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
                      setMediaFile(f);
                      setMediaPreviewUrl(URL.createObjectURL(f));
                      e.target.value = '';
                    }}
                  />
                  {mediaFile && mediaPreviewUrl ? (
                    <div
                      style={{
                        position: 'relative',
                        borderRadius: 14,
                        overflow: 'hidden',
                        background: '#000',
                        maxHeight: 280,
                        display: 'flex',
                        justifyContent: 'center',
                      }}
                    >
                      {mediaFile.type.startsWith('video/') ? (
                        <video src={mediaPreviewUrl} controls playsInline style={{ maxHeight: 280, maxWidth: '100%' }} />
                      ) : (
                        <img src={mediaPreviewUrl} alt="" style={{ maxHeight: 280, maxWidth: '100%', objectFit: 'contain' }} />
                      )}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="btn-secondary"
                        style={{ position: 'absolute', bottom: 8, right: 8, padding: '4px 10px', fontSize: 12 }}
                      >
                        {lang === 'fa' ? 'تغییر' : 'Change'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 150, flexDirection: 'column', border: '2px dashed var(--border-subtle)' }}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImageIcon size={32} color="var(--accent-bright)" />
                      <span>{t(lang, 'photoOrVideo')}</span>
                    </button>
                  )}
                  <input
                    className="field-input"
                    placeholder={t(lang, 'addCaption')}
                    value={storyText}
                    onChange={(e) => setStoryText(e.target.value)}
                    maxLength={300}
                  />
                </>
              )}

              <button
                type="submit"
                className="btn-primary"
                disabled={publishing || (createMode === 'text' ? !storyText.trim() : !mediaFile)}
              >
                <Send size={16} />
                {publishing ? '...' : t(lang, 'send')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Telegram Story Viewer */}
      {activeGroup && activeStory && (
        <div className="story-viewer-backdrop" onClick={closeViewer}>
          <div className="story-viewer-card" onClick={(e) => e.stopPropagation()}>
            {/* Segmented Progress Bars */}
            <div className="story-progress-row">
              {activeGroup.stories.map((s, idx) => (
                <div key={s.id} className="story-progress-track">
                  <div
                    className="story-progress-fill"
                    style={{
                      width:
                        idx < viewerStoryIdx ? '100%' : idx === viewerStoryIdx ? `${progress}%` : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Header */}
            <div className="story-viewer-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Avatar
                  name={activeGroup.user.displayName}
                  url={activeGroup.user.avatarUrl}
                  color={activeGroup.user.avatarColor}
                  size={36}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span>{activeGroup.user.displayName}</span>
                    {activeGroup.user.statusEmoji && <span>{activeGroup.user.statusEmoji}</span>}
                    {activeGroup.user.isAdmin && <AdminStar size={14} />}
                  </div>
                  <div style={{ fontSize: 11.5, opacity: 0.78 }}>{formatTime(activeStory.createdAt)}</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {(activeStory.userId === user.id || user.isAdmin) && (
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ color: '#ff6b6b' }}
                    onClick={deleteActiveStory}
                    title={lang === 'fa' ? 'حذف استوری' : 'Delete story'}
                  >
                    <Trash2 size={18} />
                  </button>
                )}
                <button type="button" className="icon-btn" style={{ color: '#fff' }} onClick={closeViewer}>
                  <X size={21} />
                </button>
              </div>
            </div>

            {/* Story Content + Left/Right Tap Navigation */}
            <div
              className="story-viewer-stage"
              style={activeStory.mediaType === 'text' ? { background: activeStory.bgColor } : undefined}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = e.clientX - rect.left;
                if (x < rect.width * 0.35) goPrevStory();
                else goNextStory();
              }}
            >
              {activeStory.mediaType === 'text' ? (
                <div style={{ padding: 28, fontSize: 22, fontWeight: 700, textAlign: 'center', lineHeight: 1.55, color: '#fff' }}>
                  {activeStory.caption}
                </div>
              ) : activeStory.mediaType === 'video' ? (
                <video
                  key={activeStory.id}
                  src={activeStory.mediaUrl}
                  autoPlay
                  playsInline
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget;
                    if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100);
                  }}
                  onEnded={goNextStory}
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />
              ) : (
                <img
                  src={activeStory.mediaUrl}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }}
                />
              )}

              {activeStory.mediaType !== 'text' && activeStory.caption && (
                <div className="story-viewer-caption">{activeStory.caption}</div>
              )}
            </div>

            {/* Owner Viewers Footer OR Peer Reply & Quick Reaction Bar */}
            {activeStory.userId === user.id ? (
              <div className="story-viewer-footer">
                <button type="button" className="btn-secondary" style={{ borderRadius: 20, padding: '6px 14px', fontSize: 13 }} onClick={openViewersList}>
                  <Eye size={15} />
                  {activeStory.viewsCount} {t(lang, 'storyViewers')}
                </button>
              </div>
            ) : (
              <form
                className="story-viewer-footer"
                style={{ gap: 6, alignItems: 'center' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  sendStoryReply(replyText);
                }}
              >
                <input
                  className="field-input"
                  style={{
                    flex: 1,
                    background: 'rgba(255,255,255,0.14)',
                    borderColor: 'rgba(255,255,255,0.2)',
                    color: '#fff',
                    borderRadius: 20,
                    padding: '8px 13px',
                    fontSize: 14,
                  }}
                  placeholder={t(lang, 'replyToStory')}
                  value={replyText}
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                />
                {replyText.trim() ? (
                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ borderRadius: '50%', width: 38, height: 38, padding: 0, flexShrink: 0 }}
                    disabled={sendingReply}
                  >
                    <Send size={16} />
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      style={{ fontSize: 21, padding: '4px 5px' }}
                      disabled={sendingReply}
                      onClick={() => sendStoryReply('❤️', 'hearts')}
                    >
                      ❤️
                    </button>
                    <button
                      type="button"
                      style={{ fontSize: 21, padding: '4px 5px' }}
                      disabled={sendingReply}
                      onClick={() => sendStoryReply('🔥', 'fire')}
                    >
                      🔥
                    </button>
                    <button
                      type="button"
                      style={{ fontSize: 21, padding: '4px 5px' }}
                      disabled={sendingReply}
                      onClick={() => sendStoryReply('🎉', 'confetti')}
                    >
                      🎉
                    </button>
                  </div>
                )}
              </form>
            )}

            {/* Viewers Drawer Sheet */}
            {viewersOpen && (
              <div className="story-viewers-sheet" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <strong style={{ fontSize: 14 }}>
                    {t(lang, 'storyViewers')} ({viewers.length})
                  </strong>
                  <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => setViewersOpen(false)}>
                    <X size={17} />
                  </button>
                </div>
                {viewers.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', textAlign: 'center', padding: 14 }}>
                    {t(lang, 'noViewersYet')}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                    {viewers.map((v) => (
                      <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Avatar name={v.displayName} url={v.avatarUrl} color={v.avatarColor} size={34} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 600 }}>{v.displayName}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>@{v.username}</div>
                        </div>
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{formatTime(v.viewedAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
