import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  FileText,
  Flame,
  Image as ImageIcon,
  MapPin,
  Mic,
  Paperclip,
  Pause,
  Play,
  Plus,
  Send,
  Smile,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Chat, CustomSticker, MessageEffectType } from '../types';
import { EFFECT_OPTIONS } from './MessageEffectsOverlay';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { uploadEncryptedMedia } from '../lib/mediaCrypto';
import { getSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';
import { BUILTIN_STICKERS, EMOJI_CATEGORIES, StickerItem } from '../lib/stickers';
import { formatDuration, formatFileSize } from '../lib/format';
import { VideoNoteRecorder } from './VideoNoteRecorder';
import { VoicePlayer } from './VoicePlayer';

interface PendingMediaItem {
  file: File;
  previewUrl: string;
  kind: 'image' | 'video' | 'audio' | 'file';
}

interface MessageComposerProps {
  chat: Chat;
}

export const MessageComposer: React.FC<MessageComposerProps> = ({ chat }) => {
  const {
    user,
    lang,
    replyToMessage,
    editingMessage,
    draftsByChat,
    setDraft,
    setReplyTo,
    setEditingMessage,
    setActiveModal,
    showToast,
  } = useStore();

  const [text, setText] = useState(draftsByChat[chat.id] || '');
  const [recordMode, setRecordMode] = useState<'voice' | 'video'>('voice');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [pickerTab, setPickerTab] = useState<'emoji' | 'stickers'>('emoji');
  const [emojiCatIdx, setEmojiCatIdx] = useState(0);
  const [customStickers, setCustomStickers] = useState<CustomSticker[]>([]);
  const [uploadingSticker, setUploadingSticker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showEffectPicker, setShowEffectPicker] = useState(false);
  const [selectedEffect, setSelectedEffect] = useState<MessageEffectType | null>(null);
  const [showVideoNoteModal, setShowVideoNoteModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [slowWaitSec, setSlowWaitSec] = useState(0);

  // Media Preview Modal state (multi-file + caption + View-Once toggle)
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [mediaCaption, setMediaCaption] = useState('');
  const [viewOnce, setViewOnce] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');

  // Pro Voice recording state (Pause / Resume + Listen-before-send Preview)
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voicePaused, setVoicePaused] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [liveBars, setLiveBars] = useState<number[]>(Array(20).fill(18));
  const [voicePreview, setVoicePreview] = useState<{
    blob: Blob;
    url: string;
    duration: number;
    waveform: number[];
  } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const emojiPickerRef = useRef<HTMLDivElement | null>(null);
  const emojiBtnRef = useRef<HTMLButtonElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stickerInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceWaveformRef = useRef<number[]>([]);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceElapsedMsRef = useRef<number>(0);
  const voiceSegmentStartRef = useRef<number>(0);
  const voicePausedRef = useRef<boolean>(false);
  const analyserIntervalRef = useRef<number | null>(null);

  const canPost = chat.type !== 'channel' || chat.myRole === 'owner' || chat.myRole === 'admin';

  useEffect(() => {
    if (editingMessage) {
      setText(editingMessage.content);
      textareaRef.current?.focus();
    }
  }, [editingMessage]);

  useEffect(() => {
    if (replyToMessage) {
      textareaRef.current?.focus();
    }
  }, [replyToMessage]);

  // Restore saved draft for this chat whenever switching chats
  useEffect(() => {
    setSlowWaitSec(0);
    const saved = useStore.getState().draftsByChat[chat.id] || '';
    setText(saved);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.onstop = null;
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    cleanupVoice();
    setVoicePreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, [chat.id]);

  // Slow Mode countdown tick
  useEffect(() => {
    if (slowWaitSec <= 0) return;
    const timer = window.setInterval(() => {
      setSlowWaitSec((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [slowWaitSec > 0]);

  const triggerSlowModeCooldown = () => {
    if (chat.type === 'group' && (chat.slowModeSeconds || 0) > 0 && chat.myRole === 'member') {
      setSlowWaitSec(chat.slowModeSeconds || 0);
    }
  };

  // Ensure mic & AudioContext always release if composer unmounts
  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.onstop = null;
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupVoice();
    };
  }, []);

  // Fetch custom stickers when Stickers tab opens
  useEffect(() => {
    if (!showEmojiPicker || pickerTab !== 'stickers') return;
    api
      .get<{ stickers: CustomSticker[] }>('/api/stickers')
      .then((res) => setCustomStickers(res.stickers || []))
      .catch(() => {});
  }, [showEmojiPicker, pickerTab]);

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
    if (!editingMessage) {
      setDraft(chat.id, val);
    }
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
    setDraft(chat.id, '');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    emitActivity('idle');
    sounds.playSendClick();

    const effectToSend = selectedEffect;
    setSelectedEffect(null);
    setShowEffectPicker(false);

    try {
      await api.post(`/api/chats/${chat.id}/messages`, {
        type: 'text',
        content: trimmed,
        metadata: effectToSend ? { effect: effectToSend } : {},
        replyToId: replyToMessage?.id || '',
      });
      setReplyTo(null);
      triggerSlowModeCooldown();
    } catch (e: any) {
      const m = String(e.message || '').match(/Wait (\d+)s/i);
      if (m) setSlowWaitSec(Number(m[1]));
      showToast(e.message);
    }
  };

  const detectKind = (file: File, forceFile = false): PendingMediaItem['kind'] => {
    if (forceFile) return 'file';
    const lower = (file.name || '').toLowerCase();
    if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|heic|heif)$/.test(lower)) return 'image';
    if (file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/.test(lower)) return 'video';
    if (file.type.startsWith('audio/') || /\.(mp3|m4a|ogg|wav|aac)$/.test(lower)) return 'audio';
    return 'file';
  };

  const openMediaPreview = (files: FileList | File[], forceFile = false) => {
    setShowAttachMenu(false);
    const list = Array.from(files || []).slice(0, 10);
    if (list.length === 0) return;
    const items: PendingMediaItem[] = list.map((file) => {
      const kind = detectKind(file, forceFile);
      const previewUrl = kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : '';
      return { file, previewUrl, kind };
    });
    setPendingMedia((prev) => [...prev, ...items].slice(0, 10));
    if (!mediaCaption && text.trim()) {
      setMediaCaption(text.trim());
    }
  };

  const closeMediaPreview = () => {
    pendingMedia.forEach((it) => {
      if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
    });
    setPendingMedia([]);
    setMediaCaption('');
    setViewOnce(false);
    setUploadProgressText('');
  };

  const removePendingItem = (idx: number) => {
    setPendingMedia((prev) => {
      const item = prev[idx];
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) {
        setMediaCaption('');
        setViewOnce(false);
      }
      return next;
    });
  };

  const sendPendingMedia = async () => {
    if (pendingMedia.length === 0) return;
    setUploading(true);
    try {
      const total = pendingMedia.length;
      for (let i = 0; i < total; i++) {
        const item = pendingMedia[i];
        setUploadProgressText(
          lang === 'fa' ? `در حال ارسال ${i + 1} از ${total}...` : `Sending ${i + 1} of ${total}...`
        );
        const isLast = i === total - 1;
        const canBeViewOnce = viewOnce && (item.kind === 'image' || item.kind === 'video');
        const uploaded = await uploadEncryptedMedia(item.file, item.file.name, {
          skipLocalCache: canBeViewOnce,
        });
        const meta: Record<string, any> = {};
        if (canBeViewOnce) meta.viewOnce = true;
        if (uploaded.e2e) meta.e2e = uploaded.e2e;
        await api.post(`/api/chats/${chat.id}/messages`, {
          type: item.kind,
          content: isLast ? mediaCaption.trim() : '',
          mediaUrl: uploaded.url,
          mediaName: uploaded.name,
          mediaSize: uploaded.size,
          mediaMime: uploaded.mime,
          metadata: meta,
          replyToId: i === 0 ? replyToMessage?.id || '' : '',
        });
      }
      setText('');
      setDraft(chat.id, '');
      setReplyTo(null);
      sounds.playSendClick();
      closeMediaPreview();
    } catch (e: any) {
      showToast(e.message || 'Upload failed');
    } finally {
      setUploading(false);
      setUploadProgressText('');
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

  const sendCustomSticker = async (stk: CustomSticker) => {
    setShowEmojiPicker(false);
    sounds.playSendClick();
    try {
      await api.post(`/api/chats/${chat.id}/messages`, {
        type: 'sticker',
        content: stk.emoji || '✨',
        mediaUrl: stk.imageUrl,
        metadata: {
          custom: true,
          id: stk.id,
          imageUrl: stk.imageUrl,
          emoji: stk.emoji || '✨',
          label: stk.label || '',
        },
        replyToId: replyToMessage?.id || '',
      });
      setReplyTo(null);
    } catch (e: any) {
      showToast(e.message);
    }
  };

  const handleUploadCustomSticker = async (file: File) => {
    setUploadingSticker(true);
    try {
      const up = await api.upload(file, file.name);
      const { sticker } = await api.post<{ sticker: CustomSticker }>('/api/stickers', {
        imageUrl: up.url,
        emoji: '✨',
      });
      setCustomStickers((prev) => [sticker, ...prev]);
      showToast(t(lang, 'addSticker'));
    } catch (e: any) {
      showToast(e.message || 'Upload failed');
    } finally {
      setUploadingSticker(false);
    }
  };

  const handleDeleteCustomSticker = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await api.delete(`/api/stickers/${id}`);
      setCustomStickers((prev) => prev.filter((s) => s.id !== id));
    } catch (err: any) {
      showToast(err.message);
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

  // ---- Pro Voice Recording (Pause/Resume + Preview before sending) ----
  const cleanupVoice = () => {
    if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
    if (analyserIntervalRef.current) clearInterval(analyserIntervalRef.current);
    voiceTimerRef.current = null;
    analyserIntervalRef.current = null;
    voicePausedRef.current = false;
    if (voiceAudioCtxRef.current) {
      voiceAudioCtxRef.current.close().catch(() => {});
      voiceAudioCtxRef.current = null;
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((tr) => tr.stop());
      voiceStreamRef.current = null;
    }
    recorderRef.current = null;
    emitActivity('idle');
    setIsRecordingVoice(false);
    setVoicePaused(false);
  };

  const discardVoicePreview = () => {
    if (voicePreview?.url) URL.revokeObjectURL(voicePreview.url);
    setVoicePreview(null);
  };

  const getCurrentVoiceDurationSec = () => {
    const runningMs = voicePausedRef.current ? 0 : Date.now() - voiceSegmentStartRef.current;
    return Math.max(0, (voiceElapsedMsRef.current + runningMs) / 1000);
  };

  const downsampleWaveform = (rawWave: number[]): number[] => {
    const sampled: number[] = [];
    for (let i = 0; i < 28; i++) {
      const idx = Math.floor((i / 28) * rawWave.length);
      sampled.push(rawWave[idx] || 25);
    }
    return sampled;
  };

  const pickBestAudioMime = (): string => {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    // Prefer AAC in MP4 first so voices play natively across iPhone Safari, Android & Desktop Chrome!
    const candidates = [
      'audio/mp4;codecs=mp4a.40.2',
      'audio/mp4',
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
    ];
    for (const c of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(c)) return c;
      } catch {
        // ignore
      }
    }
    return '';
  };

  const startVoiceRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        showToast(t(lang, 'httpsWarning'));
        return;
      }
      discardVoicePreview();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceWaveformRef.current = [];
      voiceElapsedMsRef.current = 0;
      voicePausedRef.current = false;

      const mime = pickBestAudioMime();
      let rec: MediaRecorder;
      try {
        rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      } catch {
        rec = new MediaRecorder(stream);
      }
      recorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };

      // Do NOT pass tiny timeslice to rec.start() — iOS Safari produces corrupt fragmented MP4 chunks with timeslice!
      rec.start();

      // Web Audio Analyser for real-time waveform bars (closed cleanly in cleanupVoice to avoid iOS AudioContext limit!)
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          voiceAudioCtxRef.current = ctx;
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          analyserIntervalRef.current = window.setInterval(() => {
            if (voicePausedRef.current) return;
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / data.length;
            const level = Math.max(15, Math.min(100, Math.round((avg / 140) * 100)));
            voiceWaveformRef.current.push(level);
            setLiveBars((prev) => [...prev.slice(1), level]);
          }, 120);
        }
      } catch {
        // fallback waveform
      }

      voiceSegmentStartRef.current = Date.now();
      setVoiceSeconds(0);
      setVoicePaused(false);
      setIsRecordingVoice(true);
      emitActivity('recording_voice');
      voiceTimerRef.current = window.setInterval(() => {
        if (!voicePausedRef.current) {
          setVoiceSeconds(getCurrentVoiceDurationSec());
        }
      }, 100);
    } catch {
      cleanupVoice();
      showToast(t(lang, 'httpsWarning'));
    }
  };

  const togglePauseVoice = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    try {
      if (rec.state === 'recording' && typeof rec.pause === 'function') {
        rec.pause();
        voiceElapsedMsRef.current += Date.now() - voiceSegmentStartRef.current;
        voicePausedRef.current = true;
        setVoicePaused(true);
        emitActivity('idle');
      } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
        rec.resume();
        voiceSegmentStartRef.current = Date.now();
        voicePausedRef.current = false;
        setVoicePaused(false);
        emitActivity('recording_voice');
      }
    } catch {
      // Browser doesn't support pause/resume on this codec
    }
  };

  const cancelVoiceRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.onstop = null;
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    cleanupVoice();
  };

  const uploadAndSendVoiceBlob = async (blob: Blob, duration: number, waveform: number[]) => {
    if (blob.size < 80) return;
    setUploading(true);
    try {
      const mimeLower = (blob.type || '').toLowerCase();
      const ext =
        mimeLower.includes('mp4') || mimeLower.includes('m4a') || mimeLower.includes('aac')
          ? 'm4a'
          : mimeLower.includes('ogg')
            ? 'ogg'
            : mimeLower.includes('wav')
              ? 'wav'
              : 'webm';
      const uploaded = await uploadEncryptedMedia(blob, `voice-${Date.now()}.${ext}`);
      await api.post(`/api/chats/${chat.id}/messages`, {
        type: 'voice',
        mediaUrl: uploaded.url,
        mediaName: uploaded.name,
        mediaSize: uploaded.size,
        mediaMime: uploaded.mime,
        mediaDuration: Math.max(0.5, Number(duration.toFixed(1))),
        mediaWaveform: waveform,
        metadata: uploaded.e2e ? { e2e: uploaded.e2e } : {},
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

  const stopRecorderForResult = (onReady: (blob: Blob, duration: number, waveform: number[]) => void) => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') {
      cleanupVoice();
      return;
    }
    const duration = Math.max(0.5, getCurrentVoiceDurationSec());
    const sampled = downsampleWaveform(voiceWaveformRef.current);
    const chosenMime = rec.mimeType || voiceChunksRef.current[0]?.type || 'audio/mp4';

    rec.onstop = () => {
      const blob = new Blob(voiceChunksRef.current, { type: chosenMime });
      cleanupVoice();
      if (blob.size >= 80) {
        onReady(blob, duration, sampled);
      }
    };
    try {
      rec.stop();
    } catch {
      cleanupVoice();
    }
  };

  const stopAndPreviewVoice = () => {
    stopRecorderForResult((blob, duration, waveform) => {
      const url = URL.createObjectURL(blob);
      setVoicePreview({ blob, url, duration, waveform });
    });
  };

  const sendPreviewedVoice = async () => {
    if (!voicePreview) return;
    const { blob, url, duration, waveform } = voicePreview;
    setVoicePreview(null);
    URL.revokeObjectURL(url);
    await uploadAndSendVoiceBlob(blob, duration, waveform);
  };

  const stopAndSendVoice = () => {
    stopRecorderForResult((blob, duration, waveform) => {
      uploadAndSendVoiceBlob(blob, duration, waveform);
    });
  };

  const handleSendVideoNote = async (blob: Blob, duration: number) => {
    setUploading(true);
    try {
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      const uploaded = await uploadEncryptedMedia(blob, `videonote-${Date.now()}.${ext}`);
      await api.post(`/api/chats/${chat.id}/messages`, {
        type: 'video_note',
        mediaUrl: uploaded.url,
        mediaName: uploaded.name,
        mediaSize: uploaded.size,
        mediaMime: uploaded.mime,
        mediaDuration: duration,
        metadata: uploaded.e2e ? { e2e: uploaded.e2e } : {},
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
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {/* Add Custom Sticker Button + Custom Stickers Grid */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {t(lang, 'customStickers')}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      disabled={uploadingSticker}
                      onClick={() => stickerInputRef.current?.click()}
                    >
                      <Plus size={14} />
                      {uploadingSticker ? '...' : t(lang, 'addSticker')}
                    </button>
                  </div>
                  {customStickers.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                      {customStickers.map((stk) => {
                        const canDelete = user && (stk.creatorId === user.id || user.isAdmin);
                        return (
                          <div
                            key={stk.id}
                            onClick={() => sendCustomSticker(stk)}
                            style={{
                              position: 'relative',
                              background: 'var(--bg-surface)',
                              borderRadius: 14,
                              padding: 6,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              height: 86,
                              cursor: 'pointer',
                              border: '1px solid var(--border-subtle)',
                            }}
                          >
                            <img
                              src={stk.imageUrl}
                              alt=""
                              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 10 }}
                            />
                            {canDelete && (
                              <button
                                type="button"
                                onClick={(e) => handleDeleteCustomSticker(e, stk.id)}
                                style={{
                                  position: 'absolute',
                                  top: 3,
                                  right: 3,
                                  width: 20,
                                  height: 20,
                                  borderRadius: '50%',
                                  background: 'rgba(0,0,0,0.68)',
                                  color: '#fff',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                                title={lang === 'fa' ? 'حذف' : 'Delete'}
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Built-in Stickers */}
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                    {t(lang, 'builtinStickers')}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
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
                </div>
              </div>
            )}
          </div>
        )}

        {/* Message Effects Popover */}
        {showEffectPicker && (
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 49 }} onClick={() => setShowEffectPicker(false)} />
            <div
              className="popover-menu"
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 10px)',
                insetInlineEnd: 60,
                zIndex: 50,
                minWidth: 205,
              }}
            >
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', padding: '4px 10px 6px' }}>
                ✨ {t(lang, 'messageEffect')}
              </div>
              {EFFECT_OPTIONS.map((ef) => (
                <button
                  key={ef.id}
                  type="button"
                  className="popover-item"
                  style={selectedEffect === ef.id ? { background: 'var(--bg-hover)', color: 'var(--accent-bright)' } : undefined}
                  onClick={() => {
                    setSelectedEffect(ef.id);
                    setShowEffectPicker(false);
                  }}
                >
                  <span style={{ fontSize: 18 }}>{ef.icon}</span>
                  <span>{lang === 'fa' ? ef.fa : ef.en}</span>
                </button>
              ))}
              {selectedEffect && (
                <button
                  type="button"
                  className="popover-item danger"
                  onClick={() => {
                    setSelectedEffect(null);
                    setShowEffectPicker(false);
                  }}
                >
                  <X size={15} />
                  {t(lang, 'noEffect')}
                </button>
              )}
            </div>
          </>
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

        {/* Hidden File Inputs (multi-select enabled!) */}
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) openMediaPreview(e.target.files, false);
            e.target.value = '';
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) openMediaPreview(e.target.files, true);
            e.target.value = '';
          }}
        />
        <input
          ref={stickerInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleUploadCustomSticker(f);
            e.target.value = '';
          }}
        />

        {/* Slow Mode Cooldown Indicator */}
        {slowWaitSec > 0 && (
          <div
            style={{
              textAlign: 'center',
              fontSize: 12,
              fontWeight: 600,
              color: '#ffb143',
              background: 'rgba(255, 149, 0, 0.14)',
              border: '1px solid rgba(255, 149, 0, 0.35)',
              borderRadius: 10,
              padding: '4px 10px',
              marginBottom: 6,
            }}
          >
            ⏱ {t(lang, 'slowModeWait')} {slowWaitSec}s
          </div>
        )}

        {/* Composer Row */}
        <div className="composer-bar">
          {voicePreview ? (
            <div
              className="composer-box"
              style={{
                alignItems: 'center',
                padding: '6px 10px',
                justifyContent: 'space-between',
                minHeight: 52,
                gap: 6,
              }}
            >
              <button
                type="button"
                className="icon-btn"
                style={{ color: 'var(--danger)', width: 34, height: 34 }}
                onClick={discardVoicePreview}
                title={t(lang, 'cancel')}
              >
                <Trash2 size={18} />
              </button>
              <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                <VoicePlayer
                  src={voicePreview.url}
                  duration={voicePreview.duration}
                  waveform={voicePreview.waveform}
                  compact
                />
              </div>
            </div>
          ) : isRecordingVoice ? (
            <div
              className="composer-box"
              style={{
                alignItems: 'center',
                padding: '6px 10px',
                justifyContent: 'space-between',
                height: 48,
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: voicePaused ? '#ff9500' : '#e53935',
                    animation: voicePaused ? 'none' : 'pulseRing 1.2s infinite',
                  }}
                />
                <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', fontSize: 13.5 }}>
                  {formatDuration(voiceSeconds)}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 2.5, height: 24, overflow: 'hidden' }}>
                {liveBars.slice(-14).map((h, i) => (
                  <div
                    key={i}
                    style={{
                      width: 3,
                      height: `${Math.max(15, h)}%`,
                      background: voicePaused ? 'var(--text-secondary)' : 'var(--accent-bright)',
                      borderRadius: 2,
                      transition: 'height 0.1s',
                    }}
                  />
                ))}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 34, height: 34 }}
                  onClick={togglePauseVoice}
                  title={voicePaused ? t(lang, 'resume') : t(lang, 'pause')}
                >
                  {voicePaused ? <Play size={17} /> : <Pause size={17} />}
                </button>
                <button
                  type="button"
                  className="icon-btn accent"
                  style={{ width: 34, height: 34 }}
                  onClick={stopAndPreviewVoice}
                  title={t(lang, 'voicePreview')}
                >
                  <Square size={15} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ color: 'var(--danger)', width: 34, height: 34 }}
                  onClick={cancelVoiceRecording}
                  title={t(lang, 'cancel')}
                >
                  <Trash2 size={18} />
                </button>
              </div>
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

              {text.trim() && !editingMessage && (
                <button
                  type="button"
                  className={`icon-btn ${selectedEffect || showEffectPicker ? 'accent' : ''}`}
                  onClick={() => {
                    setShowEffectPicker((v) => !v);
                    setShowAttachMenu(false);
                    setShowEmojiPicker(false);
                  }}
                  title={t(lang, 'messageEffect')}
                >
                  {selectedEffect ? (
                    <span style={{ fontSize: 17 }}>
                      {EFFECT_OPTIONS.find((e) => e.id === selectedEffect)?.icon || '✨'}
                    </span>
                  ) : (
                    <Sparkles size={19} />
                  )}
                </button>
              )}

              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setShowAttachMenu((v) => !v);
                  setShowEmojiPicker(false);
                  setShowEffectPicker(false);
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
          {voicePreview ? (
            <button type="button" className="composer-action-btn" onClick={sendPreviewedVoice} disabled={uploading} title={t(lang, 'send')}>
              <Send size={21} />
            </button>
          ) : isRecordingVoice ? (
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

      {/* Telegram-style Media Preview Modal (Multi-file + Caption + View-Once toggle) */}
      {pendingMedia.length > 0 && (
        <div className="modal-backdrop" onClick={() => !uploading && closeMediaPreview()}>
          <div className="modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>
                {t(lang, 'sendMedia')} ({pendingMedia.length})
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={uploading || pendingMedia.length >= 10}
                  onClick={() => mediaInputRef.current?.click()}
                  title={lang === 'fa' ? 'افزودن فایل بیشتر' : 'Add more'}
                >
                  <Plus size={19} />
                </button>
                <button type="button" className="icon-btn" disabled={uploading} onClick={closeMediaPreview}>
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="modal-body" style={{ gap: 12 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: pendingMedia.length === 1 ? '1fr' : 'repeat(2, 1fr)',
                  gap: 8,
                  maxHeight: 320,
                  overflowY: 'auto',
                }}
              >
                {pendingMedia.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      position: 'relative',
                      borderRadius: 12,
                      overflow: 'hidden',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      minHeight: pendingMedia.length === 1 ? 190 : 120,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {item.kind === 'image' && item.previewUrl ? (
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        style={{
                          width: '100%',
                          maxHeight: pendingMedia.length === 1 ? 280 : 150,
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                    ) : item.kind === 'video' && item.previewUrl ? (
                      <video
                        src={item.previewUrl}
                        controls={pendingMedia.length === 1}
                        muted
                        playsInline
                        style={{
                          width: '100%',
                          maxHeight: pendingMedia.length === 1 ? 260 : 150,
                          objectFit: 'cover',
                          display: 'block',
                          background: '#000',
                        }}
                      />
                    ) : (
                      <div style={{ padding: 14, textAlign: 'center', fontSize: 12.5 }}>
                        <FileText size={28} color="var(--accent-bright)" style={{ marginBottom: 6 }} />
                        <div style={{ fontWeight: 600, wordBreak: 'break-all' }}>{item.file.name}</div>
                      </div>
                    )}

                    <span
                      dir="ltr"
                      style={{
                        position: 'absolute',
                        bottom: 6,
                        left: 6,
                        background: 'rgba(0,0,0,0.65)',
                        color: '#fff',
                        fontSize: 11,
                        padding: '2px 7px',
                        borderRadius: 8,
                      }}
                    >
                      {formatFileSize(item.file.size)}
                    </span>

                    {!uploading && (
                      <button
                        type="button"
                        onClick={() => removePendingItem(idx)}
                        style={{
                          position: 'absolute',
                          top: 6,
                          right: 6,
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          background: 'rgba(0,0,0,0.68)',
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* View-Once toggle (for photos/videos) */}
              {pendingMedia.some((i) => i.kind === 'image' || i.kind === 'video') && (
                <button
                  type="button"
                  onClick={() => setViewOnce((v) => !v)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '9px 12px',
                    borderRadius: 11,
                    background: viewOnce ? 'rgba(255, 149, 0, 0.16)' : 'var(--bg-surface)',
                    border: viewOnce ? '1.5px solid #ff9500' : '1px solid var(--border-subtle)',
                    fontSize: 13.5,
                    fontWeight: 600,
                    color: viewOnce ? '#ffb143' : 'var(--text-primary)',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Flame size={17} color={viewOnce ? '#ff9500' : 'var(--text-secondary)'} />
                    {t(lang, 'viewOnce')}
                  </span>
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      border: `2px solid ${viewOnce ? '#ff9500' : 'var(--text-secondary)'}`,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    1
                  </span>
                </button>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  className="field-input"
                  placeholder={t(lang, 'addCaption')}
                  value={mediaCaption}
                  onChange={(e) => setMediaCaption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !uploading) {
                      e.preventDefault();
                      sendPendingMedia();
                    }
                  }}
                  disabled={uploading}
                />
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 42, padding: '0 18px', flexShrink: 0 }}
                  disabled={uploading}
                  onClick={sendPendingMedia}
                >
                  <Send size={17} />
                  {uploading ? uploadProgressText || '...' : t(lang, 'send')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
