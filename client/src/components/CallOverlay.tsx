import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  Volume1,
  Volume2,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { connectSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';
import { formatDuration } from '../lib/format';
import { clearPreAcquiredMedia, consumePreAcquiredCallMedia, startPreAcquireCallMedia } from '../lib/callMedia';
import { Avatar } from './Avatar';

export const CallOverlay: React.FC = () => {
  const { user, activeCall, patchActiveCall, setActiveCall, lang, showToast } = useStore();

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localStreamPromiseRef = useRef<Promise<{ stream: MediaStream; withVideo: boolean }> | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const iceRestartedRef = useRef<boolean>(false);
  const facingModeRef = useRef<'user' | 'environment'>('user');

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const [audioMuted, setAudioMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const attachStreamsToElements = () => {
    const localStream = screenStreamRef.current || localStreamRef.current;
    if (localVideoRef.current && localStream) {
      if (localVideoRef.current.srcObject !== localStream) {
        localVideoRef.current.srcObject = localStream;
      }
      localVideoRef.current.play().catch(() => {});
    }

    const remoteStream = remoteStreamRef.current;
    if (remoteAudioRef.current && remoteStream) {
      if (remoteAudioRef.current.srcObject !== remoteStream) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
      remoteAudioRef.current
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
    if (remoteVideoRef.current && remoteStream) {
      if (remoteVideoRef.current.srcObject !== remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      remoteVideoRef.current.play().catch(() => {});
    }
  };

  const cleanupMedia = () => {
    sounds.stopRingtone();
    clearPreAcquiredMedia(true);
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = null;
    }
    localStreamPromiseRef.current = null;
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((tr) => tr.stop());
      remoteStreamRef.current = null;
    }
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;

    pendingIceRef.current = [];
    iceRestartedRef.current = false;
    facingModeRef.current = 'user';
    setAudioMuted(false);
    setSpeakerOn(false);
    setVideoEnabled(false);
    setScreenSharing(false);
    setRemoteHasVideo(false);
    setRemoteMuted(false);
    setAudioBlocked(false);
    setElapsed(0);
  };

  // Guarantee media cleanup whenever activeCall clears (including call:error or logout) or on unmount
  useEffect(() => {
    if (!activeCall) {
      cleanupMedia();
    } else {
      // Default to speaker ON for video calls, earpiece (OFF) for voice calls (like Telegram)
      const defaultSpeaker = activeCall.callType === 'video';
      setSpeakerOn(defaultSpeaker);
      applyAudioRoute(defaultSpeaker, false).catch(() => {});
    }
  }, [Boolean(activeCall), activeCall?.callType]);

  useEffect(() => {
    return () => cleanupMedia();
  }, []);

  const ensureLocalStream = (withVideo: boolean): Promise<{ stream: MediaStream; withVideo: boolean }> => {
    if (localStreamRef.current && localStreamRef.current.getTracks().some((t) => t.readyState === 'live')) {
      return Promise.resolve({
        stream: localStreamRef.current,
        withVideo: localStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled),
      });
    }
    if (localStreamPromiseRef.current) {
      return localStreamPromiseRef.current;
    }
    const p = consumePreAcquiredCallMedia(withVideo)
      .then((res) => {
        if (!useStore.getState().activeCall) {
          res.stream.getTracks().forEach((tr) => tr.stop());
          throw new Error('Call ended');
        }
        localStreamRef.current = res.stream;
        setVideoEnabled(res.withVideo);
        requestAnimationFrame(() => attachStreamsToElements());
        return res;
      })
      .finally(() => {
        if (localStreamPromiseRef.current === p) {
          localStreamPromiseRef.current = null;
        }
      });
    localStreamPromiseRef.current = p;
    return p;
  };

  // Show caller's local video preview immediately while ringing for outgoing video calls
  useEffect(() => {
    if (!activeCall || activeCall.direction !== 'outgoing' || activeCall.status !== 'ringing') return;
    if (localStreamRef.current) return;
    ensureLocalStream(activeCall.callType === 'video').catch(() => {});
  }, [activeCall?.direction, activeCall?.status, activeCall?.callType]);

  const createPeerConnection = async (callId: string, withVideo: boolean) => {
    if (pcRef.current) return pcRef.current;

    // Run ICE server fetch & media acquisition in parallel so getUserMedia stays inside user gesture!
    const icePromise = api
      .get<{ iceServers: RTCIceServer[] }>('/api/calls/ice-servers')
      .then((res) => (res.iceServers?.length ? res.iceServers : null))
      .catch(() => null);

    const [fetchedIce, acquired] = await Promise.all([icePromise, ensureLocalStream(withVideo)]);

    const iceServers: RTCIceServer[] = fetchedIce || [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];

    const stream = acquired.stream;
    const actualVideo = acquired.withVideo;
    localStreamRef.current = stream;

    setVideoEnabled(actualVideo);
    remoteStreamRef.current = new MediaStream();
    iceRestartedRef.current = false;

    const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream!));

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        const curCallId = useStore.getState().activeCall?.callId || callId;
        connectSocket().emit('call:ice-candidate', { callId: curCallId, candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      if (!remoteStreamRef.current) {
        remoteStreamRef.current = new MediaStream();
      }
      const rStream = remoteStreamRef.current;
      const incomingTracks = ev.streams?.[0]?.getTracks()?.length ? ev.streams[0].getTracks() : [ev.track];
      for (const tr of incomingTracks) {
        if (!tr) continue;
        if (!rStream.getTrackById(tr.id)) {
          rStream.addTrack(tr);
        }
        if (tr.kind === 'video') {
          if (tr.readyState === 'live') setRemoteHasVideo(true);
          tr.onunmute = () => setRemoteHasVideo(true);
          tr.onended = () => {
            const stillHas = rStream.getVideoTracks().some((v) => v.readyState === 'live');
            setRemoteHasVideo(stillHas);
          };
        }
      }
      attachStreamsToElements();
    };

    const markConnected = () => {
      const cur = useStore.getState().activeCall;
      if (!cur) return;
      if (cur.status !== 'connected') {
        patchActiveCall({ status: 'connected', connectedAt: Date.now() });
      }
      attachStreamsToElements();
    };

    pc.oniceconnectionstatechange = async () => {
      const st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        markConnected();
      } else if (st === 'failed' && !iceRestartedRef.current) {
        iceRestartedRef.current = true;
        const cur = useStore.getState().activeCall;
        if (cur && cur.direction === 'outgoing') {
          try {
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            connectSocket().emit('call:offer', { callId: cur.callId, sdp: offer });
          } catch {
            // ignore
          }
        }
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        markConnected();
      }
    };

    requestAnimationFrame(() => attachStreamsToElements());
    return pc;
  };

  const flushIceCandidates = async () => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) return;
    while (pendingIceRef.current.length > 0) {
      const cand = pendingIceRef.current.shift()!;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore
      }
    }
  };

  // Call duration timer
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected') return;
    const base = activeCall.connectedAt || Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - base) / 1000)));
    }, 500);
    return () => clearInterval(timer);
  }, [activeCall?.status, activeCall?.connectedAt]);

  // Re-attach local & remote streams whenever UI layout changes (minimize/restore, camera toggle, remote video)
  useEffect(() => {
    if (!activeCall) return;
    requestAnimationFrame(() => attachStreamsToElements());
  }, [activeCall?.minimized, activeCall?.status, videoEnabled, screenSharing, remoteHasVideo]);

  // Socket signaling listeners for WebRTC
  useEffect(() => {
    if (!user) return;
    const sock = connectSocket();
    if (!sock) return;

    const onAccepted = async ({ callId }: { callId: string }) => {
      const cur = useStore.getState().activeCall;
      if (!cur || (cur.callId !== callId && cur.callId !== 'pending')) return;
      if (cur.callId === 'pending') {
        patchActiveCall({ callId });
      }
      sounds.stopRingtone();
      patchActiveCall({ status: 'connecting' });

      // Caller initiates SDP offer
      if (cur.direction === 'outgoing') {
        try {
          const pc = await createPeerConnection(callId, cur.callType === 'video');
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true,
          });
          await pc.setLocalDescription(offer);
          sock.emit('call:offer', { callId, sdp: offer });
        } catch (err: any) {
          showToast(err?.message === 'HTTPS_REQUIRED' ? t(lang, 'httpsWarning') : err?.message || 'Media access error');
          sock.emit('call:end', { callId });
          cleanupMedia();
          setActiveCall(null);
        }
      }
    };

    const onOffer = async ({ callId, sdp }: { callId: string; sdp: RTCSessionDescriptionInit }) => {
      const cur = useStore.getState().activeCall;
      if (!cur || (cur.callId !== callId && cur.callId !== 'pending')) return;
      try {
        const pc = pcRef.current || (await createPeerConnection(callId, cur.callType === 'video'));
        if (pc.signalingState !== 'stable') {
          try {
            await pc.setLocalDescription({ type: 'rollback' } as any);
          } catch {
            // ignore
          }
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushIceCandidates();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sock.emit('call:answer', { callId, sdp: answer });
      } catch (err: any) {
        showToast(err?.message || 'Call connection failed');
      }
    };

    const onAnswer = async ({ sdp }: { callId: string; sdp: RTCSessionDescriptionInit }) => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          await flushIceCandidates();
        }
      } catch {
        // ignore
      }
    };

    const onIce = async ({ candidate }: { callId: string; candidate: RTCIceCandidateInit }) => {
      if (!candidate) return;
      const pc = pcRef.current;
      if (pc && pc.remoteDescription) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // ignore
        }
      } else {
        pendingIceRef.current.push(candidate);
      }
    };

    const onMediaState = (data: { audioEnabled?: boolean; videoEnabled?: boolean }) => {
      if (data.audioEnabled !== undefined) setRemoteMuted(!data.audioEnabled);
      if (data.videoEnabled !== undefined) setRemoteHasVideo(data.videoEnabled);
    };

    const onEnded = () => {
      sounds.playCallEnd();
      cleanupMedia();
    };

    const onError = () => {
      cleanupMedia();
    };

    sock.on('call:accepted', onAccepted);
    sock.on('call:offer', onOffer);
    sock.on('call:answer', onAnswer);
    sock.on('call:ice-candidate', onIce);
    sock.on('call:media-state', onMediaState);
    sock.on('call:ended', onEnded);
    sock.on('call:error', onError);

    return () => {
      sock.off('call:accepted', onAccepted);
      sock.off('call:offer', onOffer);
      sock.off('call:answer', onAnswer);
      sock.off('call:ice-candidate', onIce);
      sock.off('call:media-state', onMediaState);
      sock.off('call:ended', onEnded);
      sock.off('call:error', onError);
    };
  }, [user?.id]);

  if (!activeCall) return null;

  const handleAccept = async () => {
    sounds.stopRingtone();
    patchActiveCall({ status: 'connecting' });
    // Unlock audio element & start getUserMedia synchronously inside the user tap gesture (critical for iOS Safari!)
    if (remoteAudioRef.current) {
      remoteAudioRef.current.play().catch(() => {});
    }
    startPreAcquireCallMedia(activeCall.callType === 'video').catch(() => {});
    try {
      await createPeerConnection(activeCall.callId, activeCall.callType === 'video');
      connectSocket().emit('call:accept', { callId: activeCall.callId });
    } catch (err: any) {
      showToast(err?.message === 'HTTPS_REQUIRED' ? t(lang, 'httpsWarning') : err?.message || t(lang, 'httpsWarning'));
      connectSocket().emit('call:reject', { callId: activeCall.callId });
      cleanupMedia();
      setActiveCall(null);
    }
  };

  const handleReject = () => {
    connectSocket().emit('call:reject', { callId: activeCall.callId });
    sounds.playCallEnd();
    cleanupMedia();
    setActiveCall(null);
  };

  const handleEnd = () => {
    connectSocket().emit('call:end', { callId: activeCall.callId });
    sounds.playCallEnd();
    cleanupMedia();
    setActiveCall(null);
  };

  const applyAudioRoute = async (wantSpeaker: boolean, userInitiated: boolean) => {
    const audioEl = remoteAudioRef.current as (HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
      webkitShowPlaybackTargetPicker?: () => void;
    }) | null;
    if (!audioEl) return;

    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    let switchedHardwareSink = false;

    if (typeof audioEl.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        if (outputs.length > 0) {
          let target: MediaDeviceInfo | undefined;
          if (wantSpeaker) {
            target =
              outputs.find((d) => /speaker|loudspeaker/i.test(d.label)) ||
              outputs.find((d) => d.deviceId === 'default') ||
              outputs[0];
          } else {
            target =
              outputs.find((d) => /earpiece|receiver|handset|phone/i.test(d.label)) ||
              outputs.find((d) => d.deviceId === 'communications') ||
              outputs.find((d) => /headset|headphone|bluetooth|airpods/i.test(d.label));
          }
          if (target) {
            await audioEl.setSinkId(target.deviceId);
            switchedHardwareSink = true;
          }
        }
      } catch {
        // Fallback below
      }
    }

    // If user clicked the button and browser supports native selectAudioOutput() (Chrome desktop/Android)
    if (
      userInitiated &&
      !switchedHardwareSink &&
      typeof (navigator.mediaDevices as any)?.selectAudioOutput === 'function'
    ) {
      try {
        const selected = await (navigator.mediaDevices as any).selectAudioOutput();
        if (selected?.deviceId && typeof audioEl.setSinkId === 'function') {
          await audioEl.setSinkId(selected.deviceId);
          switchedHardwareSink = true;
        }
      } catch {
        // User cancelled picker
      }
    }

    // Adjust volume softly as fallback on non-iOS browsers without separate earpiece sink
    if (!switchedHardwareSink && !isIOS) {
      try {
        audioEl.volume = wantSpeaker ? 1.0 : 0.35;
      } catch {
        // ignore
      }
    } else if (switchedHardwareSink) {
      try {
        audioEl.volume = 1.0;
      } catch {
        // ignore
      }
    }

    if (userInitiated) {
      if (isIOS && !switchedHardwareSink) {
        if (typeof audioEl.webkitShowPlaybackTargetPicker === 'function') {
          try {
            audioEl.webkitShowPlaybackTargetPicker();
          } catch {
            // ignore
          }
        }
        if (!wantSpeaker) {
          showToast(t(lang, 'iosEarpieceNote'));
        } else {
          showToast(t(lang, 'speaker'));
        }
      } else {
        showToast(wantSpeaker ? t(lang, 'speaker') : t(lang, 'earpiece'));
      }
    }
  };

  const toggleSpeaker = () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    applyAudioRoute(next, true);
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !audioMuted;
    stream.getAudioTracks().forEach((tr) => (tr.enabled = !nextMuted));
    setAudioMuted(nextMuted);
    connectSocket().emit('call:media-state', {
      callId: activeCall.callId,
      audioEnabled: !nextMuted,
    });
  };

  const toggleCamera = async () => {
    const pc = pcRef.current;
    const stream = localStreamRef.current;
    if (!stream) return;

    const existingVideo = stream.getVideoTracks()[0];
    if (existingVideo) {
      const nextEnabled = !videoEnabled;
      existingVideo.enabled = nextEnabled;
      setVideoEnabled(nextEnabled);
      connectSocket().emit('call:media-state', {
        callId: activeCall.callId,
        videoEnabled: nextEnabled,
      });
    } else {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facingModeRef.current, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const camTrack = camStream.getVideoTracks()[0];
        stream.addTrack(camTrack);
        setVideoEnabled(true);
        requestAnimationFrame(() => attachStreamsToElements());

        if (pc) {
          const existingSender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (existingSender) {
            await existingSender.replaceTrack(camTrack);
          } else {
            pc.addTrack(camTrack, stream);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            connectSocket().emit('call:offer', { callId: activeCall.callId, sdp: offer });
          }
        }
        connectSocket().emit('call:media-state', { callId: activeCall.callId, videoEnabled: true });
      } catch {
        showToast(t(lang, 'httpsWarning'));
      }
    }
  };

  const flipCamera = async () => {
    const stream = localStreamRef.current;
    const pc = pcRef.current;
    if (!stream || !videoEnabled || screenSharing) return;
    const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';
    try {
      const newCamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      const newTrack = newCamStream.getVideoTracks()[0];
      const oldTrack = stream.getVideoTracks()[0];
      if (oldTrack) {
        stream.removeTrack(oldTrack);
        oldTrack.stop();
      }
      stream.addTrack(newTrack);
      facingModeRef.current = nextFacing;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(newTrack);
      }
      requestAnimationFrame(() => attachStreamsToElements());
    } catch {
      // Single-camera device
    }
  };

  const toggleScreenShare = async () => {
    const pc = pcRef.current;
    if (!pc) return;

    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && camTrack) {
        await sender.replaceTrack(camTrack);
      }
      requestAnimationFrame(() => attachStreamsToElements());
      return;
    }

    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        showToast(lang === 'fa' ? 'اشتراک صفحه در این مرورگر پشتیبانی نمی‌شود' : 'Screen share not supported on this browser');
        return;
      }
      const scr = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = scr;
      const scrTrack = scr.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(scrTrack);
      } else {
        pc.addTrack(scrTrack, scr);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        connectSocket().emit('call:offer', { callId: activeCall.callId, sdp: offer });
      }
      setScreenSharing(true);
      requestAnimationFrame(() => attachStreamsToElements());
      connectSocket().emit('call:media-state', { callId: activeCall.callId, videoEnabled: true });
      scrTrack.onended = () => {
        if (screenStreamRef.current) toggleScreenShare();
      };
    } catch {
      // user cancelled
    }
  };

  const statusText =
    activeCall.status === 'connected'
      ? formatDuration(elapsed)
      : activeCall.status === 'connecting'
        ? t(lang, 'connecting')
        : activeCall.direction === 'incoming'
          ? activeCall.callType === 'video'
            ? t(lang, 'incomingVideoCall')
            : t(lang, 'incomingVoiceCall')
          : t(lang, 'ringing');

  return (
    <>
      {/* Dedicated audio player (always mounted, even when minimized; video tag below is muted to avoid echo!) */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {activeCall.minimized ? (
        <div className="call-mini-bar" onClick={() => patchActiveCall({ minimized: false })}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Phone size={16} />
            <span>
              {activeCall.peer.displayName} — {statusText}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, opacity: 0.9 }}>{t(lang, 'returnToCall')}</span>
            <Maximize2 size={16} />
          </div>
        </div>
      ) : (
        <div className="call-overlay">
          {/* Remote video layer (muted because audio plays cleanly through remoteAudioRef) */}
          <video
            ref={remoteVideoRef}
            autoPlay
            muted
            playsInline
            className="call-video-remote"
            style={{ opacity: remoteHasVideo ? 1 : 0, pointerEvents: 'none' }}
          />

          {/* Local PiP video */}
          {(videoEnabled || screenSharing) && (
            <video ref={localVideoRef} autoPlay muted playsInline className="call-video-local" />
          )}

          {/* Top Bar */}
          <div
            style={{
              position: 'relative',
              zIndex: 10,
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ fontSize: 13.5, opacity: 0.85, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#2ecc71' }} />
              Peloro Encrypted Call
            </div>
            <button
              type="button"
              className="call-btn"
              style={{ width: 42, height: 42 }}
              onClick={() => patchActiveCall({ minimized: true })}
              title={t(lang, 'minimize')}
            >
              <Minimize2 size={18} />
            </button>
          </div>

          {/* Center Peer Info */}
          <div
            style={{
              position: 'relative',
              zIndex: 10,
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
              opacity: remoteHasVideo ? 0.85 : 1,
            }}
          >
            {!remoteHasVideo && (
              <Avatar
                name={activeCall.peer.displayName}
                url={activeCall.peer.avatarUrl}
                color={activeCall.peer.avatarColor}
                size={120}
                pulse={activeCall.status !== 'connected'}
              />
            )}
            <h2 style={{ fontSize: 26, fontWeight: 700, textShadow: '0 2px 10px rgba(0,0,0,0.5)' }}>
              {activeCall.peer.displayName}
            </h2>
            <div style={{ fontSize: 16, opacity: 0.85 }}>
              {statusText}
              {remoteMuted ? ' • 🔇' : ''}
            </div>

            {audioBlocked && activeCall.status === 'connected' && (
              <button
                type="button"
                className="btn-primary"
                style={{ borderRadius: 20, padding: '8px 16px' }}
                onClick={() => attachStreamsToElements()}
              >
                <Volume2 size={17} />
                {lang === 'fa' ? 'برای فعال شدن صدا لمس کنید' : 'Tap to enable audio'}
              </button>
            )}
          </div>

          {/* Bottom Controls */}
          <div className="call-controls">
            {activeCall.direction === 'incoming' && activeCall.status === 'ringing' ? (
              <>
                <button type="button" className="call-btn end" onClick={handleReject} title={t(lang, 'decline')}>
                  <PhoneOff size={24} />
                </button>
                <button type="button" className="call-btn accept" onClick={handleAccept} title={t(lang, 'accept')}>
                  {activeCall.callType === 'video' ? <Video size={24} /> : <Phone size={24} />}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={`call-btn ${audioMuted ? 'active' : ''}`}
                  onClick={toggleMute}
                  title={audioMuted ? t(lang, 'unmute') : t(lang, 'mute')}
                >
                  {audioMuted ? <MicOff size={22} /> : <Mic size={22} />}
                </button>

                <button
                  type="button"
                  className={`call-btn ${speakerOn ? 'active' : ''}`}
                  onClick={toggleSpeaker}
                  title={speakerOn ? t(lang, 'speaker') : t(lang, 'earpiece')}
                >
                  {speakerOn ? <Volume2 size={22} /> : <Volume1 size={22} />}
                </button>

                <button
                  type="button"
                  className={`call-btn ${videoEnabled ? 'active' : ''}`}
                  onClick={toggleCamera}
                  title={videoEnabled ? t(lang, 'cameraOff') : t(lang, 'cameraOn')}
                >
                  {videoEnabled ? <Video size={22} /> : <VideoOff size={22} />}
                </button>

                {videoEnabled && !screenSharing && (
                  <button
                    type="button"
                    className="call-btn"
                    onClick={flipCamera}
                    title={t(lang, 'switchCamera')}
                  >
                    <RefreshCw size={20} />
                  </button>
                )}

                {typeof navigator.mediaDevices?.getDisplayMedia === 'function' && (
                  <button
                    type="button"
                    className={`call-btn ${screenSharing ? 'active' : ''}`}
                    onClick={toggleScreenShare}
                    title={screenSharing ? t(lang, 'stopShare') : t(lang, 'shareScreen')}
                  >
                    {screenSharing ? <MonitorOff size={22} /> : <Monitor size={22} />}
                  </button>
                )}

                <button type="button" className="call-btn end" onClick={handleEnd} title={t(lang, 'endCall')}>
                  <PhoneOff size={24} />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
};
