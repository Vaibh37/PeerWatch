/**
 * Android's native video-element capture can produce black RTP frames even
 * when the original file is visibly playing. Capture decoded frames through
 * a bounded canvas on Android, retaining the native captured audio tracks.
 */
export const MOBILE_CAPTURE_MAX_EDGE = 1280;
export const MOBILE_CAPTURE_MAX_SHORT_EDGE = 720;
export const MOBILE_CAPTURE_FPS = 24;

type CapturableVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

export interface MovieCapture {
  stream: MediaStream;
  stop: () => void;
  mode: 'native' | 'canvas';
}

export function usesAndroidCanvasCapture(userAgent = navigator.userAgent): boolean {
  return /Android/i.test(userAgent) &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

export function captureDimensions(width: number, height: number): [number, number] {
  const scale = Math.min(1,
    MOBILE_CAPTURE_MAX_EDGE / Math.max(width, height),
    MOBILE_CAPTURE_MAX_SHORT_EDGE / Math.min(width, height));
  return [Math.max(2, Math.floor(width * scale / 2) * 2),
    Math.max(2, Math.floor(height * scale / 2) * 2)];
}

export function createMovieCapture(
  video: HTMLVideoElement,
  preferCanvas: boolean,
): MovieCapture | null {
  const element = video as CapturableVideo;
  const capture = element.captureStream ?? element.mozCaptureStream;
  if (!capture) throw new Error('This browser cannot capture local movie audio/video.');
  if (preferCanvas && (video.readyState < 2 || !video.videoWidth || !video.videoHeight || video.paused)) {
    // Android may not expose the first decoded frame until playback actually starts.
    return null;
  }

  const native = capture.call(video);
  if (!preferCanvas) {
    if (!native.getVideoTracks().length) {
      native.getTracks().forEach(track => track.stop());
      return null;
    }
    return { mode: 'native', stream: native, stop: () => native.getTracks().forEach(track => track.stop()) };
  }

  const canvas = document.createElement('canvas');
  const [width, height] = captureDimensions(video.videoWidth, video.videoHeight);
  canvas.width = width;
  canvas.height = height;
  let canvasStream: MediaStream | null = null;
  let frameId: number | undefined;
  let intervalId: number | undefined;
  let stopped = false;
  let lastDrawAt = -Infinity;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (frameId !== undefined) video.cancelVideoFrameCallback?.(frameId);
    if (intervalId !== undefined) window.clearInterval(intervalId);
    video.removeEventListener('seeked', drawSeek);
    native.getTracks().forEach(track => track.stop());
    canvasStream?.getTracks().forEach(track => track.stop());
  };

  const ctx = canvas.getContext('2d', { alpha: false });
  function draw(now: number, force = false) {
    if (stopped || !ctx || video.readyState < 2 || !video.videoWidth) return;
    if (!force && now - lastDrawAt < 1000 / MOBILE_CAPTURE_FPS - 1) return;
    ctx.drawImage(video, 0, 0, width, height);
    lastDrawAt = now;
  }
  function drawSeek() {
    try { draw(performance.now(), true); } catch { /* The next decoded frame retries. */ }
  }

  try {
    if (!ctx) throw new Error('Canvas rendering unavailable');
    draw(performance.now(), true);
    canvasStream = canvas.captureStream(MOBILE_CAPTURE_FPS);
    const videoTracks = canvasStream.getVideoTracks();
    if (!videoTracks.length) throw new Error('Canvas returned no video track');

    // Do not transmit the problematic native video track or encode it unnecessarily.
    native.getVideoTracks().forEach(track => track.stop());
    const stream = new MediaStream([...videoTracks, ...native.getAudioTracks()]);

    if (typeof video.requestVideoFrameCallback === 'function') {
      const onFrame = (now: number) => {
        if (stopped) return;
        try { draw(now); } catch { /* May transiently fail while seeking. */ }
        if (!stopped) frameId = video.requestVideoFrameCallback(onFrame);
      };
      frameId = video.requestVideoFrameCallback(onFrame);
    } else {
      intervalId = window.setInterval(() => {
        if (!video.paused) {
          try { draw(performance.now()); } catch { /* Retry on next frame. */ }
        }
      }, 1000 / MOBILE_CAPTURE_FPS);
    }
    video.addEventListener('seeked', drawSeek);
    return { mode: 'canvas', stream, stop };
  } catch (error) {
    stop();
    throw error;
  }
}
