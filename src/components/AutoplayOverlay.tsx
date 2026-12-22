import { Play, Volume2 } from 'lucide-react';

interface AutoplayOverlayProps {
  visible: boolean;
  onUnlock: () => void;
}

export function AutoplayOverlay({ visible, onUnlock }: AutoplayOverlayProps) {
  if (!visible) return null;

  return (
    <div className="pw-autoplay-overlay absolute inset-0 z-30 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="pw-autoplay-card mx-4 max-w-sm rounded-lg border border-white/10 bg-[#111114] p-6 text-center shadow-2xl shadow-black/80">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-[#F4F4F6]">
          <Volume2 className="h-6 w-6" />
        </div>
        <h2 className="text-base font-semibold text-[#F4F4F6]">
          Click to join synced playback
        </h2>
        <p className="mt-1.5 text-sm text-[#8E8E98]">
          Your browser paused autoplay with sound. Tap below to resume in sync with the host.
        </p>
        <button
          type="button"
          onClick={onUnlock}
          className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#08080A] transition hover:bg-white/90"
        >
          <Play className="h-4 w-4 fill-current" />
          Resume &amp; Sync
        </button>
      </div>
    </div>
  );
}
