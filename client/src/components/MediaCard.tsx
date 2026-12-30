import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, Check, FileText, Film, Image as ImageIcon, Lock, X } from 'lucide-react';
import { formatFileSize } from '../lib/format';
import { useStore } from '../store/useStore';
import { api } from '../lib/api';
import {
  MediaE2EInfo,
  decryptMediaBlob,
  fetchAndDecryptMedia,
  isUrlDownloaded,
  isWebCryptoAvailable,
  markUrlDownloaded,
  memoryBlobCache,
  readFromPersistentCache,
  storeInPersistentCache,
} from '../lib/mediaCrypto';

/**
 * Safely saves/shares a downloaded blob without ever navigating the iOS PWA away from Peloro.
 */
export async function saveMediaSafely(src: string, fileName: string, cachedBlob?: Blob, e2e?: MediaE2EInfo) {
  try {
    let blob = cachedBlob || memoryBlobCache.get(src)?.blob;
    if (!blob) {
      const fromCache = await readFromPersistentCache(src);
      blob = fromCache?.blob;
    }
    if (!blob) {
      const res = await fetch(src);
      const raw = await res.blob();
      blob = e2e && isWebCryptoAvailable() ? await decryptMediaBlob(raw, e2e) : raw;
    }
    const file = new File([blob], fileName || 'peloro-file', { type: blob.type || 'application/octet-stream' });

    if (
      typeof navigator !== 'undefined' &&
      navigator.canShare &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({ files: [file], title: fileName });
      return;
    }

    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = fileName || 'peloro-file';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
  } catch {
    // user cancelled share sheet
  }
}

function downloadWithProgress(
  src: string,
  expectedSize: number,
  onProgress: (loaded: number, total: number) => void
): { promise: Promise<Blob>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<Blob>((resolve, reject) => {
    xhr.open('GET', src, true);
    xhr.responseType = 'blob';

    xhr.onprogress = (ev) => {
      const total = ev.lengthComputable && ev.total > 0 ? ev.total : expectedSize;
      onProgress(ev.loaded, total);
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
        onProgress(xhr.response.size, xhr.response.size);
        resolve(xhr.response as Blob);
      } else {
        reject(Object.assign(new Error(`HTTP ${xhr.status}`), { status: xhr.status }));
      }
    };

    xhr.onerror = () => reject(new Error('Network error'));
    xhr.onabort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    xhr.send();
  });

  return { promise, abort: () => xhr.abort() };
}

