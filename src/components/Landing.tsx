import { useEffect, useState } from 'react';
import { loadTurnstile } from '../lib/turnstile';
import { ArrowRight, Lock, Plus, Shield } from 'lucide-react';
import {
  buildInviteUrl,
  createRoomCredentials,
  parseRoomInvite,
  inviteRequestsRelay,
  setRelayPreference,
} from '../lib/roomSecret';
import { useRoomStore } from '../store/useRoomStore';
import type { RoomCredentials } from '../types';

interface LandingProps {
  initialInviteFragment: string | null;
  onEnterRoom: (credentials: RoomCredentials, displayName: string) => void;
}

export function Landing({ initialInviteFragment, onEnterRoom }: LandingProps) {
  const [displayName, setDisplayName] = useState('');
  const [inviteInput, setInviteInput] = useState(initialInviteFragment ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [relayPreferred, setRelayPreferred] = useState(() => inviteRequestsRelay(window.location.href));
  const pushToast = useRoomStore((s) => s.pushToast);

  useEffect(() => {
    // Preload the real provider script during landing; do not request credentials
    // or solve a challenge until the user actually joins a room.
    if (import.meta.env.VITE_TURNSTILE_SITE_KEY) void loadTurnstile().catch(() => {});
  }, []);

  const resolvedName = displayName.trim() || 'Guest';

  const handleCreateRoom = async () => {
    setBusy(true);
    setError(null);
    try {
      const credentials = await createRoomCredentials();
      setRelayPreference(relayPreferred);
      const inviteUrl = buildInviteUrl(credentials);
      onEnterRoom(credentials, resolvedName);
      // Clipboard permission or a stalled platform clipboard must never block joining.
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(inviteUrl).then(() => {
          const state = useRoomStore.getState();
          if (state.credentials?.roomId === credentials.roomId) {
            pushToast('success', 'Invite link copied', 'Share it with your partner.');
          }
        }).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const parsed = await parseRoomInvite(inviteInput);
      if (!parsed) {
        setError(
          'Paste a full PeerWatch invite link or fragment (format: #CODE.secret).'
        );
        return;
      }
      setRelayPreference(relayPreferred || inviteRequestsRelay(inviteInput));
      onEnterRoom(parsed, resolvedName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex h-full w-full items-center justify-center overflow-y-auto bg-[#08080A] px-4 py-8">
      <div className="w-full max-w-md space-y-6">
        {/* Minimal Brand Header */}
        <div className="text-center">
          <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#111114] px-3 py-1 text-[11px] font-medium text-[#8E8E98]">
            <Lock className="h-3 w-3 text-[#22C55E]" />
            <span>Zero-Login · Private Rooms · E2E Signaling</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#F4F4F6]">
            PeerWatch
          </h1>
          <p className="mt-1.5 text-sm text-[#8E8E98]">
            Private two-person watch party over WebRTC, with relay fallback.
          </p>
        </div>

        {/* Main Card */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#111114] p-5 shadow-2xl shadow-black/70">
          <label className="block text-xs font-medium text-[#8E8E98]">
            Display name
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Alex"
              maxLength={24}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#08080A] px-3.5 text-sm text-[#F4F4F6] placeholder-[#8E8E98]/60 outline-none focus:border-white/30"
            />
          </label>

          <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
            <input type="checkbox" checked={relayPreferred}
              onChange={(e) => setRelayPreferred(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-white" />
            <span>
              <span className="block text-sm font-medium text-[#F4F4F6]">Use TURN relay</span>
              <span className="block text-xs text-[#8E8E98]">Recommended if mobile data or different networks drop the connection.</span>
            </span>
          </label>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreateRoom()}
            className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#08080A] transition hover:bg-white/90 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Start Private Room
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] uppercase tracking-wider text-[#8E8E98]">
              or join invite
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={(e) => void handleJoinRoom(e)} className="space-y-3">
            <input
              type="text"
              value={inviteInput}
              onChange={(e) => {
                setInviteInput(e.target.value);
                if (inviteRequestsRelay(e.target.value)) setRelayPreferred(true);
                if (error) setError(null);
              }}
              placeholder="Paste full invite link or #K7X2.secret..."
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#08080A] px-3.5 font-mono text-xs text-[#F4F4F6] placeholder-[#8E8E98]/60 outline-none focus:border-white/30"
            />
            {error && <p className="text-xs text-[#EF4444]">{error}</p>}
            <button
              type="submit"
              disabled={busy || !inviteInput.trim()}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-[#F4F4F6] transition hover:bg-white/10 disabled:opacity-40"
            >
              <span>Join Room</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>

        {/* Transparent Privacy Note */}
        <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.06] bg-[#111114]/60 px-3.5 py-3 text-[11px] leading-relaxed text-[#8E8E98]">
          <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8E8E98]" />
          <p>
            <strong className="font-medium text-[#F4F4F6]">Privacy:</strong> No PeerWatch accounts or analytics; chat is memory-only. Third-party services may receive network metadata. Room secrets stay in the URL fragment (<code className="font-mono">#</code>) and are never sent to a server. Encrypted WebRTC handshakes use public Nostr relays; Google fonts and YouTube embeds may contact Google; Cloudflare Turnstile verifies relay access, and TURN relays can carry encrypted WebRTC traffic if a direct path is unavailable.
          </p>
        </div>
      </div>
    </main>
  );
}
