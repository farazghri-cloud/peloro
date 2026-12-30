import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDuration } from '../lib/format';
import { api } from '../lib/api';
import { MediaE2EInfo, fetchAndDecryptMedia, memoryBlobCache } from '../lib/mediaCrypto';

// Ensure only one voice note plays at a time
let activeVoiceAudio: HTMLAudioElement | null = null;

interface VoicePlayerProps {
  src: string;
  duration: number;
  waveform?: number[];
  compact?: boolean;
  e2e?: MediaE2EInfo;
  messageId?: string;
  isMine?: boolean;
}

export const VoicePlayer: React.FC<VoicePlayerProps> = ({
  src,
  duration,
  waveform,
  compact,
  e2e,
  messageId,
  isMine,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    memoryBlobCache.get(src)?.url || (!e2e ? src : '')
  );
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(duration || 0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [loadError, setLoadError] = useState(false);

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
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [src, Boolean(e2e)]);

  const bars = useMemo(() => {
    const targetCount = compact ? 18 : 28;
    if (waveform && waveform.length >= 8) {
      if (waveform.length <= targetCount) return waveform;
      const sampled: number[] = [];
      for (let i = 0; i < targetCount; i++) {
        sampled.push(waveform[Math.floor((i / targetCount) * waveform.length)] || 25);
      }
      return sampled;
    }
    // Deterministic decorative waveform fallback
    const arr: number[] = [];
    let seed = 0;
    for (let i = 0; i < src.length; i++) seed = (seed * 31 + src.charCodeAt(i)) >>> 0;
    for (let i = 0; i < targetCount; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      arr.push(20 + (seed % 80));
    }
    return arr;
  }, [src, waveform, compact]);

  // Reset player cleanly whenever src or duration changes (e.g. voice preview re-recording)
  useEffect(() => {
    setTotal(duration || 0);
    setCurrent(0);
    setPlaying(false);
    setLoadError(false);
  }, [src, duration]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    return () => {
      const a = audioRef.current;
      if (a && activeVoiceAudio === a) {
        activeVoiceAudio = null;
      }
    };
  }, []);

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const a = audioRef.current;
    if (!a) return;

    if (playing) {
      a.pause();
      return;
    }

    if (activeVoiceAudio && activeVoiceAudio !== a) {
      try {
        activeVoiceAudio.pause();
      } catch {
        // ignore
      }
    }
    activeVoiceAudio = a;
    setLoadError(false);

    if (a.ended || (total > 0 && a.currentTime >= total - 0.05)) {
      a.currentTime = 0;
      setCurrent(0);
    }

    try {
      a.playbackRate = speed;
      await a.play();
    } catch {
      // iOS Safari sometimes needs explicit load() before first play on dynamic blobs/URLs
      try {
        a.load();
        a.playbackRate = speed;
        await a.play();
      } catch {
        setLoadError(true);
        setPlaying(false);
      }
    }
  };

  const handleSeek = (e: React.MouseEvent, idx: number) => {
    e.stopPropagation();
    const a = audioRef.current;
    if (!a || !total) return;
    const ratio = (idx + 0.5) / bars.length;
    try {
      a.currentTime = ratio * total;
      setCurrent(a.currentTime);
    } catch {
      // ignore unseekable stream
    }
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeed((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  const progress = total > 0 ? Math.min(1, current / total) : 0;

  return (
    <div className={`voice-player ${compact ? 'compact' : ''}`}>
      <audio
        ref={audioRef}
        src={resolvedSrc}
        preload="metadata"
        playsInline
        onPlay={() => {
          setPlaying(true);
          setLoadError(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
          if (activeVoiceAudio === audioRef.current) activeVoiceAudio = null;
        }}
        onError={() => {
          setPlaying(false);
          setLoadError(true);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotal(d);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotal(d);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
      />

      <button type="button" className="voice-play-btn" onClick={togglePlay}>
        {playing ? (
          <Pause size={compact ? 16 : 19} fill="#fff" />
        ) : (
          <Play size={compact ? 16 : 19} fill="#fff" style={{ marginInlineStart: 2 }} />
        )}
      </button>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="voice-wave">
          {bars.map((v, i) => {
            const pct = (i + 1) / bars.length;
            const played = pct <= progress;
            return (
              <div
                key={i}
                className={`voice-bar ${played ? 'played' : ''}`}
                style={{ height: `${Math.max(18, Math.min(100, v))}%` }}
                onClick={(e) => handleSeek(e, i)}
              />
            );
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
          <span style={{ fontSize: 11.5, color: loadError ? '#ff6b6b' : 'var(--text-secondary)' }}>
            {loadError ? '!' : playing ? formatDuration(current) : formatDuration(total)}
          </span>
          {!compact && (
            <button type="button" className="voice-speed" onClick={cycleSpeed}>
              {speed}x
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
