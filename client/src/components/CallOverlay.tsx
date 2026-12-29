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
  Video,
  VideoOff,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { t } from '../i18n/translations';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import { sounds } from '../lib/sounds';
import { formatDuration } from '../lib/format';
import { Avatar } from './Avatar';

export const CallOverlay: React.FC = () => {
  const { activeCall, patchActiveCall, setActiveCall, lang, showToast } = useStore();

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const [audioMuted, setAudioMuted] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const cleanupMedia = () => {
    sounds.stopRingtone();
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
    }
    pendingIceRef.current = [];
    setAudioMuted(false);
    setVideoEnabled(false);
    setScreenSharing(false);
    setRemoteHasVideo(false);
    setRemoteMuted(false);
    setElapsed(0);
  };

  const createPeerConnection = async (callId: string, withVideo: boolean) => {
    let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
    try {
      const res = await api.get<{ iceServers: RTCIceServer[] }>('/api/calls/ice-servers');
      if (res.iceServers?.length) iceServers = res.iceServers;
    } catch {
      // use default stun
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(t(lang, 'httpsWarning'));
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: withVideo ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
    } catch (e) {
      // Fallback to audio-only if camera fails
      if (withVideo) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        withVideo = false;
      } else {
        throw e;
      }
    }

    localStreamRef.current = stream;
    setVideoEnabled(withVideo);
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    const pc = new RTCPeerConnection({ iceServers });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        getSocket()?.emit('call:ice-candidate', { callId, candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (!remoteStream) return;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.play().catch(() => {});
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        remoteVideoRef.current.play().catch(() => {});
      }
      const hasVid = remoteStream.getVideoTracks().some((t) => t.readyState === 'live');
      if (hasVid) setRemoteHasVideo(true);
      remoteStream.onaddtrack = () => {
        setRemoteHasVideo(remoteStream.getVideoTracks().length > 0);
      };
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        patchActiveCall({ status: 'connected', connectedAt: Date.now() });
      }
    };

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

  // Call timer
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected') return;
    const base = activeCall.connectedAt || Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - base) / 1000)));
    }, 500);
    return () => clearInterval(timer);
  }, [activeCall?.status, activeCall?.connectedAt]);

  // Attach local video element whenever restored from minimized
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [activeCall?.minimized, videoEnabled, screenSharing]);

  // Socket signaling listeners for WebRTC
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;

    const onAccepted = async ({ callId }: { callId: string }) => {
      const cur = useStore.getState().activeCall;
      if (!cur || cur.callId !== callId) return;
      sounds.stopRingtone();
      patchActiveCall({ status: 'connecting' });

      // Caller initiates SDP offer
      if (cur.direction === 'outgoing') {
        try {
          const pc = await createPeerConnection(callId, cur.callType === 'video');
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sock.emit('call:offer', { callId, sdp: offer });
        } catch (err: any) {
          showToast(err?.message || 'Media access error');
          sock.emit('call:end', { callId });
          cleanupMedia();
          setActiveCall(null);
        }
      }
    };

    const onOffer = async ({ callId, sdp }: { callId: string; sdp: RTCSessionDescriptionInit }) => {
      const cur = useStore.getState().activeCall;
      if (!cur || cur.callId !== callId) return;
      try {
        const pc = pcRef.current || (await createPeerConnection(callId, cur.callType === 'video'));
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushIceCandidates();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sock.emit('call:answer', { callId, sdp: answer });
        patchActiveCall({ status: 'connected', connectedAt: Date.now() });
      } catch (err: any) {
        showToast(err?.message || 'Call connection failed');
      }
    };

    const onAnswer = async ({ callId, sdp }: { callId: string; sdp: RTCSessionDescriptionInit }) => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushIceCandidates();
        patchActiveCall({ status: 'connected', connectedAt: Date.now() });
      } catch {
        // ignore
      }
    };

    const onIce = async ({ candidate }: { callId: string; candidate: RTCIceCandidateInit }) => {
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

    sock.on('call:accepted', onAccepted);
    sock.on('call:offer', onOffer);
    sock.on('call:answer', onAnswer);
    sock.on('call:ice-candidate', onIce);
    sock.on('call:media-state', onMediaState);
    sock.on('call:ended', onEnded);

    return () => {
      sock.off('call:accepted', onAccepted);
      sock.off('call:offer', onOffer);
      sock.off('call:answer', onAnswer);
      sock.off('call:ice-candidate', onIce);
      sock.off('call:media-state', onMediaState);
      sock.off('call:ended', onEnded);
    };
  }, []);

  if (!activeCall) return null;

  const handleAccept = async () => {
    sounds.stopRingtone();
    patchActiveCall({ status: 'connecting' });
    try {
      await createPeerConnection(activeCall.callId, activeCall.callType === 'video');
      getSocket()?.emit('call:accept', { callId: activeCall.callId });
    } catch (err: any) {
      showToast(err?.message || t(lang, 'httpsWarning'));
      getSocket()?.emit('call:reject', { callId: activeCall.callId });
      cleanupMedia();
      setActiveCall(null);
    }
  };

  const handleReject = () => {
    getSocket()?.emit('call:reject', { callId: activeCall.callId });
    sounds.playCallEnd();
    cleanupMedia();
    setActiveCall(null);
  };

  const handleEnd = () => {
    getSocket()?.emit('call:end', { callId: activeCall.callId });
    sounds.playCallEnd();
    cleanupMedia();
    setActiveCall(null);
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !audioMuted;
    stream.getAudioTracks().forEach((tr) => (tr.enabled = !nextMuted));
    setAudioMuted(nextMuted);
    getSocket()?.emit('call:media-state', {
      callId: activeCall.callId,
      audioEnabled: !nextMuted,
    });
  };

  const toggleCamera = async () => {
    const pc = pcRef.current;
    const stream = localStreamRef.current;
    if (!pc || !stream) return;

    const existingVideo = stream.getVideoTracks()[0];
    if (existingVideo) {
      const nextEnabled = !videoEnabled;
      existingVideo.enabled = nextEnabled;
      setVideoEnabled(nextEnabled);
      getSocket()?.emit('call:media-state', {
        callId: activeCall.callId,
        videoEnabled: nextEnabled,
      });
    } else {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({ video: true });
        const camTrack = camStream.getVideoTracks()[0];
        stream.addTrack(camTrack);
        pc.addTrack(camTrack, stream);
        setVideoEnabled(true);
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        // Renegotiate
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        getSocket()?.emit('call:offer', { callId: activeCall.callId, sdp: offer });
        getSocket()?.emit('call:media-state', { callId: activeCall.callId, videoEnabled: true });
      } catch {
        showToast(t(lang, 'httpsWarning'));
      }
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
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      return;
    }

    try {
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
        getSocket()?.emit('call:offer', { callId: activeCall.callId, sdp: offer });
      }
      if (localVideoRef.current) localVideoRef.current.srcObject = scr;
      setScreenSharing(true);
      getSocket()?.emit('call:media-state', { callId: activeCall.callId, videoEnabled: true });
      scrTrack.onended = () => toggleScreenShare();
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
          {/* Remote video layer */}
          <video
            ref={remoteVideoRef}
            autoPlay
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
          </div>

          {/* Bottom Controls */}
          <div className="call-controls">
            {activeCall.direction === 'incoming' && activeCall.status === 'ringing' ? (
              <>
                <button className="call-btn end" onClick={handleReject} title={t(lang, 'decline')}>
                  <PhoneOff size={24} />
                </button>
                <button className="call-btn accept" onClick={handleAccept} title={t(lang, 'accept')}>
                  {activeCall.callType === 'video' ? <Video size={24} /> : <Phone size={24} />}
                </button>
              </>
            ) : (
              <>
                <button
                  className={`call-btn ${audioMuted ? 'active' : ''}`}
                  onClick={toggleMute}
                  title={audioMuted ? t(lang, 'unmute') : t(lang, 'mute')}
                >
                  {audioMuted ? <MicOff size={22} /> : <Mic size={22} />}
                </button>

                <button
                  className={`call-btn ${videoEnabled ? 'active' : ''}`}
                  onClick={toggleCamera}
                  title={videoEnabled ? t(lang, 'cameraOff') : t(lang, 'cameraOn')}
                >
                  {videoEnabled ? <Video size={22} /> : <VideoOff size={22} />}
                </button>

                <button
                  className={`call-btn ${screenSharing ? 'active' : ''}`}
                  onClick={toggleScreenShare}
                  title={screenSharing ? t(lang, 'stopShare') : t(lang, 'shareScreen')}
                >
                  {screenSharing ? <MonitorOff size={22} /> : <Monitor size={22} />}
                </button>

                <button className="call-btn end" onClick={handleEnd} title={t(lang, 'endCall')}>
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
