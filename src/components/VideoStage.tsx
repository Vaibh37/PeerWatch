import { useEffect, useRef } from 'react';
import { Film, HardDrive, Radio, TriangleAlert } from 'lucide-react';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../lib/youtubeApi';
import { useRoomStore } from '../store/useRoomStore';
import { createMovieCapture, usesAndroidCanvasCapture, type MovieCapture } from '../lib/movieCapture';
import type { PlayerAdapter } from '../types';

interface VideoStageProps {
  isHost: boolean;
  remoteMovieStream: MediaStream | null;
  hideCursor: boolean;
  onAdapterReady: (adapter: PlayerAdapter | null) => void;
  onLocalStreamCaptured: (stream: MediaStream | null) => void;
  onPlayerEvent: (type: 'play' | 'pause' | 'seek' | 'buffering' | 'buffered', currentTime: number) => void;
  onOpenSourceModal: () => void;
}

export function VideoStage({
  isHost,
  remoteMovieStream,
  hideCursor,
  onAdapterReady,
  onLocalStreamCaptured,
  onPlayerEvent,
  onOpenSourceModal,
}: VideoStageProps) {
  const source = useRoomStore((s) => s.source);
  const localFileUrl = useRoomStore((s) => s.localFileUrl);
  const movieVolume = useRoomStore((s) => s.movieVolume);
  const movieMuted = useRoomStore((s) => s.movieMuted);
  const setPlaybackState = useRoomStore((s) => s.setPlaybackState);
  const hostDisconnectedNotice = useRoomStore((s) => s.hostDisconnectedNotice);
  const fingerprintWarning = useRoomStore((s) => s.fingerprintWarning);

  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const htmlVideoRef = useRef<HTMLVideoElement | null>(null);

  // YouTube Player Lifecycle
  useEffect(() => {
    if (source.mode !== 'youtube') {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        ytPlayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;

    const mountYouTube = async () => {
      try {
        const YT = await loadYouTubeIframeApi();
        if (cancelled || !ytMountRef.current) return;

        ytMountRef.current.innerHTML = '';
        const hostEl = document.createElement('div');
        hostEl.className = 'h-full w-full';
        ytMountRef.current.appendChild(hostEl);

        const player = new YT.Player(hostEl, {
          videoId: source.videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            controls: 1,
            disablekb: 1,
            rel: 0,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: ({ target }) => {
              if (cancelled) return;
              const state = useRoomStore.getState();
              target.setVolume(Math.round(state.movieVolume * 100));
              if (state.movieMuted) target.mute();
              else target.unMute();

              const adapter: PlayerAdapter = {
                kind: 'youtube',
                getCurrentTime: () => {
                  try {
                    return target.getCurrentTime() || 0;
                  } catch {
                    return 0;
                  }
                },
                getDuration: () => {
                  try {
                    return target.getDuration() || 0;
                  } catch {
                    return 0;
                  }
                },
                isPaused: () => {
                  try {
                    return target.getPlayerState() !== YT.PlayerState.PLAYING;
                  } catch {
                    return true;
                  }
                },
                getPlaybackRate: () => {
                  try {
                    return target.getPlaybackRate() || 1;
                  } catch {
                    return 1;
                  }
                },
                getAvailablePlaybackRates: () => {
                  try {
                    return target.getAvailablePlaybackRates() || [1];
                  } catch {
                    return [1];
                  }
                },
                play: () => {
                  target.playVideo();
                },
                pause: () => {
                  target.pauseVideo();
                },
                seekTo: (time: number) => {
                  target.seekTo(Math.max(0, time), true);
                },
                setPlaybackRate: (rate: number) => {
                  target.setPlaybackRate(rate);
                },
              };

              onAdapterReady(adapter);

              pollTimer = window.setInterval(() => {
                if (cancelled) return;
                setPlaybackState({
                  currentTime: adapter.getCurrentTime(),
                  duration: adapter.getDuration(),
                  isPlaying: !adapter.isPaused(),
                });
              }, 400);
            },
            onError: ({ data }) => {
              if (!cancelled) useRoomStore.getState().pushToast('error', 'YouTube playback failed', 'Player error ' + data + '. Try another video.');
            },
            onStateChange: ({ target, data }) => {
              if (cancelled) return;
              const t = target.getCurrentTime() || 0;
              if (data === YT.PlayerState.PLAYING) {
                setPlaybackState({ isPlaying: true, currentTime: t });
                onPlayerEvent('buffered', t);
                onPlayerEvent('play', t);
              } else if (data === YT.PlayerState.PAUSED || data === YT.PlayerState.ENDED) {
                setPlaybackState({ isPlaying: false, currentTime: t });
                onPlayerEvent('pause', t);
              } else if (data === YT.PlayerState.BUFFERING) {
                onPlayerEvent('buffering', t);
              }
            },
          },
        });

        ytPlayerRef.current = player;
      } catch {
        if (!cancelled) useRoomStore.getState().pushToast('error', 'Unable to load YouTube', 'Check your connection and select the video again.');
      }
    };

    void mountYouTube();

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      onAdapterReady(null);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        ytPlayerRef.current = null;
      }
    };
  }, [onAdapterReady, onPlayerEvent, setPlaybackState, source]);

  // Apply Movie Volume to YouTube Player
  useEffect(() => {
    const player = ytPlayerRef.current;
    if (!player) return;
    try {
      player.setVolume(Math.round(movieVolume * 100));
      if (movieMuted) player.mute();
      else player.unMute();
    } catch {
      // Ignore before ready
    }
  }, [movieMuted, movieVolume]);

  // HTML5 Video Lifecycle (local-stream & local-sync)
  const isHtml5Mode = source.mode === 'local-stream' || source.mode === 'local-sync';
  const showRemoteStream = source.mode === 'local-stream' && !isHost;

  useEffect(() => {
    if (!isHtml5Mode || (!localFileUrl && !showRemoteStream)) return;
    const video = htmlVideoRef.current;
    if (!video) return;

    const adapter: PlayerAdapter = {
      kind: 'html5',
      getCurrentTime: () => video.currentTime || 0,
      getDuration: () => (Number.isFinite(video.duration) ? video.duration : 0),
      isPaused: () => video.paused,
      getPlaybackRate: () => video.playbackRate || 1,
      getAvailablePlaybackRates: () => [0.5, 0.75, 0.95, 1, 1.05, 1.25, 1.5, 2],
      play: () => video.play(),
      pause: () => video.pause(),
      seekTo: (time: number) => {
        if (!showRemoteStream) {
          video.currentTime = Math.max(0, time);
        }
      },
      setPlaybackRate: (rate: number) => {
        if (!showRemoteStream) {
          video.playbackRate = rate;
        }
      },
    };

    onAdapterReady(adapter);

    return () => {
      onAdapterReady(null);
    };
  }, [isHtml5Mode, localFileUrl, onAdapterReady, showRemoteStream]);

  // Attach remote stream or local file URL to <video>
  useEffect(() => {
    const video = htmlVideoRef.current;
    if (!video || !isHtml5Mode) return;

    if (showRemoteStream) {
      video.removeAttribute('src');
      video.srcObject = remoteMovieStream;
      if (remoteMovieStream) {
        void video.play().catch(() => {
          useRoomStore.getState().setAutoplayBlocked(true);
        });
      }
      return;
    }

    video.srcObject = null;
    if (localFileUrl) {
      video.src = localFileUrl;
      video.load();
    } else {
      video.removeAttribute('src');
    }
  }, [isHtml5Mode, localFileUrl, remoteMovieStream, showRemoteStream]);

  // Capture only a decoded source; Android uses a bounded canvas after playback
  // starts so broken native video-element capture does not send black frames.
  useEffect(() => {
    const video = htmlVideoRef.current;
    if (source.mode !== 'local-stream' || !isHost || !localFileUrl || !video) {
      onLocalStreamCaptured(null);
      return;
    }

    const preferCanvas = usesAndroidCanvasCapture();
    let session: MovieCapture | null = null;
    let warned = false;
    const capture = () => {
      if (session) return;
      try {
        session = createMovieCapture(video, preferCanvas);
        if (session) onLocalStreamCaptured(session.stream);
        else if (!video.paused && video.readyState >= 2 && !warned) {
          warned = true;
          useRoomStore.getState().pushToast('warning', 'No video track available yet', 'Try playing again or use 4K Sync.');
        }
      } catch {
        if (!warned) useRoomStore.getState().pushToast('error', 'Unable to capture this video', 'Try MP4/WebM or switch to 4K Sync.');
        warned = true;
      }
    };

    // Metadata can precede actual decoded frames or track creation. Retry on
    // each readiness event until one complete capture is available.
    const events = ['loadedmetadata', 'loadeddata', 'canplay', 'playing'] as const;
    events.forEach(event => video.addEventListener(event, capture));
    if (video.readyState >= 1) capture();

    return () => {
      events.forEach(event => video.removeEventListener(event, capture));
      onLocalStreamCaptured(null);
      session?.stop();
    };
  }, [isHost, localFileUrl, onLocalStreamCaptured, source.mode]);

  // Apply independent movie volume to <video>
  useEffect(() => {
    const video = htmlVideoRef.current;
    if (!video) return;
    video.volume = movieVolume;
    video.muted = movieMuted;
  }, [movieMuted, movieVolume, isHtml5Mode, showRemoteStream, localFileUrl]);

  const needsGuestLocalFile = source.mode === 'local-sync' && !localFileUrl;
  const waitingForRemoteStream = showRemoteStream && !remoteMovieStream;

  return (
    <div
      className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-[#08080A] ${
        hideCursor ? 'cursor-none' : 'cursor-default'
      }`}
    >
      {/* Non-blocking warnings banner */}
      {(hostDisconnectedNotice || fingerprintWarning) && (
        <div className="pointer-events-auto absolute left-1/2 top-20 z-20 flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 items-start gap-2.5 rounded-xl border border-[#F59E0B]/30 bg-[#111114]/95 px-4 py-3 text-xs text-[#F59E0B] shadow-2xl backdrop-blur-xl">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-relaxed">
            {hostDisconnectedNotice ?? fingerprintWarning}
          </p>
        </div>
      )}

      {source.mode === 'none' && (
        <div className="mx-4 max-w-md rounded-2xl border border-white/10 bg-[#111114] p-7 text-center shadow-2xl shadow-black/70">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-[#F4F4F6]">
            <Film className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-[#F4F4F6]">No media loaded</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#8E8E98]">
            Load a YouTube link, stream a local file over WebRTC, or sync matching 4K local files with zero video bandwidth.
          </p>
          <button
            type="button"
            onClick={onOpenSourceModal}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#08080A] transition hover:bg-white/90"
          >
            Choose Media Source
          </button>
        </div>
      )}

      {source.mode === 'youtube' && (
        <div className="relative h-full w-full">
          <div ref={ytMountRef} className="h-full w-full" />
        </div>
      )}

      {isHtml5Mode && (
        <div className="relative flex h-full w-full items-center justify-center">
          <video
            ref={htmlVideoRef}
            playsInline
            controls={false}
            onTimeUpdate={(e) => {
              if (showRemoteStream) return;
              const el = e.currentTarget;
              setPlaybackState({
                currentTime: el.currentTime,
                duration: Number.isFinite(el.duration) ? el.duration : 0,
              });
            }}
            onLoadedMetadata={(e) => {
              if (showRemoteStream) return;
              const el = e.currentTarget;
              setPlaybackState({
                duration: Number.isFinite(el.duration) ? el.duration : 0,
              });
            }}
            onError={() => useRoomStore.getState().pushToast('error', 'Video playback failed', 'Try a supported MP4 or WebM file.')}
            onPlay={(e) => {
              setPlaybackState({ isPlaying: true });
              onPlayerEvent('play', e.currentTarget.currentTime);
            }}
            onPause={(e) => {
              setPlaybackState({ isPlaying: false });
              onPlayerEvent('pause', e.currentTarget.currentTime);
            }}
            onSeeked={(e) => {
              onPlayerEvent('seek', e.currentTarget.currentTime);
            }}
            onWaiting={(e) => {
              onPlayerEvent('buffering', e.currentTarget.currentTime);
            }}
            onCanPlay={(e) => {
              onPlayerEvent('buffered', e.currentTarget.currentTime);
            }}
            onPlaying={(e) => {
              onPlayerEvent('buffered', e.currentTarget.currentTime);
            }}
            className={`max-h-full max-w-full object-contain ${
              needsGuestLocalFile || waitingForRemoteStream ? 'opacity-20' : 'opacity-100'
            }`}
          />

          {needsGuestLocalFile && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
              <div className="max-w-md rounded-2xl border border-white/10 bg-[#111114] p-6 text-center shadow-2xl">
                <HardDrive className="mx-auto mb-3 h-7 w-7 text-[#F4F4F6]" />
                <h3 className="text-base font-semibold text-[#F4F4F6]">
                  Open your local copy for 4K Sync
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#8E8E98]">
                  Host selected <span className="font-mono text-[#F4F4F6]">{source.title}</span>. Choose your matching file to sync timestamps with zero video bandwidth.
                </p>
                <button
                  type="button"
                  onClick={onOpenSourceModal}
                  className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#08080A] transition hover:bg-white/90"
                >
                  Select Local File
                </button>
              </div>
            </div>
          )}

          {waitingForRemoteStream && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
              <div className="max-w-sm rounded-2xl border border-white/10 bg-[#111114] p-6 text-center shadow-2xl">
                <Radio className="mx-auto mb-3 h-7 w-7 animate-pulse text-[#F59E0B]" />
                <h3 className="text-base font-semibold text-[#F4F4F6]">
                  Connecting to host stream...
                </h3>
                <p className="mt-1.5 text-xs text-[#8E8E98]">
                  Waiting for WebRTC video frames from the host.
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
