import { useEffect, useState } from 'react';
import { loadTurnstile } from '../lib/turnstile';
import { ArrowRight, ChevronDown, Lock, Plus, Shield } from 'lucide-react';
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
    // Only preload the provider when the user explicitly chooses relay mode.
    // Normal room creation never contacts Turnstile unless a relay is needed.
    if (relayPreferred && import.meta.env.VITE_TURNSTILE_SITE_KEY) void loadTurnstile().catch(() => {});
  }, [relayPreferred]);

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
    <main className="pw-landing">
      <div className="pw-landing-layout">
        <div className="pw-landing-intro">
          <h1 className="pw-landing-brand">PeerWatch<span aria-hidden="true">.</span></h1>
          <p className="pw-landing-headline">Different places.<br />Same movie.</p>
          <p className="pw-landing-description">A private watch party for two. Watch in sync, talk and react together — no account required.</p>
          <div className="pw-landing-privacy"><Lock size={15} /> <span>Private rooms · Encrypted signaling</span></div>
        </div>
        <div className="pw-landing-form">
          <label className="pw-field-label">
            Display name
            <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Alex" maxLength={24} autoComplete="nickname" />
          </label>
          <button type="button" disabled={busy} onClick={() => void handleCreateRoom()} className="pw-primary-button"><Plus size={19} /> Start Private Room</button>

          <div className="pw-form-divider"><span>or join an invite</span></div>
          <form onSubmit={(e) => void handleJoinRoom(e)} className="pw-join-form">
            <label className="pw-field-label">
              Invite link
              <input type="text" value={inviteInput} onChange={(e) => { setInviteInput(e.target.value); if (inviteRequestsRelay(e.target.value)) setRelayPreferred(true); if (error) setError(null); }} placeholder="Paste full invite link or #CODE.secret..." autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </label>
            {error && <p role="alert" className="pw-form-error">{error}</p>}
            <button type="submit" disabled={busy || !inviteInput.trim()} className="pw-secondary-button"><span>Join Room</span><ArrowRight size={19} /></button>
          </form>

          <label className="pw-relay-option">
            <input type="checkbox" checked={relayPreferred} onChange={(e) => setRelayPreferred(e.target.checked)} />
            <span><strong>Use TURN relay</strong><small>Optional: force relay for restrictive networks. Direct connections are tried automatically otherwise.</small></span>
          </label>

          <details className="pw-privacy-disclosure">
            <summary><Shield size={16} /> Privacy & connection details <ChevronDown size={16} /></summary>
            <p>No PeerWatch accounts or analytics; chat is memory-only. Third-party services may receive network metadata. Room secrets stay in the URL fragment (<code>#</code>) and are never sent to a server. Encrypted WebRTC handshakes use public Nostr relays; Google fonts and YouTube embeds may contact Google; Cloudflare Turnstile verifies relay access, and TURN relays can carry encrypted WebRTC traffic if a direct path is unavailable.</p>
          </details>
        </div>
      </div>
    </main>
  );
}