interface MediaCardProps {
  messageId: string;
  type: 'image' | 'video';
  src: string;
  fileName: string;
  fileSize: number;
  isMine: boolean;
  e2e?: MediaE2EInfo;
  onOpenLightbox?: (url: string) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  messageId,
  type,
  src,
  fileName,
  fileSize,
  isMine,
  e2e,
  onOpenLightbox,
}) => {
  const { lang, autoDownloadPhotos, autoDownloadVideos } = useStore();
  const isFa = lang === 'fa';

  const cachedEntry = memoryBlobCache.get(src);
  const alreadyDownloaded = isUrlDownloaded(src);
  const shouldAutoLoad =
    isMine ||
    alreadyDownloaded ||
    (type === 'image' && autoDownloadPhotos) ||
    (type === 'video' && autoDownloadVideos);

  // Encrypted media cannot be rendered directly via raw `.enc` URL — it needs cache or download+decrypt first
  const immediatelyReady = Boolean(cachedEntry || (!e2e && shouldAutoLoad));

  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready' | 'expired'>(
    immediatelyReady ? 'ready' : 'idle'
  );
  const [mediaUrl, setMediaUrl] = useState<string>(cachedEntry?.url || (!e2e && shouldAutoLoad ? src : ''));
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(fileSize || 0);
  const abortFnRef = useRef<(() => void) | null>(null);
  const notifiedDeliveredRef = useRef<boolean>(false);

  const notifyDeliveredOnce = () => {
    if (isMine || notifiedDeliveredRef.current || !messageId) return;
    notifiedDeliveredRef.current = true;
    api.post(`/api/messages/${messageId}/media-delivered`).catch(() => {});
  };

  const runDownloadAndDecrypt = async () => {
    const existing = await readFromPersistentCache(src);
    if (existing) {
      setMediaUrl(existing.url);
      setStatus('ready');
      notifyDeliveredOnce();
      return;
    }

    setStatus('downloading');
    setLoadedBytes(0);
    setTotalBytes(fileSize || 0);

    const { promise, abort } = downloadWithProgress(src, fileSize || 0, (loaded, total) => {
      setLoadedBytes(loaded);
      if (total > 0) setTotalBytes(total);
    });
    abortFnRef.current = abort;

    try {
      const rawBlob = await promise;
      const finalBlob = e2e && isWebCryptoAvailable() ? await decryptMediaBlob(rawBlob, e2e) : rawBlob;
      const objUrl = URL.createObjectURL(finalBlob);
      memoryBlobCache.set(src, { url: objUrl, blob: finalBlob });
      await storeInPersistentCache(src, finalBlob);
      setMediaUrl(objUrl);
      setStatus('ready');
      notifyDeliveredOnce();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setStatus('idle');
      } else if (err?.status === 404 || err?.status === 410) {
        setStatus('expired');
      } else if (!e2e) {
        markUrlDownloaded(src);
        setMediaUrl(src);
        setStatus('ready');
      } else {
        setStatus('idle');
      }
    } finally {
      abortFnRef.current = null;
    }
  };

  // Hydrate from persistent Cache API (or auto-download & decrypt when appropriate)
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    readFromPersistentCache(src).then((entry) => {
      if (cancelled) return;
      if (entry) {
        setMediaUrl(entry.url);
        setStatus('ready');
      } else if (shouldAutoLoad) {
        if (e2e) {
          runDownloadAndDecrypt();
        } else {
          setMediaUrl(src);
          setStatus('ready');
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shouldAutoLoad, src, Boolean(e2e)]);

  useEffect(() => {
    return () => {
      abortFnRef.current?.();
    };
  }, []);

  const handleToggleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (status === 'downloading') {
      abortFnRef.current?.();
      abortFnRef.current = null;
      setStatus('idle');
      setLoadedBytes(0);
      return;
    }
    await runDownloadAndDecrypt();
  };

  const progress = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : 0;
  const radius = 25;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.max(0.06, progress));

  if (status === 'expired') {
    return (
      <div className="tg-media-placeholder" style={{ cursor: 'default', opacity: 0.72 }}>
        <div className="tg-media-size-pill">
          <Lock size={12} />
          <span>{isFa ? 'از سرور پاک شده' : 'Purged from server'}</span>
        </div>
        <div className="tg-media-hint" style={{ padding: '0 12px', textAlign: 'center' }}>
          {isFa ? 'این رسانه برای حفظ حریم خصوصی از سرور حذف شده است' : 'Media removed from server for privacy'}
        </div>
      </div>
    );
  }

  if (status !== 'ready') {
    const sizeText =
      status === 'downloading' && totalBytes > 0
        ? `${formatFileSize(loadedBytes)} / ${formatFileSize(totalBytes)}`
        : fileSize > 0
          ? formatFileSize(fileSize)
          : type === 'video'
            ? isFa ? 'ویدیو' : 'Video'
            : isFa ? 'تصویر' : 'Photo';

    return (
      <div
        className="tg-media-placeholder"
        onClick={handleToggleDownload}
        role="button"
        tabIndex={0}
      >
        <div className="tg-media-size-pill" dir="ltr">
          {e2e && <Lock size={11} />}
          {type === 'video' ? <Film size={12} /> : <ImageIcon size={12} />}
          <span>{sizeText}</span>
        </div>

        <div className="tg-media-circle">
          {status === 'downloading' && (
            <svg className="tg-media-ring" viewBox="0 0 58 58">
              <circle
                cx="29"
                cy="29"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="3"
              />
              <circle
                cx="29"
                cy="29"
                r={radius}
                fill="none"
                stroke="#ffffff"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 0.12s linear' }}
              />
            </svg>
          )}
          {status === 'downloading' ? <X size={22} color="#fff" /> : <ArrowDown size={24} color="#fff" />}
        </div>

        <div className="tg-media-hint">
          {status === 'downloading'
            ? totalBytes > 0
              ? `${Math.round(progress * 100)}%`
              : isFa ? 'در حال دانلود...' : 'Downloading...'
            : type === 'video'
              ? isFa ? 'دانلود ویدیو' : 'Download video'
              : isFa ? 'دانلود تصویر' : 'Download photo'}
        </div>
      </div>
    );
  }

  const resolvedUrl = mediaUrl || (!e2e ? src : '');

  if (type === 'image') {
    return (
      <img
        src={resolvedUrl}
        alt={fileName || 'photo'}
        onClick={() => onOpenLightbox?.(resolvedUrl)}
        style={{
          maxWidth: '100%',
          maxHeight: 340,
          borderRadius: 11,
          display: 'block',
          cursor: 'zoom-in',
        }}
      />
    );
  }

  return (
    <video
      src={resolvedUrl}
      controls
      playsInline
      preload="metadata"
      style={{
        maxWidth: '100%',
        maxHeight: 340,
        borderRadius: 11,
        display: 'block',
        background: '#000',
      }}
    />
  );
};

interface FileCardProps {
  messageId: string;
  src: string;
  fileName: string;
  fileSize: number;
  isMine: boolean;
  e2e?: MediaE2EInfo;
}

