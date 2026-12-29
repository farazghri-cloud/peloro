import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Plus, Star, Trash2, X } from 'lucide-react';
import { User, UserPhoto } from '../types';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { Avatar } from './Avatar';
import { saveMediaSafely } from './MediaCard';

export const ProfilePhotosModal: React.FC = () => {
  const { user, profileGallery, setProfileGallery, updateUser, lang, showToast } = useStore();

  const [photos, setPhotos] = useState<UserPhoto[]>([]);
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const isMe = Boolean(user && profileGallery && profileGallery.userId === user.id);

  useEffect(() => {
    if (!profileGallery) {
      setPhotos([]);
      setIndex(0);
      return;
    }
    setLoading(true);
    api
      .get<{ photos: UserPhoto[] }>(`/api/users/${profileGallery.userId}/photos`)
      .then((res) => {
        const list = res.photos || [];
        setPhotos(list);
        if (profileGallery.initialPhotoId) {
          const foundIdx = list.findIndex((p) => p.id === profileGallery.initialPhotoId);
          setIndex(foundIdx >= 0 ? foundIdx : 0);
        } else {
          setIndex(0);
        }
      })
      .catch(() => {
        setPhotos([]);
        setIndex(0);
      })
      .finally(() => setLoading(false));
  }, [profileGallery?.userId, profileGallery?.initialPhotoId]);

  useEffect(() => {
    if (!profileGallery) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileGallery(null);
      if (e.key === 'ArrowRight' && photos.length > 1) {
        setIndex((i) => (i + 1) % photos.length);
      }
      if (e.key === 'ArrowLeft' && photos.length > 1) {
        setIndex((i) => (i - 1 + photos.length) % photos.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [profileGallery, photos.length]);

  if (!profileGallery) return null;

  const activePhoto = photos[index] || null;
  const goPrev = () => {
    if (photos.length <= 1) return;
    setIndex((i) => (i - 1 + photos.length) % photos.length);
  };
  const goNext = () => {
    if (photos.length <= 1) return;
    setIndex((i) => (i + 1) % photos.length);
  };

  const handleAddPhoto = async (file: File) => {
    setBusy(true);
    try {
      const up = await api.upload(file, file.name);
      const res = await api.post<{ photos: UserPhoto[]; user: User }>('/api/users/me/photos', { url: up.url });
      setPhotos(res.photos || []);
      setIndex(0);
      if (res.user) updateUser(res.user);
      showToast(t(lang, 'save'));
    } catch (err: any) {
      showToast(err.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSetMain = async () => {
    if (!activePhoto || activePhoto.isMain || busy) return;
    setBusy(true);
    try {
      const res = await api.patch<{ photos: UserPhoto[]; user: User }>(`/api/users/me/photos/${activePhoto.id}/main`);
      setPhotos(res.photos || []);
      setIndex(0);
      if (res.user) updateUser(res.user);
      showToast(t(lang, 'mainPhoto'));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePhoto = async () => {
    if (!activePhoto || busy) return;
    setBusy(true);
    try {
      const res = await api.delete<{ photos: UserPhoto[]; user: User }>(`/api/users/me/photos/${activePhoto.id}`);
      const nextList = res.photos || [];
      setPhotos(nextList);
      setIndex((i) => Math.max(0, Math.min(i, nextList.length - 1)));
      if (res.user) updateUser(res.user);
      showToast(t(lang, 'deletePhoto'));
    } catch (err: any) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="profile-gallery-backdrop"
      onClick={() => setProfileGallery(null)}
    >
      <div className="profile-gallery-card" onClick={(e) => e.stopPropagation()}>
        {/* Segmented Progress Bars (Telegram-style photo counter) */}
        {photos.length > 1 && (
          <div className="story-progress-row" style={{ paddingTop: 10 }}>
            {photos.map((p, idx) => (
              <div
                key={p.id}
                className="story-progress-track"
                style={{ cursor: 'pointer' }}
                onClick={() => setIndex(idx)}
              >
                <div
                  className="story-progress-fill"
                  style={{ width: idx === index ? '100%' : '0%', opacity: idx === index ? 1 : 0.35 }}
                />
              </div>
            ))}
          </div>
        )}

        {/* Top Header */}
        <div className="story-viewer-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{profileGallery.displayName}</div>
            <div style={{ fontSize: 12, opacity: 0.78 }}>
              {photos.length > 0
                ? `${index + 1} / ${photos.length}${activePhoto?.isMain ? ` • ${t(lang, 'mainPhoto')}` : ''}`
                : t(lang, 'profilePhotos')}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {activePhoto && (
              <button
                type="button"
                className="icon-btn"
                style={{ color: '#fff' }}
                onClick={() => saveMediaSafely(activePhoto.url, `${profileGallery.displayName}-photo.jpg`)}
                title={t(lang, 'save')}
              >
                <Download size={19} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              style={{ color: '#fff' }}
              onClick={() => setProfileGallery(null)}
            >
              <X size={21} />
            </button>
          </div>
        </div>

        {/* Main Photo Stage (supports tap left/right + swipe left/right + arrow buttons) */}
        <div
          className="profile-gallery-stage"
          onTouchStart={(e) => {
            touchStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const startX = touchStartXRef.current;
            touchStartXRef.current = null;
            if (startX === null || photos.length <= 1) return;
            const endX = e.changedTouches[0]?.clientX ?? startX;
            const dx = endX - startX;
            if (Math.abs(dx) > 40) {
              if (dx < 0) goNext();
              else goPrev();
            }
          }}
          onClick={(e) => {
            if (photos.length <= 1) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left;
            if (x < rect.width * 0.32) goPrev();
            else if (x > rect.width * 0.68) goNext();
          }}
        >
          {loading ? (
            <div style={{ opacity: 0.7 }}>...</div>
          ) : activePhoto ? (
            <img
              key={activePhoto.id}
              src={activePhoto.url}
              alt={profileGallery.displayName}
              draggable={false}
              style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: 24 }}>
              <Avatar
                name={profileGallery.displayName}
                url={profileGallery.fallbackUrl || ''}
                color={profileGallery.avatarColor}
                size={130}
              />
              <div style={{ fontSize: 13.5, opacity: 0.75 }}>{t(lang, 'noProfilePhotos')}</div>
            </div>
          )}

          {photos.length > 1 && (
            <>
              <button
                type="button"
                className="profile-gallery-nav prev"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
              >
                <ChevronLeft size={24} />
              </button>
              <button
                type="button"
                className="profile-gallery-nav next"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
              >
                <ChevronRight size={24} />
              </button>
            </>
          )}
        </div>

        {/* Thumbnail Strip (when 2+ photos) */}
        {photos.length > 1 && (
          <div className="profile-gallery-thumbs">
            {photos.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                className={`profile-gallery-thumb ${idx === index ? 'active' : ''}`}
                onClick={() => setIndex(idx)}
              >
                <img src={p.url} alt="" />
                {p.isMain && (
                  <span className="profile-gallery-main-dot">
                    <Star size={10} fill="#facc15" color="#facc15" />
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Owner Management Toolbar (Add / Set as Main / Delete) */}
        {isMe && (
          <div className="profile-gallery-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleAddPhoto(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn-primary"
              style={{ fontSize: 12.5, padding: '7px 12px' }}
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Plus size={15} />
              {t(lang, 'addProfilePhoto')}
            </button>

            {activePhoto && !activePhoto.isMain && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: 12.5, padding: '7px 12px' }}
                disabled={busy}
                onClick={handleSetMain}
              >
                <Star size={15} color="#facc15" />
                {t(lang, 'setAsMainPhoto')}
              </button>
            )}

            {activePhoto && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: 12.5, padding: '7px 12px', color: '#ff6b6b' }}
                disabled={busy}
                onClick={handleDeletePhoto}
              >
                <Trash2 size={15} />
                {t(lang, 'deletePhoto')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
