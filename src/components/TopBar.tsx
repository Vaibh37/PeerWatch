import { useState } from 'react';
import {
  Check,
  Copy,
  Film,
  Headphones,
  LogOut,
  Mic,
  MicOff,
  Radio,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { buildInviteUrl } from '../lib/roomSecret';
import { useRoomStore } from '../store/useRoomStore';

interface TopBarProps {
  visible: boolean;
  isHost: boolean;
  onToggleMic: () => void;
  onOpenSourceModal: () => void;
  onLeave: () => void;
  onRetryRelay: () => void;
  onHoverChange: (hovering: boolean) => void;
}

export function TopBar({
  visible,
  isHost,
  onToggleMic,
  onOpenSourceModal,
  onLeave,
  onRetryRelay,
  onHoverChange,
}: TopBarProps) {
  const credentials = useRoomStore((s) => s.credentials);
  const localName = useRoomStore((s) => s.localName);
  const localMicOn = useRoomStore((s) => s.localMicOn);
  const localSpeaking = useRoomStore((s) => s.localSpeaking);
  const voiceVolume = useRoomStore((s) => s.voiceVolume);
  const setVoiceVolume = useRoomStore((s) => s.setVoiceVolume);
  const peers = useRoomStore((s) => s.peers);
  const connectionStatus = useRoomStore((s) => s.connectionStatus);
  const connectionDetail = useRoomStore((s) => s.connectionDetail);
  const syncStatus = useRoomStore((s) => s.syncStatus);
  const driftSeconds = useRoomStore((s) => s.driftSeconds);
  const streamStats = useRoomStore((s) => s.streamStats);
  const pushToast = useRoomStore((s) => s.pushToast);

  const [copied, setCopied] = useState(false);

  const peerList = Object.values(peers);
  const primaryPeer = peerList[0];
  const rttMs = primaryPeer?.rttMs ?? streamStats.rttMs;

  const handleCopyInvite = async () => {
    if (!credentials) return;
    const url = buildInviteUrl(credentials);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      pushToast('success', 'Invite link copied', `Room ${credentials.visualCode} link is on your clipboard.`);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast('warning', 'Copy failed', 'Copy the URL directly from your browser address bar.');
    }
  };

  const syncDotClass =
    connectionStatus === 'failed' || syncStatus === 'error'
      ? 'bg-[#EF4444]'
      : connectionStatus === 'connecting' || connectionStatus === 'reconnecting' ||
          syncStatus === 'syncing' ||
          syncStatus === 'buffering'
        ? 'bg-[#F59E0B]'
        : 'bg-[#22C55E]';

  const syncLabel =
    connectionStatus === 'failed'
      ? 'Disconnected'
      : connectionStatus === 'connecting'
        ? 'Waiting for partner'
        : connectionStatus === 'reconnecting'
        ? 'Reconnecting'
        : syncStatus === 'buffering'
          ? 'Buffering'
          : syncStatus === 'syncing'
            ? 'Syncing'
            : syncStatus === 'synced'
              ? 'Synced'
              : 'Ready';

  return (
    <header
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      className={`safe-top safe-x pointer-events-none fixed inset-x-0 top-0 z-30 flex justify-center transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        className={`flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#0C0C0E]/75 px-3 py-2 shadow-2xl shadow-black/60 backdrop-blur-xl ${
          visible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Left: Room Code + Sync Telemetry */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-[#F4F4F6] transition hover:bg-white/10"
            title="Copy encrypted invite link"
          >
            <span className="font-mono text-sm font-semibold tracking-widest tabular-nums">
              {credentials?.visualCode ?? '----'}
            </span>
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#22C55E]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#8E8E98]" />
            )}
          </button>

          <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs sm:flex">
            <span className={`h-2 w-2 rounded-full ${syncDotClass}`} />
            <span className="font-medium text-[#F4F4F6]">{syncLabel}</span>
            <span className="text-white/20">·</span>
            <span className="font-mono text-[#8E8E98] tabular-nums">
              {rttMs !== null ? `${rttMs}ms` : '--ms'}
            </span>
            <span className="text-white/20">·</span>
            <span className="font-mono text-[#8E8E98] tabular-nums">
              {Math.abs(driftSeconds).toFixed(2)}s
            </span>
            {connectionStatus === 'connected' && primaryPeer && streamStats.icePath && (
              <span title="Selected WebRTC ICE candidate path" data-testid="ice-path" className="font-medium text-[#8E8E98] whitespace-nowrap">
                · {streamStats.icePath === 'relay' ? 'TURN relay' : 'Direct P2P'}
              </span>
            )}
            {streamStats.degraded && (
              <span className="ml-1 inline-flex items-center gap-1 rounded-md bg-[#F59E0B]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#F59E0B]">
                <Radio className="h-3 w-3" />
                Adaptive
              </span>
            )}
          </div>
        </div>

        {/* Mobile connection status (desktop telemetry above). */}
        <div className="flex w-full items-center gap-2 text-xs text-[#F4F4F6] sm:hidden">
          <span className={`h-2 w-2 rounded-full ${syncDotClass}`} />
          <span>{syncLabel}</span>
          {connectionStatus === 'connected' && streamStats.icePath && (
            <span className="text-[#8E8E98]">· {streamStats.icePath === 'relay' ? 'TURN relay' : 'Direct P2P'}</span>
          )}
        </div>

        {/* Center: Participant Avatars with Live VAD Speaking Rings */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <div
              className={`flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs transition ${
                localSpeaking
                  ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#F4F4F6] ring-2 ring-[#22C55E]/50'
                  : 'border-white/10 bg-white/5 text-[#F4F4F6]'
              }`}
              title={`${localName}${isHost ? ' (Host)' : ''}`}
            >
              <span className="max-w-[72px] truncate font-medium">{localName}</span>
              {isHost && (
                <span className="rounded bg-white/15 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide">
                  Host
                </span>
              )}
            </div>

            {peerList.length === 0 ? (
              <div className="hidden items-center gap-1.5 rounded-full border border-dashed border-white/15 px-2.5 py-1 text-xs text-[#8E8E98] md:flex">
                <WifiOff className="h-3 w-3" />
                <span>Waiting for partner</span>
              </div>
            ) : (
              peerList.map((peer) => (
                <div
                  key={peer.id}
                  className={`flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs transition ${
                    peer.isSpeaking
                      ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#F4F4F6] ring-2 ring-[#22C55E]/50'
                      : 'border-white/10 bg-white/5 text-[#F4F4F6]'
                  }`}
                  title={`${peer.name}${peer.isHost ? ' (Host)' : ''}`}
                >
                  <Wifi className="h-3 w-3 text-[#22C55E]" />
                  <span className="max-w-[72px] truncate font-medium">{peer.name}</span>
                  {peer.isHost && (
                    <span className="rounded bg-white/15 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide">
                      Host
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Voice Controls, Source Picker, Leave */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMic}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition ${
              localMicOn
                ? 'border-[#22C55E]/40 bg-[#22C55E]/15 text-[#22C55E]'
                : 'border-white/10 bg-white/5 text-[#8E8E98] hover:bg-white/10 hover:text-[#F4F4F6]'
            }`}
            aria-label={localMicOn ? 'Mute microphone' : 'Enable voice chat'}
            title={localMicOn ? 'Mute microphone' : 'Enable voice chat'}
          >
            {localMicOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
          </button>

          <div
            className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 lg:flex"
            title="Partner Voice Volume"
          >
            <Headphones className="h-3.5 w-3.5 text-[#8E8E98]" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={voiceVolume}
              onChange={(e) => setVoiceVolume(Number(e.target.value))}
              aria-label="Voice volume"
              className="cinema-slider w-16"
            />
          </div>

          <button
            type="button"
            onClick={onOpenSourceModal}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-[#F4F4F6] transition hover:bg-white/10"
            title="Select or switch media source"
          >
            <Film className="h-4 w-4" />
            <span className="hidden sm:inline">Source</span>
          </button>

          <button
            type="button"
            onClick={onLeave}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444] transition hover:bg-[#EF4444]/20"
            aria-label="Leave room"
            title="Leave room"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
        {connectionStatus !== 'connected' && connectionDetail && (
          <div role="status" className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-xs text-[#8E8E98]">
            <span className="flex-1">{connectionDetail}</span>
            {(connectionStatus === 'failed' || (connectionStatus === 'connecting' && !connectionDetail.startsWith('Checking') && !connectionDetail.startsWith('TURN relay enabled'))) && (
              <button type="button" onClick={onRetryRelay} className="min-h-[44px] rounded-lg bg-white/10 px-3 font-medium text-[#F4F4F6] hover:bg-white/20">
                Retry with TURN
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
