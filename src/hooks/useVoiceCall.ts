import { useCallback, useEffect, useRef } from 'react';
import { useRoomStore } from '../store/useRoomStore';

const SPEAKING_RMS_THRESHOLD = 0.012;
const VAD_POLL_INTERVAL_MS = 100;

interface RemoteVoiceEntry {
  stream: MediaStream;
  audioEl: HTMLAudioElement;
  audioCtx: AudioContext | null;
  intervalId: number | null;
}

interface UseVoiceCallOptions {
  onPublishVoiceStream: (stream: MediaStream | null) => void;
  onMicStateChanged: (isMicOn: boolean) => void;
}

function createRmsMonitor(
  stream: MediaStream,
  onSpeaking: (speaking: boolean) => void
): { audioCtx: AudioContext | null; intervalId: number | null } {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { audioCtx: null, intervalId: null };
  }

  try {
    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.4;
    source.connect(analyser);
    // Deliberately NOT connected to audioCtx.destination so local mic never echoes back to self.

    const buffer = new Float32Array(analyser.fftSize);
    let lastSpeaking = false;

    const intervalId = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buffer);
      let sumSquares = 0;
      for (let i = 0; i < buffer.length; i += 1) {
        sumSquares += buffer[i] * buffer[i];
      }
      const rms = Math.sqrt(sumSquares / buffer.length);
      const speaking = rms >= SPEAKING_RMS_THRESHOLD;
      if (speaking !== lastSpeaking) {
        lastSpeaking = speaking;
        onSpeaking(speaking);
      }
    }, VAD_POLL_INTERVAL_MS);

    return { audioCtx, intervalId };
  } catch {
    return { audioCtx: null, intervalId: null };
  }
}

export function useVoiceCall({
  onPublishVoiceStream,
  onMicStateChanged,
}: UseVoiceCallOptions) {
  const micRequest = useRef(0);
  const micPending = useRef(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localAudioCtxRef = useRef<AudioContext | null>(null);
  const localVadIntervalRef = useRef<number | null>(null);
  const remoteVoicesRef = useRef<Map<string, RemoteVoiceEntry>>(new Map());

  // Keep callbacks in refs so returned handlers maintain stable references across renders
  const publishRef = useRef(onPublishVoiceStream);
  const micChangedRef = useRef(onMicStateChanged);
  publishRef.current = onPublishVoiceStream;
  micChangedRef.current = onMicStateChanged;

  const voiceVolume = useRoomStore((s) => s.voiceVolume);

  const stopLocalMic = useCallback(() => {
    micRequest.current += 1;
    micPending.current = false;
    if (localVadIntervalRef.current !== null) {
      window.clearInterval(localVadIntervalRef.current);
      localVadIntervalRef.current = null;
    }

    if (localAudioCtxRef.current) {
      void localAudioCtxRef.current.close().catch(() => {});
      localAudioCtxRef.current = null;
    }

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }

    publishRef.current(null);
    const store = useRoomStore.getState();
    store.setLocalMicOn(false);
    store.setLocalSpeaking(false);
    micChangedRef.current(false);
  }, []);

  const startLocalMic = useCallback(async () => {
    const store = useRoomStore.getState();
    if (!navigator.mediaDevices?.getUserMedia) {
      store.pushToast(
        'error',
        'Microphone unavailable',
        'Your browser does not support WebRTC microphone capture on this origin.'
      );
      return;
    }

    if (micPending.current) return;
    micPending.current = true;
    const request = ++micRequest.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      if (request !== micRequest.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      micPending.current = false;
      localStreamRef.current = stream;
      publishRef.current(stream);
      useRoomStore.getState().setLocalMicOn(true);
      micChangedRef.current(true);

      const { audioCtx, intervalId } = createRmsMonitor(stream, (speaking) => {
        useRoomStore.getState().setLocalSpeaking(speaking);
      });
      localAudioCtxRef.current = audioCtx;
      localVadIntervalRef.current = intervalId;
    } catch (err) {
      if (request !== micRequest.current) return;
      micPending.current = false;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        useRoomStore
          .getState()
          .pushToast(
            'error',
            'Microphone permission denied',
            'Click the lock/site-settings icon in your browser address bar, allow Microphone access, and toggle voice again.'
          );
      } else if (name === 'NotFoundError') {
        useRoomStore
          .getState()
          .pushToast(
            'error',
            'No microphone detected',
            'Connect a microphone or headset and try again.'
          );
      } else {
        useRoomStore
          .getState()
          .pushToast(
            'error',
            'Unable to start voice chat',
            err instanceof Error ? err.message : 'Check microphone settings.'
          );
      }
      stopLocalMic();
    }
  }, [stopLocalMic]);

  const toggleMic = useCallback(async () => {
    if (localStreamRef.current || micPending.current) {
      stopLocalMic();
    } else {
      await startLocalMic();
    }
  }, [startLocalMic, stopLocalMic]);

  const removeRemoteVoice = useCallback((peerId: string) => {
    const entry = remoteVoicesRef.current.get(peerId);
    if (!entry) return;
    if (entry.intervalId !== null) window.clearInterval(entry.intervalId);
    if (entry.audioCtx) void entry.audioCtx.close().catch(() => {});
    entry.audioEl.pause();
    entry.audioEl.srcObject = null;
    for (const track of entry.stream.getTracks()) {
      track.stop();
    }
    remoteVoicesRef.current.delete(peerId);
    useRoomStore.getState().setPeerSpeaking(peerId, false);
  }, []);

  const attachRemoteVoice = useCallback(
    (peerId: string, stream: MediaStream) => {
      if (remoteVoicesRef.current.get(peerId)?.stream === stream) return;
      removeRemoteVoice(peerId);

      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.srcObject = stream;
      audioEl.volume = useRoomStore.getState().voiceVolume;

      void audioEl.play().catch(() => {
        useRoomStore
          .getState()
          .pushToast(
            'warning',
            'Tap anywhere to enable partner voice',
            'Browser autoplay policy blocked remote audio until interaction.'
          );
      });

      const { audioCtx, intervalId } = createRmsMonitor(stream, (speaking) => {
        useRoomStore.getState().setPeerSpeaking(peerId, speaking);
      });

      remoteVoicesRef.current.set(peerId, {
        stream,
        audioEl,
        audioCtx,
        intervalId,
      });
    },
    [removeRemoteVoice]
  );

  const cleanupAllVoice = useCallback(() => {
    stopLocalMic();
    for (const peerId of Array.from(remoteVoicesRef.current.keys())) {
      removeRemoteVoice(peerId);
    }
  }, [removeRemoteVoice, stopLocalMic]);

  useEffect(() => {
    for (const entry of remoteVoicesRef.current.values()) {
      entry.audioEl.volume = voiceVolume;
    }
  }, [voiceVolume]);

  useEffect(() => {
    const unlockAudio = () => {
      for (const entry of remoteVoicesRef.current.values()) {
        if (entry.audioEl.paused) void entry.audioEl.play().catch(() => {});
        if (entry.audioCtx?.state === 'suspended') void entry.audioCtx.resume().catch(() => {});
      }
    };
    document.addEventListener('pointerdown', unlockAudio);
    document.addEventListener('keydown', unlockAudio);
    return () => {
      document.removeEventListener('pointerdown', unlockAudio);
      document.removeEventListener('keydown', unlockAudio);
      cleanupAllVoice();
    };
  }, [cleanupAllVoice]);

  return {
    toggleMic,
    stopLocalMic,
    attachRemoteVoice,
    removeRemoteVoice,
    cleanupAllVoice,
  };
}
