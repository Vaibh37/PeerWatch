import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Link2, LogOut, Settings2 } from 'lucide-react';
import { buildInviteUrl } from '../lib/roomSecret';
import { useRoomStore } from '../store/useRoomStore';

interface TopBarProps {
  visible: boolean;
  isHost: boolean;
  onLeave: () => void;
  onRetryRelay: () => void;
  onRetryDirect: () => void;
  onToggleReady: () => void;
  onHoverChange: (hovering: boolean) => void;
}

function initials(name: string): string {
  return Array.from(name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] ?? '').join('').toLocaleUpperCase()).slice(0, 2).join('') || '?';
}

function Presence({ name, host, speaking, waiting = false }: { name: string; host?: boolean; speaking?: boolean; waiting?: boolean }) {
  return (
    <div className="pw-presence-person" title={waiting ? 'Waiting for your partner' : `${name}${host ? ' (Host)' : ''}`}>
      <div className={`pw-avatar ${speaking ? 'is-speaking' : ''} ${waiting ? 'is-waiting' : ''}`} aria-hidden="true">
        {waiting ? '+' : initials(name)}
      </div>
      <div className="pw-presence-name">
        <span className="truncate">{name}</span>
        {host && <span className="pw-host-label">Host</span>}
      </div>
    </div>
  );
}

