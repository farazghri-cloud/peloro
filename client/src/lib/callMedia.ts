// Shared pre-acquired media holder so getUserMedia() runs synchronously
// inside the user's click gesture (required by iOS Safari / PWA & mobile Chrome).

let preAcquiredStream: MediaStream | null = null;
let preAcquiredWithVideo = false;
let preAcquirePromise: Promise<{ stream: MediaStream; withVideo: boolean }> | null = null;

export function clearPreAcquiredMedia(stopTracks = true) {
  if (stopTracks && preAcquiredStream) {
    preAcquiredStream.getTracks().forEach((tr) => tr.stop());
  }
  preAcquiredStream = null;
  preAcquiredWithVideo = false;
  preAcquirePromise = null;
}

export async function acquireCallMedia(withVideo: boolean): Promise<{ stream: MediaStream; withVideo: boolean }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('HTTPS_REQUIRED');
  }

  let actualVideo = withVideo;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: withVideo
        ? {
            facingMode: 'user',
            width: { ideal: 1280 },
            height: { ideal: 720 },
          }
        : false,
    });
  } catch (err) {
    if (withVideo) {
      // Fallback to audio-only if camera fails or is unavailable
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      actualVideo = false;
    } else {
      throw err;
    }
  }

  return { stream, withVideo: actualVideo };
}

export function startPreAcquireCallMedia(withVideo: boolean): Promise<{ stream: MediaStream; withVideo: boolean }> {
  clearPreAcquiredMedia(true);
  const p = acquireCallMedia(withVideo)
    .then((res) => {
      if (preAcquirePromise === p) {
        preAcquiredStream = res.stream;
        preAcquiredWithVideo = res.withVideo;
      } else {
        // Call was already cancelled while getUserMedia was pending
        res.stream.getTracks().forEach((tr) => tr.stop());
      }
      return res;
    })
    .catch((err) => {
      if (preAcquirePromise === p) {
        preAcquirePromise = null;
      }
      throw err;
    });
  preAcquirePromise = p;
  return p;
}

export async function consumePreAcquiredCallMedia(
  withVideo: boolean
): Promise<{ stream: MediaStream; withVideo: boolean }> {
  if (preAcquiredStream && preAcquiredStream.getTracks().some((t) => t.readyState === 'live')) {
    const res = { stream: preAcquiredStream, withVideo: preAcquiredWithVideo };
    preAcquiredStream = null;
    preAcquirePromise = null;
    return res;
  }
  if (preAcquirePromise) {
    const res = await preAcquirePromise;
    if (preAcquiredStream === res.stream) {
      preAcquiredStream = null;
    }
    preAcquirePromise = null;
    if (res.stream.getTracks().some((t) => t.readyState === 'live')) {
      return res;
    }
  }
  return acquireCallMedia(withVideo);
}
