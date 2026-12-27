import { Check, Play } from 'lucide-react';
import { useRoomStore } from '../store/useRoomStore';

interface ReadyBannerProps {
  isHost: boolean;
  onToggleReady: () => void;
  onStartNow: () => void;
}

export function ReadyBanner({
  isHost,
  onToggleReady,
  onStartNow,
}: ReadyBannerProps) {
  const source = useRoomStore((s) => s.source);
  const isPlaying = useRoomStore((s) => s.isPlaying);
  const localReady = useRoomStore((s) => s.localReady);
  const readyGateDismissed = useRoomStore((s) => s.readyGateDismissed);
  const peers = useRoomStore((s) => s.peers);

  const peerList = Object.values(peers);
  if (source.mode === 'none' || isPlaying || readyGateDismissed || (!isHost && localReady)) {
    return null;
  }

  const allPeersReady = peerList.length > 0 && peerList.every((p) => p.isReady);
  const everyoneReady = localReady && (peerList.length === 0 || allPeersReady);

  return (
    <div className="pw-ready-banner">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-[#F4F4F6]">
            {peerList.length === 0
              ? 'Waiting for your partner to join'
              : everyoneReady
                ? 'Both participants are ready'
                : isHost
                  ? allPeersReady
                    ? 'Partner is ready. Mark ready or start.'
                    : 'Waiting for your partner'
                  : 'Mark ready when your video is loaded'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleReady}
            aria-pressed={localReady}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              localReady
                ? 'border border-white/40 bg-white/10 text-white'
                : 'border border-white/10 bg-white/5 text-[#F4F4F6] hover:bg-white/10'
            }`}
          >
            <Check className="h-4 w-4" />
            {localReady ? 'Ready' : 'I’m Ready'}
          </button>

          {isHost && (
            <button
              type="button"
              onClick={onStartNow}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#08080A] transition hover:bg-white/90"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {everyoneReady ? 'Start Playback' : 'Start Now'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
