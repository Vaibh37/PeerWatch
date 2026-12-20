import type { FileFingerprint } from '../types';

const CHUNK_BYTES = 1024 * 1024; // 1MB head + 1MB tail

export async function computeFileFingerprint(
  file: File,
  duration: number
): Promise<FileFingerprint> {
  const headSlice = file.slice(0, Math.min(CHUNK_BYTES, file.size));
  const tailStart = Math.max(0, file.size - CHUNK_BYTES);
  const tailSlice = file.slice(tailStart, file.size);

  const [headBuf, tailBuf] = await Promise.all([
    headSlice.arrayBuffer(),
    tailSlice.arrayBuffer(),
  ]);

  const meta = new TextEncoder().encode(
    `${file.size}:${Math.round(duration * 10)}`
  );

  const combined = new Uint8Array(
    meta.byteLength + headBuf.byteLength + tailBuf.byteLength
  );
  combined.set(meta, 0);
  combined.set(new Uint8Array(headBuf), meta.byteLength);
  combined.set(new Uint8Array(tailBuf), meta.byteLength + headBuf.byteLength);

  const digest = await crypto.subtle.digest('SHA-256', combined);
  const hashBytes = new Uint8Array(digest);
  let partialHash = '';
  for (let i = 0; i < hashBytes.length; i += 1) {
    partialHash += hashBytes[i].toString(16).padStart(2, '0');
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    duration: Number.isFinite(duration) ? duration : 0,
    partialHash,
    isMkv: file.name.toLowerCase().endsWith('.mkv'),
  };
}

export function compareFingerprints(
  hostFp: FileFingerprint,
  guestFp: FileFingerprint
): { matches: boolean; reason?: string } {
  if (hostFp.partialHash === guestFp.partialHash && hostFp.fileSize === guestFp.fileSize) {
    return { matches: true };
  }

  const durationDiff = Math.abs(hostFp.duration - guestFp.duration);
  if (durationDiff > 1.5) {
    return {
      matches: false,
      reason: `Duration differs by ${durationDiff.toFixed(1)}s (${Math.round(hostFp.duration)}s vs ${Math.round(guestFp.duration)}s). Timestamps may drift.`,
    };
  }

  return {
    matches: false,
    reason:
      'File fingerprints differ (different encode or release). Playback will still sync by timestamp.',
  };
}

export function probeVideoDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;

    const finish = (duration: number) => {
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(Number.isFinite(duration) ? duration : 0);
    };

    const timer = window.setTimeout(() => finish(0), 5000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(video.duration);
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      finish(0);
    };

    video.src = objectUrl;
  });
}

export function supportsLocalCaptureStream(): boolean {
  if (typeof document === 'undefined') return false;
  const video = document.createElement('video') as HTMLVideoElement & {
    captureStream?: () => MediaStream;
    mozCaptureStream?: () => MediaStream;
  };
  const hasCapture =
    typeof video.captureStream === 'function' ||
    typeof video.mozCaptureStream === 'function';
  const hasWebRtc = typeof RTCPeerConnection !== 'undefined';
  return hasCapture && hasWebRtc;
}
