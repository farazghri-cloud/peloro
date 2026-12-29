import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  FileText,
  Image as ImageIcon,
  MapPin,
  Mic,
  Paperclip,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { Chat } from '../types';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';
import { BUILTIN_STICKERS, EMOJI_CATEGORIES, StickerItem } from '../lib/stickers';
import { formatDuration } from '../lib/format';
import { VideoNoteRecorder } from './VideoNoteRecorder';

interface MessageComposerProps {
  chat: Chat;
}

export const MessageComposer: React.FC<MessageComposerProps> = ({ chat }) => {
  const {
    lang,
    replyToMessage,
    editingMessage,
    setReplyTo,
    setEditingMessage,
    setActiveModal,
    showToast,
  } = useStore();

  const [text, setText] = useState('');
  const [recordMode, setRecordMode] = useState<'voice' | 'video'>('voice');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [pickerTab, setPickerTab] = useState<'emoji' | 'stickers'>('emoji');
  const [emojiCatIdx, setEmojiCatIdx] = useState(0);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showVideoNoteModal, setShowVideoNoteModal] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Voice recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [liveBars, setLiveBars] = useState<number[]>(Array(20).fill(18));

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const emojiPickerRef = useRef<HTMLDivElement | null>(null);
  const emojiBtnRef = useRef<HTMLButtonElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceWaveformRef = useRef<number[]>([]);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceStartRef = useRef<number>(0);
  const analyserIntervalRef = useRef<number | null>(null);

  const canPost = chat.type !== 'channel' || chat.myRole === 'owner' || chat.myRole === 'admin';

  useEffect(() => {
    if (editingMessage) {
      setText(editingMessage.content);
      textareaRef.current?.focus();
    }
  }, [editingMessage]);

  useEffect(() => {
    setText('');
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
  }, [chat.id]);

  // Close emoji/sticker picker on outside tap/click or Escape
  useEffect(() => {
    if (!showEmojiPicker) return;
    const handleOutside = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (emojiPickerRef.current?.contains(target)) return;
      if (emojiBtnRef.current?.contains(target)) return;
      setShowEmojiPicker(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowEmojiPicker(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showEmojiPicker]);

  const emitActivity = (activity: 'typing' | 'recording_voice' | 'recording_video' | 'idle') => {
    getSocket()?.emit('chat:activity', { chatId: chat.id, activity });
  };

  const handleTextChange = (val: string) => {
    setText(val);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(140, textareaRef.current.scrollHeight)}px`;
    }
    if (!val.trim()) {
      lastTypingEmitRef.current = 0;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      emitActivity('idle');
      return;
    }
    const now = Date.now();
    if (now - lastTypingEmitRef.current > 1200) {
      lastTypingEmitRef.current = now;
      emitActivity('typing');
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      lastTypingEmitRef.current = 0;
      emitActivity('idle');
    }, 2600);
  };

  const sendTextMessage = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    if (editingMessage) {
      try {
        await api.patch(`/api/messages/${editingMessage.id}`, { content: trimmed });
        setEditingMessage(null);
        setText('');
      } catch (e: any) {
        showToast(e.message);
      }
      return;
    }

    setText('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    emitActivity('idle');
    sounds.playSendClick();

    try {
      await api.post(`/api/chats/${chat.id}/messages`, {
        type: 'text',
        content: trimmed,
        replyToId: replyToMessage?.id || '',
      });
      setReplyTo(null);
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const handleFileUpload = async (file: File, forceFile = false) => {
    setUploading(true);
    setShowAttachMenu(false);
    try {
      const uploaded = await api.upload(file, file.name);
      let type: string = 'file';
      if (!forceFile) {
        const lower = (file.name || '').toLowerCase();
        if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|heic|heif)$/.test(lower)) type = 'image';
        else if (file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/.test(lower)) type = 'video';
        else if (file.type.startsWith('audio/') || /\.(mp3|m4a|ogg|wav|aac)$/.test(lower)) type = 'audio';
      }
      await api.post(`/api/chats/${chat.id}/messages`, {
        type,
        content: text.trim(),
        mediaUrl: uploaded.url,
        mediaName: uploaded.name,
        mediaSize: uploaded.size,
        mediaMime: uploaded.mime,
        replyToId: replyToMessage?.id || '',
      });
      setText('');
      setReplyTo(null);
      sounds.playSendClick();
    } catch (e: any) {
      showToast(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const sendSticker = async (stk: StickerItem) => {
    setShowEmojiPicker(false);
    sounds.playSendClick();
    try {
      await api.post(`/api/chats/${chat.id}/messages`, {
        type: 'sticker',
        content: stk.emoji,
        metadata: stk,
        replyToId: replyToMessage?.id || '',
      });
      setReplyTo(null);
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const sendLocation = () => {
    setShowAttachMenu(false);
    if (!navigator.geolocation) {
      showToast('Geolocation not supported');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await api.post(`/api/chats/${chat.id}/messages`, {
            type: 'location',
            metadata: { lat: pos.coords.latitude, lng: pos.coords.longitude },
            replyToId: replyToMessage?.id || '',
          });
          setReplyTo(null);
        } catch (e: any) {
          showToast(e.message);
        }
      },
      () => showToast('Location permission denied')
    );
  };

  // ---- Voice Recording ----
  const cleanupVoice = () => {
    if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
    if (analyserIntervalRef.current) clearInterval(analyserIntervalRef.current);
    voiceTimerRef.current = null;
    analyserIntervalRef.current = null;
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((tr) => tr.stop());
      voiceStreamRef.current = null;
    }
    emitActivity('idle');
    setIsRecordingVoice(false);
  };

  const startVoiceRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast(t(lang, 'httpsWarning'));
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceWaveformRef.current = [];

      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const rec = new MediaRecorder(stream, { mimeType: mime });
      recorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.start(200);

      // Web Audio Analyser for real-time waveform bars
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyserIntervalRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length;
          const level = Math.max(15, Math.min(100, Math.round((avg / 140) * 100)));
          voiceWaveformRef.current.push(level);
          setLiveBars((prev) => [...prev.slice(1), level]);
        }, 120);
      } catch {
        // fallback waveform
      }

      voiceStartRef.current = Date.now();
      setVoiceSeconds(0);
      setIsRecordingVoice(true);
      emitActivity('recording_voice');
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceSeconds((Date.now() - voiceStartRef.current) / 1000);
      }, 100);
    } catch {
      showToast(t(lang, 'httpsWarning'));
    }
  };

  const cancelVoiceRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    cleanupVoice();
  };

  const stopAndSendVoice = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') {
      cleanupVoice();
      return;
    }
    const duration = Math.max(1, (Date.now() - voiceStartRef.current) / 1000);
    const rawWave = voiceWaveformRef.current;
    // Downsample waveform to 28 bars
    const sampled: number[] = [];
    for (let i = 0; i < 28; i++) {
      const idx = Math.floor((i / 28) * rawWave.length);
      sampled.push(rawWave[idx] || 25);
    }

    rec.onstop = async () => {
      const blob = new Blob(voiceChunksRef.current, { type: rec.mimeType || 'audio/webm' });
      cleanupVoice();
      if (blob.size < 200) return;
      setUploading(true);
      try {
        const ext = blob.type.includes('mp4') ? 'm4a' : 'webm';
        const uploaded = await api.upload(blob, `voice-${Date.now()}.${ext}`);
        await api.post(`/api/chats/${chat.id}/messages`, {
          type: 'voice',
          mediaUrl: uploaded.url,
          mediaName: uploaded.name,
          mediaSize: uploaded.size,
          mediaMime: uploaded.mime,
          mediaDuration: duration,
          mediaWaveform: sampled,
          replyToId: replyToMessage?.id || '',
        });
        setReplyTo(null);
        sounds.playSendClick();
      } catch (e: any) {
        showToast(e.message || 'Voice upload failed');
      } finally {
        setUploading(false);
      }
    };
    rec.stop();
  };

  const handleSendVideoNote = async (blob: Blob, duration: number) => {
    setUploading(true);
    try {
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      const uploaded = await api.upload(blob, `videonote-${Date.now()}.${ext}`);
      await api.post(`/api/chats/${chat.id}/messages`, {
        type: 'video_note',
        mediaUrl: uploaded.url,
        mediaName: uploaded.name,
        mediaSize: uploaded.size,
        mediaMime: uploaded.mime,
        mediaDuration: duration,
        replyToId: replyToMessage?.id || '',
      });
      setReplyTo(null);
      sounds.playSendClick();
    } catch (e: any) {
      showToast(e.message || 'Video note upload failed');
    } finally {
      setUploading(false);
    }
  };

  if (chat.isDeletedAccount) {
    return (
      <div
        style={{
          padding: '14px 16px calc(14px + env(safe-area-inset-bottom, 0px) * 0.42)',
          textAlign: 'center',
          background: 'var(--bg-header)',
          borderTop: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)',
          fontSize: 13.5,
        }}
      >
        {t(lang, 'accountDeletedChatBanner')}
      </div>
    );
  }

  if (chat.blockedByMe && chat.peer) {
    return (
      <div
        style={{
          padding: '10px 16px calc(10px + env(safe-area-inset-bottom, 0px) * 0.42)',
          textAlign: 'center',
          background: 'var(--bg-header)',
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <button
          type="button"
          className="btn-primary"
          style={{ width: '100%', maxWidth: 360 }}
          onClick={async () => {
            try {
              await api.delete(`/api/users/me/blocked/${chat.peer!.id}`);
              showToast(t(lang, 'unblockUser'));
            } catch (e: any) {
              showToast(e.message);
            }
          }}
        >
          {t(lang, 'unblockUser')}
        </button>
      </div>
    );
  }

  if (!canPost) {
    return (
      <div
        style={{
          padding: '14px 16px',
          textAlign: 'center',
          background: 'var(--bg-header)',
          borderTop: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)',
          fontSize: 13.5,
        }}
      >
        {t(lang, 'channelReadOnly')}
      </div>
    );
  }

  return (
    <div className="composer-wrap">
      <div className="composer-inner">
        {/* Emoji & Sticker Picker */}
        {showEmojiPicker && (
          <div
            ref={emojiPickerRef}
            style={{
              position: 'absolute',
              bottom: 'calc(100% + 10px)',
              insetInlineStart: 0,
              width: 340,
              maxWidth: '92vw',
              height: 340,
              background: 'var(--bg-modal)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 16,
              boxShadow: 'var(--shadow)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              zIndex: 50,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--border-subtle)' }}>
              <button
                style={{
                  flex: 1,
                  padding: 10,
                  fontWeight: 600,
                  fontSize: 13.5,
                  color: pickerTab === 'emoji' ? 'var(--accent-bright)' : 'var(--text-secondary)',
                  borderBottom: pickerTab === 'emoji' ? '2px solid var(--accent-bright)' : 'none',
                }}
                onClick={() => setPickerTab('emoji')}
              >
                😊 Emoji
              </button>
              <button
                style={{
                  flex: 1,
                  padding: 10,
                  fontWeight: 600,
                  fontSize: 13.5,
                  color: pickerTab === 'stickers' ? 'var(--accent-bright)' : 'var(--text-secondary)',
                  borderBottom: pickerTab === 'stickers' ? '2px solid var(--accent-bright)' : 'none',
                }}
                onClick={() => setPickerTab('stickers')}
              >
                ✨ {t(lang, 'sticker')}
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 34, height: 34, marginInlineEnd: 4 }}
                onClick={() => setShowEmojiPicker(false)}
                title={t(lang, 'cancel')}
              >
                <X size={17} />
              </button>
            </div>

            {pickerTab === 'emoji' ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-around', padding: '6px 8px', borderBottom: '1px solid var(--border-subtle)' }}>
                  {EMOJI_CATEGORIES.map((c, idx) => (
                    <button
                      key={c.name}
                      onClick={() => setEmojiCatIdx(idx)}
                      style={{
                        fontSize: 18,
                        padding: '3px 8px',
                        borderRadius: 8,
                        background: emojiCatIdx === idx ? 'var(--bg-hover)' : 'transparent',
                      }}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
                <div
                  style={{
                    flex: 1,
                    overflowY: 'auto',
                    padding: 10,
                    display: 'grid',
                    gridTemplateColumns: 'repeat(8, 1fr)',
                    gap: 4,
                  }}
                >
                  {EMOJI_CATEGORIES[emojiCatIdx].emojis.map((em) => (
                    <button
                      key={em}
                      onClick={() => setText((prev) => prev + em)}
                      style={{ fontSize: 22, padding: 4, borderRadius: 8 }}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: 12,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: 10,
                }}
              >
                {BUILTIN_STICKERS.map((stk) => (
                  <button
                    key={stk.id}
                    onClick={() => sendSticker(stk)}
                    style={{
                      background: stk.bg,
                      borderRadius: 16,
                      padding: '12px 6px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                      transition: 'transform 0.12s',
                    }}
                  >
                    <span style={{ fontSize: 34 }}>{stk.emoji}</span>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: stk.accent }}>{stk.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Attach Popover */}
        {showAttachMenu && (
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 49 }} onClick={() => setShowAttachMenu(false)} />
            <div
              className="popover-menu"
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 10px)',
                insetInlineEnd: 64,
                zIndex: 50,
              }}
            >
              <button className="popover-item" onClick={() => mediaInputRef.current?.click()}>
                <ImageIcon size={17} color="#3390ec" />
                {t(lang, 'photoOrVideo')}
              </button>
              <button className="popover-item" onClick={() => fileInputRef.current?.click()}>
                <FileText size={17} color="#a695e7" />
                {t(lang, 'document')}
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setShowAttachMenu(false);
                  setActiveModal('poll');
                }}
              >
                <BarChart3 size={17} color="#faa774" />
                {t(lang, 'poll')}
              </button>
              <button className="popover-item" onClick={sendLocation}>
                <MapPin size={17} color="#4dcd5e" />
                {t(lang, 'sendLocation')}
              </button>
            </div>
          </>
        )}

        {/* Reply / Edit Preview Banner */}
        {(replyToMessage || editingMessage) && (
          <div
            style={{
              background: 'var(--bg-input)',
              borderRadius: '14px 14px 0 0',
              padding: '8px 14px',
              marginBottom: -8,
              paddingBottom: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              border: '1px solid var(--border-subtle)',
              borderBottom: 'none',
            }}
          >
            <div style={{ borderInlineStart: '3px solid var(--accent-bright)', paddingInlineStart: 10, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--accent-bright)' }}>
                {editingMessage
                  ? t(lang, 'edit')
                  : `${t(lang, 'reply')} — ${replyToMessage?.sender?.displayName || 'Peloro'}`}
              </div>
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: 420,
                }}
              >
                {(editingMessage || replyToMessage)?.content || (editingMessage || replyToMessage)?.type}
              </div>
            </div>
            <button
              className="icon-btn"
              onClick={() => {
                setReplyTo(null);
                setEditingMessage(null);
                setText('');
              }}
            >
              <X size={18} />
            </button>
          </div>
        )}

        {/* Hidden File Inputs */}
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*,video/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFileUpload(f, false);
            e.target.value = '';
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFileUpload(f, true);
            e.target.value = '';
          }}
        />

        {/* Composer Row */}
        <div className="composer-bar">
          {isRecordingVoice ? (
            <div
              className="composer-box"
              style={{
                alignItems: 'center',
                padding: '8px 14px',
                justifyContent: 'space-between',
                height: 48,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: '#e53935',
                    animation: 'pulseRing 1.2s infinite',
                  }}
                />
                <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {formatDuration(voiceSeconds)}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 26 }}>
                {liveBars.map((h, i) => (
                  <div
                    key={i}
                    style={{
                      width: 3,
                      height: `${Math.max(15, h)}%`,
                      background: 'var(--accent-bright)',
                      borderRadius: 2,
                      transition: 'height 0.1s',
                    }}
                  />
                ))}
              </div>

              <button className="icon-btn" style={{ color: 'var(--danger)' }} onClick={cancelVoiceRecording} title={t(lang, 'cancel')}>
                <Trash2 size={19} />
              </button>
            </div>
          ) : (
            <div className="composer-box">
              <button
                ref={emojiBtnRef}
                type="button"
                className={`icon-btn ${showEmojiPicker ? 'accent' : ''}`}
                onClick={() => {
                  setShowEmojiPicker((v) => !v);
                  setShowAttachMenu(false);
                }}
                title="Emoji & Stickers"
              >
                <Smile size={22} />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                className="composer-textarea"
                placeholder={uploading ? '...' : t(lang, 'writeMessage')}
                value={text}
                onFocus={() => setShowEmojiPicker(false)}
                onChange={(e) => handleTextChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendTextMessage();
                  }
                }}
              />

              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setShowAttachMenu((v) => !v);
                  setShowEmojiPicker(false);
                }}
                title="Attach"
              >
                <Paperclip size={21} />
              </button>

              {/* Telegram-style toggle between Voice Mic and Circular Video Note */}
              {!text.trim() && !editingMessage && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setRecordMode((m) => (m === 'voice' ? 'video' : 'voice'))}
                  title={recordMode === 'voice' ? t(lang, 'recordVideoNote') : t(lang, 'voiceMessage')}
                >
                  {recordMode === 'voice' ? <Camera size={20} /> : <Mic size={20} />}
                </button>
              )}
            </div>
          )}

          {/* Primary Action Circle Button */}
          {isRecordingVoice ? (
            <button type="button" className="composer-action-btn recording" onClick={stopAndSendVoice} title={t(lang, 'send')}>
              <Send size={21} />
            </button>
          ) : text.trim() || editingMessage ? (
            <button type="button" className="composer-action-btn" onClick={sendTextMessage} title={t(lang, 'send')}>
              <Send size={21} />
            </button>
          ) : recordMode === 'voice' ? (
            <button
              type="button"
              className="composer-action-btn"
              onClick={startVoiceRecording}
              title={t(lang, 'voiceMessage')}
            >
              <Mic size={22} />
            </button>
          ) : (
            <button
              type="button"
              className="composer-action-btn"
              onClick={() => {
                emitActivity('recording_video');
                setShowVideoNoteModal(true);
              }}
              title={t(lang, 'recordVideoNote')}
            >
              <Camera size={22} />
            </button>
          )}
        </div>
      </div>

      {showVideoNoteModal && (
        <VideoNoteRecorder
          onSend={handleSendVideoNote}
          onClose={() => {
            emitActivity('idle');
            setShowVideoNoteModal(false);
          }}
        />
      )}
    </div>
  );
};