export function TopBar({ visible, isHost, onLeave, onRetryRelay, onRetryDirect, onToggleReady, onHoverChange }: TopBarProps) {
  const credentials = useRoomStore((s) => s.credentials);
  const localName = useRoomStore((s) => s.localName);
  const localSpeaking = useRoomStore((s) => s.localSpeaking);
  const peers = useRoomStore((s) => s.peers);
  const connectionStatus = useRoomStore((s) => s.connectionStatus);
  const connectionDetail = useRoomStore((s) => s.connectionDetail);
  const syncStatus = useRoomStore((s) => s.syncStatus);
  const driftSeconds = useRoomStore((s) => s.driftSeconds);
  const streamStats = useRoomStore((s) => s.streamStats);
  const movieVolume = useRoomStore((s) => s.movieVolume);
  const movieMuted = useRoomStore((s) => s.movieMuted);
  const voiceVolume = useRoomStore((s) => s.voiceVolume);
  const setMovieVolume = useRoomStore((s) => s.setMovieVolume);
  const setMovieMuted = useRoomStore((s) => s.setMovieMuted);
  const setVoiceVolume = useRoomStore((s) => s.setVoiceVolume);
  const pushToast = useRoomStore((s) => s.pushToast);
  const autoPause = useRoomStore((s) => s.autoPauseOnPartnerBuffer);
  const setAutoPause = useRoomStore((s) => s.setAutoPauseOnPartnerBuffer);
  const localReady = useRoomStore((s) => s.localReady);
  const readyGateDismissed = useRoomStore((s) => s.readyGateDismissed);
  const [copied, setCopied] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);

  const peerList = Object.values(peers);
  const rttMs = peerList[0]?.rttMs ?? streamStats.rttMs;
  const needsAttention = connectionStatus === 'failed' || connectionStatus === 'reconnecting';
  const canRetry = connectionStatus === 'failed' || (connectionStatus === 'connecting' && connectionDetail && !connectionDetail.startsWith('Checking') && !connectionDetail.startsWith('TURN relay enabled'));
  const showConnectionAlert = needsAttention || Boolean(canRetry && connectionDetail && /failed|rejected|timed out|error|retry/i.test(connectionDetail));
  const label = connectionStatus === 'failed' ? 'Disconnected'
    : connectionStatus === 'reconnecting' ? 'Reconnecting'
    : connectionStatus !== 'connected' || peerList.length === 0 ? 'Waiting for partner'
    : syncStatus === 'error' ? 'Sync issue'
    : syncStatus === 'buffering' ? 'Buffering'
    : syncStatus === 'syncing' ? 'Syncing'
    : syncStatus === 'synced' ? 'In sync'
    : 'Connected';
  const tone = connectionStatus === 'failed' || syncStatus === 'error' ? 'error'
    : connectionStatus !== 'connected' || peerList.length === 0 || syncStatus === 'buffering' || syncStatus === 'syncing' ? 'pending'
    : 'connected';

  const handleCopyInvite = async () => {
    if (!credentials) return;
    try {
      await navigator.clipboard.writeText(buildInviteUrl(credentials));
      setCopied(true);
      pushToast('success', 'Invite link copied', 'Share it with your partner.');
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast('warning', 'Copy failed', 'Copy the URL directly from your browser address bar.');
    }
  };

  return (
    <header className={`pw-header ${visible ? '' : 'pw-controls-hidden'}`} onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHoverChange(true); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') onHoverChange(false); }}>
      <div className="pw-header-line">
        <span className="pw-wordmark">PeerWatch</span>
        <div className="pw-header-actions">
          <button type="button" className="pw-invite-button" onClick={() => void handleCopyInvite()} title={`Copy encrypted invite link. Room ${credentials?.visualCode ?? ''}`}>
            {copied ? <Check size={19} /> : <Link2 size={19} />}
            <span>{copied ? 'Copied' : 'Invite to room'}</span>
          </button>
          <button type="button" className="pw-icon-button pw-leave" onClick={onLeave} aria-label="Leave room" title="Leave room"><LogOut size={20} /></button>
        </div>
      </div>

      <div className="pw-presence-row">
        <div className="pw-presence-group">
          <Presence name={localName} host={isHost} speaking={localSpeaking} />
          {peerList.length ? peerList.map((peer) => <Presence key={peer.id} name={peer.name} host={peer.isHost} speaking={peer.isSpeaking} />) : <Presence name="Partner" waiting />}
        </div>
        <button type="button" className={`pw-connection-button is-${tone}`} onClick={() => { setSettingsOpen((v) => !v); onHoverChange(!settingsOpen); }} aria-expanded={settingsOpen} aria-controls="pw-room-settings" title="Connection and audio settings" aria-label={`Connection and audio settings: ${label}`}>
          <span className="pw-connection-label">{label}</span>
          <Settings2 size={16} className="pw-connection-icon" aria-hidden="true" />
        </button>
      </div>

      <div id="pw-relay-verification" />

      {showConnectionAlert && connectionDetail && (
        <div role="status" className="pw-connection-alert">
          <span>{connectionDetail}</span>
          {canRetry && <div className="flex flex-wrap gap-3"><button type="button" onClick={onRetryDirect} className="pw-text-button">Retry direct</button><button type="button" onClick={onRetryRelay} className="pw-text-button">Retry with TURN</button></div>}
        </div>
      )}

      {settingsOpen && (
        <section id="pw-room-settings" className="pw-room-settings" aria-label="Room settings">
          <div className="pw-settings-title">
            <h2>Room settings</h2>
            <button className="pw-icon-button" onClick={() => { setSettingsOpen(false); onHoverChange(false); }} aria-label="Close room settings" type="button"><ChevronDown size={19} /></button>
          </div>
          <div className="pw-setting-details" role="status">
            <span>Room {credentials?.visualCode ?? 'unavailable'}</span>
            <span>{rttMs !== null ? `${rttMs} ms latency` : 'Latency unavailable'}</span>
            <span>{Math.abs(driftSeconds).toFixed(2)}s drift</span>
            {connectionStatus === 'connected' && streamStats.icePath && <span data-testid="ice-path">{streamStats.icePath === 'relay' ? 'TURN relay' : 'Direct P2P'}{streamStats.degraded ? ', adaptive quality' : ''}</span>}
          </div>
          {connectionDetail && !showConnectionAlert && <p className="pw-settings-note">{connectionDetail}</p>}
          <label className="pw-volume-setting">Movie volume
            <input className="cinema-slider" type="range" min={0} max={1} step={0.05} value={movieMuted ? 0 : movieVolume} onChange={(e) => { const value = Number(e.target.value); setMovieVolume(value); if (value > 0 && movieMuted) setMovieMuted(false); }} aria-label="Movie volume" />
          </label>
          <label className="pw-volume-setting">Partner voice
            <input className="cinema-slider" type="range" min={0} max={1} step={0.05} value={voiceVolume} onChange={(e) => setVoiceVolume(Number(e.target.value))} aria-label="Voice volume" />
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <input type="checkbox" checked={autoPause} onChange={(e) => setAutoPause(e.target.checked)} className="h-4 w-4 shrink-0 accent-white" />
            <span>Auto-pause if partner buffers or disconnects</span>
          </label>
          {!isHost && localReady && !readyGateDismissed && (
            <button type="button" className="pw-text-button" onClick={onToggleReady}>Mark not ready</button>
          )}
          {canRetry && !showConnectionAlert && <div className="flex flex-wrap gap-3"><button type="button" onClick={onRetryDirect} className="pw-text-button">Retry direct</button><button type="button" onClick={onRetryRelay} className="pw-text-button">Retry with TURN</button></div>}
        </section>
      )}
    </header>
  );
}
