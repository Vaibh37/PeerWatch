import { Check, Play, ShieldCheck } from 'lucide-react';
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
  const autoPause = useRoomStore((s) => s.autoPauseOnPartnerBuffer);
  const setAutoPause = useRoomStore((s) => s.setAutoPauseOnPartnerBuffer);

  const peerList = Object.values(peers);
  if (source.mode === 'none' || isPlaying || readyGateDismissed) {
    return null;
  }

  const allPeersReady = peerList.length > 0 && peerList.every((p) => p.isReady);
  const everyoneReady = localReady && (peerList.length === 0 || allPeersReady);

  return (
    <div className="pointer-events-auto mx-auto mb-3 w-full max-w-xl rounded-2xl border border-white/10 bg-[#0C0C0E]/85 px-4 py-3 shadow-2xl shadow-black/70 backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-[#F4F4F6]">
            {peerList.length === 0
              ? 'Waiting for your partner to join...'
              : everyoneReady
                ? 'Both participants are ready'
                : isHost
                  ? allPeersReady
                    ? 'Partner is ready — mark ready or start'
                    : 'Waiting for partner to be ready...'
                  : localReady
                    ? 'You are ready — waiting for host to start'
                    : 'Mark Ready when your stream is loaded'}
          </p>
          <label className="mt-1.5 inline-flex cursor-pointer items-center gap-2 text-xs text-[#8E8E98]">
            <input
              type="checkbox"
              checked={autoPause}
              onChange={(e) => setAutoPause(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-white/20 bg-[#111114] accent-white"
            />
            <ShieldCheck className="h-3.5 w-3.5 text-[#8E8E98]" />
            <span>Auto-pause if partner buffers or disconnects</span>
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleReady}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              localReady
                ? 'border border-[#22C55E]/40 bg-[#22C55E]/15 text-[#22C55E]'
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
