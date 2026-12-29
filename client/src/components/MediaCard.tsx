import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, Download, Film, Image as ImageIcon, X } from 'lucide-react';
import { formatFileSize } from '../lib/format';
import { useStore } from '../store/useStore';

interface MediaCardProps {
  messageId: string;
  type: 'image' | 'video';
  src: string;
  fileName: string;
  fileSize: number;
  isMine: boolean;
  onOpenLightbox?: (url: string) => void;
}

// Keep downloaded blob URLs in memory across re-renders so media doesn't re-download
const downloadedCache = new Map<string, string>();

export const MediaCard: React.FC<MediaCardProps> = ({
  messageId,
  type,
  src,
  fileName,
  fileSize,
  isMine,
  onOpenLightbox,
}) => {
  const { lang, autoDownloadPhotos, autoDownloadVideos } = useStore();
  const isFa = lang === 'fa';

  const shouldAutoLoad =
    isMine ||
    downloadedCache.has(messageId) ||
    (type === 'image' && autoDownloadPhotos) ||
    (type === 'video' && autoDownloadVideos);

  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready'>(
    shouldAutoLoad ? 'ready' : 'idle'
  );
  const [blobUrl, setBlobUrl] = useState<string>(downloadedCache.get(messageId) || (shouldAutoLoad ? src : ''));
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(fileSize || 0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (shouldAutoLoad && status === 'idle') {
      setBlobUrl(downloadedCache.get(messageId) || src);
      setStatus('ready');
    }
  }, [shouldAutoLoad]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const startDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (status === 'downloading') {
      abortRef.current?.abort();
      abortRef.current = null;
      setStatus('idle');
      setLoadedBytes(0);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('downloading');
    setLoadedBytes(0);

    try {
      const res = await fetch(src, { signal: controller.signal });
      if (!res.ok) throw new Error('Download failed');

      const headerLen = Number(res.headers.get('content-length') || 0);
      const expected = headerLen || fileSize || 0;
      if (expected > 0) setTotalBytes(expected);

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            setLoadedBytes(received);
          }
        }

        const mime = res.headers.get('content-type') || (type === 'image' ? 'image/jpeg' : 'video/mp4');
        const blob = new Blob(chunks, { type: mime });
        const url = URL.createObjectURL(blob);
        downloadedCache.set(messageId, url);
        setBlobUrl(url);
        setStatus('ready');
      } else {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        downloadedCache.set(messageId, url);
        setBlobUrl(url);
        setStatus('ready');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        // Fallback: open direct URL if streaming failed
        setBlobUrl(src);
        setStatus('ready');
      } else {
        setStatus('idle');
      }
    } finally {
      abortRef.current = null;
    }
  };

  const progress = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : 0;
  const radius = 25;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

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
        onClick={startDownload}
        role="button"
        tabIndex={0}
      >
        {/* Top size & type pill */}
        <div className="tg-media-size-pill" dir="ltr">
          {type === 'video' ? <Film size={12} /> : <ImageIcon size={12} />}
          <span>{sizeText}</span>
        </div>

        {/* Center Telegram Circular Download / Progress Ring */}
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
              />
            </svg>
          )}
          {status === 'downloading' ? <X size={22} color="#fff" /> : <ArrowDown size={24} color="#fff" />}
        </div>

        {/* Bottom label */}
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

  const resolvedUrl = blobUrl || src;

  if (type === 'image') {
    return (
      <div className="tg-media-loaded">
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
        <a
          href={resolvedUrl}
          download={fileName || 'photo.jpg'}
          onClick={(e) => e.stopPropagation()}
          className="tg-media-save-btn"
          title={isFa ? 'ذخیره در دستگاه' : 'Save'}
        >
          <Download size={14} />
          {fileSize > 0 && <span dir="ltr">{formatFileSize(fileSize)}</span>}
        </a>
      </div>
    );
  }

  return (
    <div className="tg-media-loaded">
      <video
        src={resolvedUrl}
        controls
        playsInline
        style={{
          maxWidth: '100%',
          maxHeight: 340,
          borderRadius: 11,
          display: 'block',
          background: '#000',
        }}
      />
      <a
        href={resolvedUrl}
        download={fileName || 'video.mp4'}
        onClick={(e) => e.stopPropagation()}
        className="tg-media-save-btn"
        title={isFa ? 'ذخیره ویدیو' : 'Save video'}
      >
        <Download size={14} />
        {fileSize > 0 && <span dir="ltr">{formatFileSize(fileSize)}</span>}
      </a>
    </div>
  );
};
