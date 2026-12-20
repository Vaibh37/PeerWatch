import { describe, expect, it, vi } from 'vitest';
import { captureDimensions, createMovieCapture, usesAndroidCanvasCapture } from '../src/lib/movieCapture';

describe('Android mobile capture', () => {
  it('bounds landscape and portrait while retaining aspect ratio and never upscaling', () => {
    expect(captureDimensions(3840, 2160)).toEqual([1280, 720]);
    expect(captureDimensions(1080, 1920)).toEqual([720, 1280]);
    expect(captureDimensions(320, 180)).toEqual([320, 180]);
  });

  it('selects canvas for Android only when canvas media capture exists', () => {
    const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'captureStream');
    Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', { configurable: true, value: vi.fn() });
    try {
      expect(usesAndroidCanvasCapture('Mozilla/5.0 Android Chrome')).toBe(true);
      expect(usesAndroidCanvasCapture('Mozilla/5.0 X11 Linux Chrome')).toBe(false);
    } finally {
      if (original) Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', original);
      else Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream');
    }
    expect(usesAndroidCanvasCapture('Android Chrome')).toBe(false);
  });

  it('waits for decoded, playing frames before Android capture', () => {
    const captureStream = vi.fn();
    const video = { captureStream, readyState: 1, videoWidth: 320, videoHeight: 180, paused: true } as unknown as HTMLVideoElement;
    expect(createMovieCapture(video, true)).toBeNull();
    expect(captureStream).not.toHaveBeenCalled();
  });
});
