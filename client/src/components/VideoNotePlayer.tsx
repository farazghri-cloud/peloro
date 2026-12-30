import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Play } from 'lucide-react';
import { formatDuration } from '../lib/format';
import { api } from '../lib/api';
import { MediaE2EInfo, fetchAndDecryptMedia, memoryBlobCache } from '../lib/mediaCrypto';

interface VideoNotePlayerProps {
  src: string;
  duration: number;
  e2e?: MediaE2EInfo;
  messageId?: string;
  isMine?: boolean;
}

export const VideoNotePlayer: React.FC<VideoNotePlayerProps> = ({
  src,
  duration,
  e2e,
  messageId,
  isMine,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    memoryBlobCache.get(src)?.url || (!e2e ? src : '')
  );
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [progress, setProgress] = useState(0);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(duration || 0);

  useEffect(() => {
    if (!src) return;
    if (!e2e) {
      setResolvedSrc(src);
      return;
    }
    const mem = memoryBlobCache.get(src);
    if (mem) {
      setResolvedSrc(mem.url);
      return;
    }
    let cancelled = false;
    fetchAndDecryptMedia(src, e2e)
      .then((entry) => {
        if (cancelled) return;
        setResolvedSrc(entry.url);
        if (!isMine && messageId) {
          api.post(`/api/messages/${messageId}/media-delivered`).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [src, Boolean(e2e)]);

  const handleToggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!playing) {
      v.muted = false;
      setMuted(false);
      v.play().catch(() => {
        v.muted = true;
        setMuted(true);
        v.play().catch(() => {});
      });
      setExpanded(true);
    } else if (muted) {
      v.muted = false;
      setMuted(false);
      setExpanded(true);
    } else {
      v.pause();
      setExpanded(false);
    }
  };

  const radius = 108;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className={`video-note-wrap ${expanded ? 'expanded' : ''}`} onClick={handleToggle}>
      <video
        ref={videoRef}
        src={resolvedSrc}
        playsInline
        muted={muted}
        className="video-note-video"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurrent(0);
          setExpanded(false);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotal(d);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrent(v.currentTime);
          if (v.duration && Number.isFinite(v.duration)) {
            setProgress(v.currentTime / v.duration);
          }
        }}
      />

      <svg className="video-note-ring" viewBox="0 0 228 228">
        <circle
          cx="114"
          cy="114"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="3.5"
        />
        <circle
          cx="114"
          cy="114"
          r={radius}
          fill="none"
          stroke="#3390ec"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>

      {!playing && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0,0,0,0.22)',
            borderRadius: '50%',
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '50%',
              background: 'rgba(0,0,0,0.58)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
            }}
          >
            <Play size={24} fill="#fff" style={{ marginInlineStart: 3 }} />
          </div>
        </div>
      )}

      <div className="video-note-badge">
        {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        <span>{playing ? formatDuration(current) : formatDuration(total)}</span>
      </div>
    </div>
  );
};
