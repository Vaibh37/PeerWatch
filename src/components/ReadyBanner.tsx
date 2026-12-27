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
    <div className={`pw-ready-banner ${isHost ? 'is-host' : 'is-guest'}`}>
      <div className="pw-ready-layout">
        <div className="pw-ready-copy">
          <p>
            {peerList.length === 0
              ? 'Waiting for your partner to join'
              : everyoneReady
                ? 'Both participants are ready'
                : isHost
                  ? allPeersReady
                    ? 'Partner is ready. Start when you are.'
                    : 'Waiting for your partner'
                  : 'Mark ready when your video is loaded.'}
          </p>
        </div>

        <div className="pw-ready-actions">
          <button
            type="button"
            onClick={onToggleReady}
            aria-pressed={localReady}
            className="pw-secondary-button pw-button-compact pw-ready-button"
          >
            <Check className="h-4 w-4" />
            {localReady ? 'Ready' : 'I’m Ready'}
          </button>

          {isHost && (
            <button
              type="button"
              onClick={onStartNow}
              className="pw-primary-button pw-button-compact"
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
