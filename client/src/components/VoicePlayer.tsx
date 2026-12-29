import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDuration } from '../lib/format';

interface VoicePlayerProps {
  src: string;
  duration: number;
  waveform?: number[];
}

export const VoicePlayer: React.FC<VoicePlayerProps> = ({ src, duration, waveform }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(duration || 0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);

  const bars = useMemo(() => {
    if (waveform && waveform.length >= 12) return waveform.slice(0, 32);
    // Deterministic decorative waveform fallback
    const arr: number[] = [];
    let seed = 0;
    for (let i = 0; i < src.length; i++) seed = (seed * 31 + src.charCodeAt(i)) >>> 0;
    for (let i = 0; i < 28; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      arr.push(20 + (seed % 80));
    }
    return arr;
  }, [src, waveform]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.playbackRate = speed;
  }, [speed]);

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
    } else {
      a.play().catch(() => {});
    }
  };

  const handleSeek = (idx: number) => {
    const a = audioRef.current;
    if (!a || !total) return;
    const ratio = (idx + 0.5) / bars.length;
    a.currentTime = ratio * total;
    setCurrent(a.currentTime);
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeed((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  const progress = total > 0 ? current / total : 0;

  return (
    <div className="voice-player">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotal(d);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
      />

      <button type="button" className="voice-play-btn" onClick={togglePlay}>
        {playing ? <Pause size={19} fill="#fff" /> : <Play size={19} fill="#fff" style={{ marginInlineStart: 2 }} />}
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
                onClick={() => handleSeek(i)}
              />
            );
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 3 }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            {playing ? formatDuration(current) : formatDuration(total)}
          </span>
          <button type="button" className="voice-speed" onClick={cycleSpeed}>
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
};