export const FileCard: React.FC<FileCardProps> = ({
  messageId,
  src,
  fileName,
  fileSize,
  isMine,
  e2e,
}) => {
  const { lang } = useStore();
  const isFa = lang === 'fa';

  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready' | 'expired'>(
    memoryBlobCache.has(src) || (!e2e && (isMine || isUrlDownloaded(src))) ? 'ready' : 'idle'
  );
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(fileSize || 0);
  const abortFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    readFromPersistentCache(src).then((entry) => {
      if (!cancelled && entry) setStatus('ready');
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    return () => {
      abortFnRef.current?.();
    };
  }, []);

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (status === 'expired') return;

    if (status === 'downloading') {
      abortFnRef.current?.();
      abortFnRef.current = null;
      setStatus('idle');
      setLoadedBytes(0);
      return;
    }

    if (status === 'ready') {
      const entry = await readFromPersistentCache(src);
      await saveMediaSafely(entry?.url || src, fileName, entry?.blob, e2e);
      return;
    }

    const existing = await readFromPersistentCache(src);
    if (existing) {
      setStatus('ready');
      return;
    }

    setStatus('downloading');
    setLoadedBytes(0);
    setTotalBytes(fileSize || 0);

    const { promise, abort } = downloadWithProgress(src, fileSize || 0, (loaded, total) => {
      setLoadedBytes(loaded);
      if (total > 0) setTotalBytes(total);
    });
    abortFnRef.current = abort;

    try {
      const rawBlob = await promise;
      const finalBlob = e2e && isWebCryptoAvailable() ? await decryptMediaBlob(rawBlob, e2e) : rawBlob;
      const objUrl = URL.createObjectURL(finalBlob);
      memoryBlobCache.set(src, { url: objUrl, blob: finalBlob });
      await storeInPersistentCache(src, finalBlob);
      setStatus('ready');
      if (!isMine && messageId) {
        api.post(`/api/messages/${messageId}/media-delivered`).catch(() => {});
      }
    } catch (err: any) {
      if (err?.status === 404 || err?.status === 410) setStatus('expired');
      else setStatus('idle');
    } finally {
      abortFnRef.current = null;
    }
  };

  const progress = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : 0;
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.max(0.06, progress));

  return (
    <div
      className="tg-file-card"
      onClick={handleClick}
      role="button"
      tabIndex={0}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        minWidth: 205,
        padding: '3px 2px',
        cursor: status === 'expired' ? 'default' : 'pointer',
        opacity: status === 'expired' ? 0.65 : 1,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: 44,
          height: 44,
          borderRadius: '50%',
          background: 'var(--accent-bright)',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {status === 'downloading' && (
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              width: 44,
              height: 44,
              transform: 'rotate(-90deg)',
              pointerEvents: 'none',
            }}
            viewBox="0 0 44 44"
          >
            <circle cx="22" cy="22" r={radius} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="2.8" />
            <circle
              cx="22"
              cy="22"
              r={radius}
              fill="none"
              stroke="#ffffff"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 0.12s linear' }}
            />
          </svg>
        )}

        {status === 'downloading' ? (
          <X size={19} />
        ) : status === 'ready' ? (
          <FileText size={20} />
        ) : status === 'expired' ? (
          <Lock size={19} />
        ) : (
          <ArrowDown size={21} />
        )}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontWeight: 600,
            fontSize: 13.5,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {fileName || (isFa ? 'فایل' : 'File')}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 1 }}>
          {status === 'expired' ? (
            <span>{isFa ? 'فایل از سرور پاک شده است' : 'File removed from server'}</span>
          ) : status === 'downloading' ? (
            <span dir="ltr">
              {totalBytes > 0
                ? `${formatFileSize(loadedBytes)} / ${formatFileSize(totalBytes)} (${Math.round(progress * 100)}%)`
                : isFa ? 'در حال دانلود...' : 'Downloading...'}
            </span>
          ) : status === 'ready' ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent-bright)' }}>
              <Check size={13} />
              {isFa ? 'دانلود شد — برای ذخیره لمس کنید' : 'Downloaded — tap to save'}
            </span>
          ) : (
            <span dir="ltr" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {e2e && <Lock size={11} />}
              {formatFileSize(fileSize)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export const DecryptedImageThumb: React.FC<{
  src: string;
  e2e?: MediaE2EInfo;
  onClick?: (resolvedUrl: string) => void;
}> = ({ src, e2e, onClick }) => {
  const [url, setUrl] = useState<string>(memoryBlobCache.get(src)?.url || (!e2e ? src : ''));

  useEffect(() => {
    if (!src) return;
    if (!e2e) {
      setUrl(src);
      return;
    }
    let cancelled = false;
    fetchAndDecryptMedia(src, e2e)
      .then((entry) => {
        if (!cancelled) setUrl(entry.url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [src, Boolean(e2e)]);

  if (!url) {
    return (
      <div
        style={{
          width: '100%',
          aspectRatio: '1',
          borderRadius: 6,
          background: 'var(--bg-surface)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
        }}
      >
        <Lock size={16} />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt=""
      onClick={() => onClick?.(url)}
      style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 6, cursor: 'pointer' }}
    />
  );
};
