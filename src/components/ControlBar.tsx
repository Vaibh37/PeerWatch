import type { CSSProperties, ReactNode } from 'react';
import { Maximize, Minimize, Mic, MicOff, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { useRoomStore } from '../store/useRoomStore';

interface ControlBarProps {
  visible: boolean;
  cinemaActions?: ReactNode;
  canControlPlayback: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSeekDelta: (delta: number) => void;
  onToggleMic: () => void;
  onToggleFullscreen: () => void;
  onHoverChange: (hovering: boolean) => void;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hrs > 0 ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}` : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ControlBar({ visible, cinemaActions, canControlPlayback, onTogglePlay, onSeek, onSeekDelta, onToggleMic, onToggleFullscreen, onHoverChange }: ControlBarProps) {
  const mode = useRoomStore((s) => s.source.mode);
  const isPlaying = useRoomStore((s) => s.isPlaying);
  const currentTime = useRoomStore((s) => s.currentTime);
  const duration = useRoomStore((s) => s.duration);
  const movieVolume = useRoomStore((s) => s.movieVolume);
  const movieMuted = useRoomStore((s) => s.movieMuted);
  const setMovieMuted = useRoomStore((s) => s.setMovieMuted);
  const micOn = useRoomStore((s) => s.localMicOn);
  const isFullscreen = useRoomStore((s) => s.isFullscreen);

  const hasMedia = mode !== 'none';
  const canPlay = hasMedia && canControlPlayback;
  const safeDuration = duration > 0 ? duration : Math.max(currentTime, 1);
  const progress = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));

  return (
    <div className={`pw-transport ${visible ? '' : 'pw-controls-hidden'}`} onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHoverChange(true); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') onHoverChange(false); }}>
      {hasMedia && <div className="pw-timeline">
        <span>{formatDuration(currentTime)}</span>
        <input type="range" min={0} max={safeDuration} step={0.5} value={Math.min(currentTime, safeDuration)} disabled={!canControlPlayback} onChange={(e) => onSeek(Number(e.target.value))} aria-label="Playback timeline" aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(duration)}`} className="cinema-slider pw-progress-slider" style={{ '--pw-progress': `${progress}%` } as CSSProperties} />
        <span>{formatDuration(duration)}</span>
      </div>}
      <div className={`pw-transport-rail ${cinemaActions ? 'has-cinema-actions' : ''}`}>
      <div className="pw-transport-buttons" role="group" aria-label="Playback controls">
        <button type="button" disabled={!canPlay} onClick={() => onSeekDelta(-10)} className="pw-icon-button" aria-label="Back 10 seconds" title="Back 10s (J / Left)"><span className="pw-seek-icon" aria-hidden="true"><RotateCcw size={25} /><span>10</span></span></button>
        <button type="button" disabled={!canPlay} onClick={onTogglePlay} className="pw-play-button" aria-label={isPlaying ? 'Pause' : 'Play'} title={canControlPlayback ? (isPlaying ? 'Pause (Space)' : 'Play (Space)') : 'Only the host controls playback'}>{isPlaying ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}</button>
        <button type="button" disabled={!canPlay} onClick={() => onSeekDelta(10)} className="pw-icon-button" aria-label="Forward 10 seconds" title="Forward 10s (L / Right)"><span className="pw-seek-icon" aria-hidden="true"><RotateCw size={25} /><span>10</span></span></button>
        <button type="button" onClick={onToggleMic} className={`pw-icon-button ${micOn ? 'pw-mic-active' : ''}`} aria-pressed={micOn} aria-label={micOn ? 'Mute microphone' : 'Enable voice chat'} title={micOn ? 'Mute microphone' : 'Enable voice chat'}>{micOn ? <Mic size={23} /> : <MicOff size={23} />}</button>
        <button type="button" onClick={() => setMovieMuted(!movieMuted)} className="pw-icon-button" aria-label={movieMuted ? 'Unmute movie' : 'Mute movie'} title="Movie Volume (M)" aria-pressed={movieMuted}>{movieMuted || movieVolume === 0 ? <VolumeX size={23} /> : <Volume2 size={23} />}</button>
        <button type="button" onClick={onToggleFullscreen} className="pw-icon-button" aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title="Fullscreen (F)">{isFullscreen ? <Minimize size={23} /> : <Maximize size={23} />}</button>
      </div>
      {cinemaActions && <div className="pw-cinema-actions" role="group" aria-label="Room controls">{cinemaActions}</div>}
      </div>
    </div>
  );
}
