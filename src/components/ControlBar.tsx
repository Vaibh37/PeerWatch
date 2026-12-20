import {
  Headphones,
  Maximize,
  MessageSquare,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRoomStore } from '../store/useRoomStore';
import type { ReactionEmoji } from '../types';

const QUICK_REACTIONS: ReactionEmoji[] = ['❤️', '🔥', '🍿', '👏'];

interface ControlBarProps {
  visible: boolean;
  canControlPlayback: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSeekDelta: (delta: number) => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  onToggleFullscreen: () => void;
  onHoverChange: (hovering: boolean) => void;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ControlBar({
  visible,
  canControlPlayback,
  onTogglePlay,
  onSeek,
  onSeekDelta,
  onSendReaction,
  onToggleFullscreen,
  onHoverChange,
}: ControlBarProps) {
  const source = useRoomStore((s) => s.source);
  const isPlaying = useRoomStore((s) => s.isPlaying);
  const currentTime = useRoomStore((s) => s.currentTime);
  const duration = useRoomStore((s) => s.duration);
  const movieVolume = useRoomStore((s) => s.movieVolume);
  const movieMuted = useRoomStore((s) => s.movieMuted);
  const voiceVolume = useRoomStore((s) => s.voiceVolume);
  const setMovieVolume = useRoomStore((s) => s.setMovieVolume);
  const setMovieMuted = useRoomStore((s) => s.setMovieMuted);
  const setVoiceVolume = useRoomStore((s) => s.setVoiceVolume);
  const chatOpen = useRoomStore((s) => s.chatOpen);
  const setChatOpen = useRoomStore((s) => s.setChatOpen);
  const unreadChatCount = useRoomStore((s) => s.unreadChatCount);
  const isFullscreen = useRoomStore((s) => s.isFullscreen);

  const hasMedia = source.mode !== 'none';
  const safeDuration = duration > 0 ? duration : Math.max(currentTime, 1);

  return (
    <div
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      className={`safe-bottom safe-x pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        className={`w-full max-w-4xl rounded-2xl border border-white/10 bg-[#0C0C0E]/75 px-3 py-2.5 shadow-2xl shadow-black/60 backdrop-blur-xl ${
          visible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Scrub Bar */}
        {hasMedia && (
          <div className="mb-2 flex items-center gap-3 px-1">
            <span className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
              {formatDuration(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={safeDuration}
              step={0.5}
              value={Math.min(currentTime, safeDuration)}
              disabled={!canControlPlayback}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Playback timeline"
              className="cinema-slider flex-1 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
              {formatDuration(duration)}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Playback Controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!hasMedia || !canControlPlayback}
              onClick={onTogglePlay}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white text-[#08080A] transition hover:bg-white/90 disabled:opacity-40"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={canControlPlayback ? (isPlaying ? 'Pause (Space)' : 'Play (Space)') : 'Only the host controls playback'}
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
            </button>

            <button
              type="button"
              disabled={!hasMedia || !canControlPlayback}
              onClick={() => onSeekDelta(-10)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#F4F4F6] transition hover:bg-white/10 disabled:opacity-35"
              aria-label="Back 10 seconds"
              title="Back 10s (J / Left)"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={!hasMedia || !canControlPlayback}
              onClick={() => onSeekDelta(10)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#F4F4F6] transition hover:bg-white/10 disabled:opacity-35"
              aria-label="Forward 10 seconds"
              title="Forward 10s (L / Right)"
            >
              <RotateCw className="h-4 w-4" />
            </button>

            {/* Independent Movie Volume */}
            <div className="ml-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMovieMuted(!movieMuted)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#F4F4F6] transition hover:bg-white/10"
                aria-label={movieMuted ? 'Unmute movie' : 'Mute movie'}
                title="Movie Volume (M)"
              >
                {movieMuted || movieVolume === 0 ? (
                  <VolumeX className="h-4 w-4 text-[#EF4444]" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={movieMuted ? 0 : movieVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMovieVolume(v);
                  if (v > 0 && movieMuted) setMovieMuted(false);
                }}
                aria-label="Movie volume"
                className="cinema-slider hidden w-20 sm:block"
              />
            </div>

            {/* Mobile Voice Volume */}
            <div className="flex items-center gap-1 lg:hidden" title="Voice Volume">
              <Headphones className="h-3.5 w-3.5 text-[#8E8E98]" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={voiceVolume}
                onChange={(e) => setVoiceVolume(Number(e.target.value))}
                aria-label="Voice volume"
                className="cinema-slider w-14"
              />
            </div>
          </div>

          {/* Right: Reactions, Chat, Fullscreen */}
          <div className="flex items-center gap-1">
            <div className="hidden items-center gap-0.5 rounded-xl border border-white/10 bg-white/5 p-0.5 md:flex">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSendReaction(emoji)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-sm transition hover:bg-white/10"
                  aria-label={`React with ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setChatOpen(!chatOpen)}
              className={`relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition ${
                chatOpen
                  ? 'bg-white text-[#08080A]'
                  : 'text-[#F4F4F6] hover:bg-white/10'
              }`}
              aria-label="Toggle chat"
              title="Toggle chat (C)"
            >
              <MessageSquare className="h-4 w-4" />
              {unreadChatCount > 0 && !chatOpen && (
                <span className="absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#22C55E] px-1 font-mono text-[10px] font-bold text-[#08080A] tabular-nums">
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#F4F4F6] transition hover:bg-white/10"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title="Fullscreen (F)"
            >
              {isFullscreen ? (
                <Minimize className="h-4 w-4" />
              ) : (
                <Maximize className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
