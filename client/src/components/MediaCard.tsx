import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, Check, FileText, Film, Image as ImageIcon, X } from 'lucide-react';
import { formatFileSize } from '../lib/format';
import { useStore } from '../store/useStore';

const MEDIA_CACHE_NAME = 'peloro-media-cache-v1';
const DOWNLOADED_INDEX_KEY = 'peloro_downloaded_media_v1';

// In-memory Blob URL cache keyed by mediaUrl (src), NOT messageId!
// Because the server deduplicates uploads by SHA-256, identical files (forwarded OR re-uploaded)
// share the exact same src and open instantaneously without re-downloading.
const memoryBlobCache = new Map<string, { url: string; blob: Blob }>();

function loadDownloadedIndex(): Set<string> {
  try {
    const raw = localStorage.getItem(DOWNLOADED_INDEX_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

const downloadedIndex = loadDownloadedIndex();

function markUrlDownloaded(src: string) {
  if (!src) return;
  if (!downloadedIndex.has(src)) {
    downloadedIndex.add(src);
    try {
      const list = Array.from(downloadedIndex).slice(-500);
      localStorage.setItem(DOWNLOADED_INDEX_KEY, JSON.stringify(list));
    } catch {
      // ignore quota errors
    }
  }
}

function isUrlDownloaded(src: string): boolean {
  return Boolean(src && (memoryBlobCache.has(src) || downloadedIndex.has(src)));
}

async function storeInPersistentCache(src: string, blob: Blob) {
  markUrlDownloaded(src);
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const resp = new Response(blob, {
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
    });
    await cache.put(src, resp);
  } catch {
    // ignore cache quota errors
  }
}

async function readFromPersistentCache(src: string): Promise<{ url: string; blob: Blob } | null> {
  const mem = memoryBlobCache.get(src);
  if (mem) return mem;
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const match = await cache.match(src);
    if (!match) return null;
    const blob = await match.blob();
    const url = URL.createObjectURL(blob);
    const entry = { url, blob };
    memoryBlobCache.set(src, entry);
    return entry;
  } catch {
    return null;
  }
}

/**
 * Safely saves/shares a downloaded blob without ever navigating the iOS PWA away from Peloro.
 */
export async function saveMediaSafely(src: string, fileName: string, cachedBlob?: Blob) {
  try {
    let blob = cachedBlob || memoryBlobCache.get(src)?.blob;
    if (!blob) {
      const fromCache = await readFromPersistentCache(src);
      blob = fromCache?.blob;
    }
    if (!blob) {
      const res = await fetch(src);
      blob = await res.blob();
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
        reject(new Error(`HTTP ${xhr.status}`));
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
  onOpenLightbox?: (url: string) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  type,
  src,
  fileName,
  fileSize,
  isMine,
  onOpenLightbox,
}) => {
  const { lang, autoDownloadPhotos, autoDownloadVideos } = useStore();
  const isFa = lang === 'fa';

  const alreadyDownloaded = isUrlDownloaded(src);
  const shouldOpenImmediately =
    isMine ||
    alreadyDownloaded ||
    (type === 'image' && autoDownloadPhotos) ||
    (type === 'video' && autoDownloadVideos);

  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready'>(
    shouldOpenImmediately ? 'ready' : 'idle'
  );
  const [mediaUrl, setMediaUrl] = useState<string>(
    memoryBlobCache.get(src)?.url || (shouldOpenImmediately ? src : '')
  );
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(fileSize || 0);
  const abortFnRef = useRef<(() => void) | null>(null);

  // If this file was sent by me, remember its URL so forwards/re-sends open instantly too
  useEffect(() => {
    if (isMine && src) {
      markUrlDownloaded(src);
    }
  }, [isMine, src]);

  // Hydrate from persistent Cache API when already downloaded so zero network is used
  useEffect(() => {
    if (!shouldOpenImmediately || !src) return;
    setStatus('ready');
    let cancelled = false;
    readFromPersistentCache(src).then((entry) => {
      if (!cancelled && entry) {
        setMediaUrl(entry.url);
      } else if (!cancelled) {
        setMediaUrl(src);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shouldOpenImmediately, src]);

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

    // Check local persistent cache first just in case another chat just downloaded it
    const existing = await readFromPersistentCache(src);
    if (existing) {
      setMediaUrl(existing.url);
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
      const blob = await promise;
      const objUrl = URL.createObjectURL(blob);
      memoryBlobCache.set(src, { url: objUrl, blob });
      await storeInPersistentCache(src, blob);
      setMediaUrl(objUrl);
      setStatus('ready');
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setStatus('idle');
      } else {
        markUrlDownloaded(src);
        setMediaUrl(src);
        setStatus('ready');
      }
    } finally {
      abortFnRef.current = null;
    }
  };

  const progress = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : 0;
  const radius = 25;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.max(0.06, progress));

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

  const resolvedUrl = mediaUrl || src;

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
}

export const FileCard: React.FC<FileCardProps> = ({
  src,
  fileName,
  fileSize,
  isMine,
}) => {
  const { lang } = useStore();
  const isFa = lang === 'fa';

  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready'>(
    isMine || isUrlDownloaded(src) ? 'ready' : 'idle'
  );
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(fileSize || 0);
  const abortFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (isMine && src) markUrlDownloaded(src);
  }, [isMine, src]);

  useEffect(() => {
    return () => {
      abortFnRef.current?.();
    };
  }, []);

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();

    if (status === 'downloading') {
      abortFnRef.current?.();
      abortFnRef.current = null;
      setStatus('idle');
      setLoadedBytes(0);
      return;
    }

    if (status === 'ready') {
      const entry = await readFromPersistentCache(src);
      await saveMediaSafely(entry?.url || src, fileName, entry?.blob);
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
      const blob = await promise;
      const objUrl = URL.createObjectURL(blob);
      memoryBlobCache.set(src, { url: objUrl, blob });
      await storeInPersistentCache(src, blob);
      setStatus('ready');
    } catch {
      setStatus('idle');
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
        cursor: 'pointer',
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
          {status === 'downloading' ? (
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
            <span dir="ltr">{formatFileSize(fileSize)}</span>
          )}
        </div>
      </div>
    </div>
  );
};
