import { useEffect, useState } from 'react';
import { loadTurnstile } from '../lib/turnstile';
import { ArrowRight, ChevronDown, Lock, Sparkles } from 'lucide-react';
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
  onEnterRoom: (credentials: RoomCredentials, displayName: string, expectsPartner: boolean) => void;
}

export function Landing({ initialInviteFragment, onEnterRoom }: LandingProps) {
  const [displayName, setDisplayName] = useState('');
  const [inviteInput, setInviteInput] = useState(initialInviteFragment ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'create' | 'join' | null>(null);
  const busy = busyAction !== null;
  const [relayPreferred, setRelayPreferred] = useState(() => inviteRequestsRelay(window.location.href));
  const pushToast = useRoomStore((s) => s.pushToast);

  useEffect(() => {
    // Only preload the provider when the user explicitly chooses relay mode.
    // Normal room creation never contacts Turnstile unless a relay is needed.
    if (relayPreferred && import.meta.env.VITE_TURNSTILE_SITE_KEY) void loadTurnstile().catch(() => {});
  }, [relayPreferred]);

  const resolvedName = displayName.trim() || 'Guest';

  const handleCreateRoom = async () => {
    setBusyAction('create');
    setError(null);
    try {
      const credentials = await createRoomCredentials();
      setRelayPreference(relayPreferred);
      const inviteUrl = buildInviteUrl(credentials);
      onEnterRoom(credentials, resolvedName, false);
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
      setBusyAction(null);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('join');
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
      onEnterRoom(parsed, resolvedName, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <main className="pw-landing">
      <aside className="pw-landing-credit">
        <a href="https://x.com/Likitha_3126" target="_blank" rel="noopener noreferrer"
          aria-label="With gratitude to Likitha, view @Likitha_3126 on X">
          <span className="pw-credit-orb" aria-hidden="true">
            <span className="pw-credit-orbit" />
            <Sparkles size={16} strokeWidth={1.5} />
          </span>
          <span className="pw-credit-copy">
            <span className="pw-credit-kicker">With gratitude</span>
            <strong className="pw-credit-handle">@Likitha_3126</strong>
          </span>
        </a>
      </aside>
      <div className="pw-landing-layout">
        <div className="pw-landing-intro">
          <h1 className="pw-landing-brand">PeerWatch</h1>
          <p className="pw-landing-headline">Different places.<br />Same movie.</p>
          <p className="pw-landing-description">Watch in sync, talk, and react in a private room for two. No account needed.</p>
          <div className="pw-landing-privacy"><Lock size={15} /> <span>Private rooms with encrypted signaling</span></div>
        </div>
        <div className="pw-landing-form">
          <label className="pw-field-label">
            Display name
            <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Alex" maxLength={24} autoComplete="nickname" />
          </label>
          <button type="button" disabled={busy} onClick={() => void handleCreateRoom()} className="pw-primary-button">{busyAction === 'create' ? 'Creating room…' : 'Start Private Room'} <ArrowRight size={18} aria-hidden="true" /></button>

          <div className="pw-form-divider"><span>or</span></div>
          <form onSubmit={(e) => void handleJoinRoom(e)} className="pw-join-form">
            <label className="pw-field-label">
              Invite link
              <input type="text" value={inviteInput} onChange={(e) => { setInviteInput(e.target.value); if (inviteRequestsRelay(e.target.value)) setRelayPreferred(true); if (error) setError(null); }} placeholder="Paste full invite link or #CODE.secret..." autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </label>
            {error && <p role="alert" className="pw-form-error">{error}</p>}
            <button type="submit" disabled={busy || !inviteInput.trim()} className="pw-secondary-button"><span>{busyAction === 'join' ? 'Joining room…' : 'Join Room'}</span><ArrowRight size={18} aria-hidden="true" /></button>
          </form>

          <label className="pw-relay-option">
            <input type="checkbox" checked={relayPreferred} onChange={(e) => setRelayPreferred(e.target.checked)} />
            <span><strong>Use TURN relay</strong><small>Use only if a direct connection is unavailable.</small></span>
          </label>

          <details className="pw-privacy-disclosure">
            <summary>Privacy & connection details <ChevronDown size={16} /></summary>
            <p>No accounts or analytics. Chat is cleared when you leave. Third-party services may receive network metadata. Room secrets stay in the URL fragment (<code>#</code>) and are never sent to a server. Encrypted WebRTC handshakes use public Nostr relays; Google fonts and YouTube embeds may contact Google; Cloudflare Turnstile verifies relay access, and TURN relays can carry encrypted WebRTC traffic if a direct path is unavailable.</p>
          </details>
        </div>
      </div>
    </main>
  );
}
