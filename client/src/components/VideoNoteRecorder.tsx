import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Send, Square, X } from 'lucide-react';
import { formatDuration } from '../lib/format';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';

interface VideoNoteRecorderProps {
  onSend: (blob: Blob, duration: number) => Promise<void>;
  onClose: () => void;
}

const MAX_SECONDS = 60;

export const VideoNoteRecorder: React.FC<VideoNoteRecorderProps> = ({ onSend, onClose }) => {
  const { lang } = useStore();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string>('');

  const stopStream = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const startCamera = async (mode: 'user' | 'environment') => {
    stopStream();
    setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(t(lang, 'httpsWarning'));
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 480 }, height: { ideal: 480 } },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      beginRecording(stream);
    } catch (err: any) {
      setError(err?.message || t(lang, 'httpsWarning'));
    }
  };

  const beginRecording = (stream: MediaStream) => {
    chunksRef.current = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : 'video/mp4';

    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 900000 });
    recorderRef.current = rec;
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mime });
      setRecordedBlob(blob);
      setRecordedUrl(URL.createObjectURL(blob));
      setRecording(false);
    };

    rec.start(250);
    setRecording(true);
    startTimeRef.current = Date.now();
    setElapsed(0);
    timerRef.current = window.setInterval(() => {
      const secs = (Date.now() - startTimeRef.current) / 1000;
      setElapsed(secs);
      if (secs >= MAX_SECONDS) {
        stopRecording();
      }
    }, 100);
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    stopStream();
  };

  useEffect(() => {
    startCamera(facing);
    return () => {
      stopStream();
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, []);

  const handleFlip = () => {
    if (recording) return;
    const next = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    setRecordedBlob(null);
    startCamera(next);
  };

  const handleSend = async () => {
    if (recording) {
      stopRecording();
      return;
    }
    if (!recordedBlob) return;
    setSending(true);
    try {
      await onSend(recordedBlob, Math.max(1, Math.round(elapsed)));
      onClose();
    } finally {
      setSending(false);
    }
  };

  const radius = 128;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, elapsed / MAX_SECONDS));

  return (
    <div className="modal-backdrop">
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 20,
          maxWidth: 340,
          width: '100%',
        }}
      >
        <div style={{ color: '#fff', fontWeight: 600, fontSize: 16 }}>
          {t(lang, 'recordVideoNote')}
        </div>

        {error ? (
          <div
            style={{
              background: 'var(--bg-modal)',
              padding: 20,
              borderRadius: 16,
              textAlign: 'center',
              color: '#ff6b6b',
              fontSize: 14,
            }}
          >
            {error}
          </div>
        ) : (
          <div style={{ position: 'relative', width: 268, height: 268 }}>
            {recordedBlob ? (
              <video
                src={recordedUrl}
                autoPlay
                loop
                playsInline
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '50%',
                  objectFit: 'cover',
                  background: '#000',
                }}
              />
            ) : (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '50%',
                  objectFit: 'cover',
                  transform: facing === 'user' ? 'scaleX(-1)' : undefined,
                  background: '#000',
                }}
              />
            )}

            <svg
              style={{
                position: 'absolute',
                inset: -6,
                width: 'calc(100% + 12px)',
                height: 'calc(100% + 12px)',
                transform: 'rotate(-90deg)',
                pointerEvents: 'none',
              }}
              viewBox="0 0 280 280"
            >
              <circle cx="140" cy="140" r={radius} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="5" />
              <circle
                cx="140"
                cy="140"
                r={radius}
                fill="none"
                stroke={recording ? '#e53935' : '#3390ec'}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>

            <div
              style={{
                position: 'absolute',
                bottom: 12,
                left: '50%',
                transform: 'translateX(-50%)',
                background: 'rgba(0,0,0,0.65)',
                color: '#fff',
                padding: '3px 12px',
                borderRadius: 12,
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {recording && (
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#e53935',
                    display: 'inline-block',
                  }}
                />
              )}
              {formatDuration(elapsed)} / 1:00
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <button
            type="button"
            className="call-btn"
            onClick={() => {
              stopStream();
              onClose();
            }}
            title={t(lang, 'cancel')}
          >
            <X size={22} />
          </button>

          {!recording && !error && (
            <button type="button" className="call-btn" onClick={handleFlip} title={t(lang, 'switchCamera')}>
              <RefreshCw size={20} />
            </button>
          )}

          {!error && (
            <button
              type="button"
              className="call-btn"
              style={{ background: recording ? '#e53935' : '#3390ec', width: 62, height: 62 }}
              disabled={sending}
              onClick={handleSend}
              title={recording ? t(lang, 'stopAndSend') : t(lang, 'send')}
            >
              {recording ? <Square size={22} fill="#fff" /> : <Send size={24} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
