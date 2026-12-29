# PeerWatch

Zero-login, zero-backend, 100% client-side peer-to-peer watch party built for two people watching together across different cities, Wi-Fi networks, and 4G/5G mobile data.

## Key Capabilities

- **Secure Room Invitations:** Generates a 128-bit cryptographic secret (`crypto.getRandomValues`) paired with a 4-character human-readable code (`#K7X2.<base64url_secret>`). Secrets remain exclusively in the URL fragment (`#`) and are never sent to any HTTP server. Trystero room IDs are derived via SHA-256 and signaling is end-to-end encrypted using the secret as the room password.
- **Runtime P2P Validation & Host Epochs:** Every incoming Trystero message (`pw-sync`, `pw-source`, `pw-state-req`, `pw-presence`, `pw-chat`, `pw-react`) passes through strict runtime schema validation (`src/lib/p2pValidation.ts`) before touching application state. Monotonic `hostEpoch` values increment on failover so stale/reconnecting prior hosts can never overwrite the active host's state.
- **Three Video Modes:**
  1. **YouTube Sync** — Supports `watch?v=`, `youtu.be/`, `shorts/`, `embed/`, `live/`, `m.youtube.com`, and raw 11-char IDs with hidden native chrome and dynamic discrete-rate drift handling.
  2. **Local File Stream (Direct P2P)** — Feature-detects `captureStream()`, isolates movie audio from microphone audio, monitors `RTCPeerConnection.getStats()` every 3s, and gracefully adapts video bitrate via `RTCRtpSender.setParameters()` when packet loss > 5% or RTT spikes.
  3. **Local File Sync (4K Mode)** — Zero video bandwidth. Computes a fast partial SHA-256 fingerprint (first 1MB + last 1MB + size + duration) in <50ms to verify matching files and warns non-blockingly on mismatches or `.mkv` codec limitations.
- **Voice Chat with Live VAD:** Captures mic with `echoCancellation`, `noiseSuppression`, and `autoGainControl`, independent Movie & Voice volume sliders, and real Web Audio API `AnalyserNode` RMS speaking rings.
- **Two-Person Ergonomics:** Explicit Ready check before playback, toggleable auto-pause on partner buffering/disconnect, 2500ms cinema auto-hide, mobile safe-area insets, and CSS viewport-fill fullscreen fallback for iOS Safari.

## Local Setup & Verification

Use Node.js 22.12+ (22.x), 24.x or 26+. PeerWatch 2.1 uses Trystero 0.27 and a new signaling namespace; both participants must use the same app version. Create a fresh invitation after upgrading.

```bash
npm ci
npm run dev
```

```bash
npm audit --audit-level=low
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

To exercise the public production site with synthetic video and microphone fixtures instead of a local relay, run `PEERWATCH_LIVE_URL=https://peerwatch.vercel.app npm run test:e2e`. The separate Production E2E verification workflow runs on production source changes (and can also be run manually) and checks that the deployed bundle matches the tested commit. It checks ordinary rooms against the live site, verifies that the live TURN broker rejects unauthenticated requests, and runs an additional relay-only test using authenticated, runner-local coturn with test-only browser fixtures at the Turnstile/credential broker boundary. The controlled test verifies both peers select an actual relay ICE path before exchanging chat and playback controls. It does not exercise successful Cloudflare token issuance and never changes the deployed app, Worker, or security settings.

The E2E suite builds a separate static bundle in `.e2e-dist/` with a local Nostr relay and STUN server. Production `dist/` uses the configured public services instead. If using an already installed compatible Chromium, set `CHROMIUM_PATH` to its executable. See `AUDIT.md` for independently observed results and remaining release checks.

## Static Deployment (Vercel / Cloudflare Pages / GitHub Pages)

PeerWatch builds to a pure static SPA in `dist/` with relative asset paths (`base: './'`):

- **Vercel:** Build command `npm run build`, output directory `dist`.
- **Cloudflare Pages:** Build command `npm run build`, output directory `dist`.
- **GitHub Pages:** Publish `dist/` directly; room invites stay in the URL fragment (`#CODE.secret`), requiring no server-side rewrite rules.

## Optional Short-Lived TURN Relay & Abuse Protection

By default PeerWatch uses public STUN servers (`stun:stun.cloudflare.com:3478` and `stun:stun.l.google.com:19302`). **Never bundle permanent TURN credentials in frontend environment variables.**

For restrictive symmetric NATs, point `VITE_TURN_TOKEN_ENDPOINT` to an HTTPS endpoint that mints short-lived credentials (`{ "iceServers": [...] }`). Because TURN relays carry real bandwidth costs, **never deploy an open `Access-Control-Allow-Origin: *` endpoint without rate limiting**.

### Cloudflare relay deployment

The production Worker source is [cloudflare/turn-worker.ts](cloudflare/turn-worker.ts). It is a credential broker only: no user accounts, media storage, signaling database, or application backend.

1. Activate Cloudflare Realtime (1,000 GB/month shared free allowance; usage above this allowance is billed). Create a dedicated TURN Server application.
2. Create a managed Turnstile widget scoped to the deployment hostname. Set the public site key as `VITE_TURNSTILE_SITE_KEY`. Update the explicit `ORIGIN` and `HOSTNAME` constants for another deployment.
3. Deploy the Worker on the Free plan. Store `TURNSTILE_SECRET`, `CF_TURN_KEY_ID`, and `CF_TURN_API_TOKEN` as encrypted Worker secrets. Bind a Rate Limiter named `TURN_RATE_LIMITER` (6 requests per 60 seconds per IP). No permanent secret goes in Git or Vite variables.
4. Set `VITE_TURN_TOKEN_ENDPOINT` to the Worker URL ending in `/turn` and rebuild the site. Normal rooms start with direct STUN and do not request TURN credentials or run Turnstile. If a peer connection fails or the user explicitly selects relay mode, the client runs a managed challenge, sends the one-time token to the broker, and caches the returned credentials in memory until shortly before expiration. Relay-only attempts fail closed if verification or the relay service fails.

The broker validates the Turnstile token server-side, including its hostname and action, limits request bodies, rejects wrong origins and methods, and returns only three-hour Cloudflare TURN credentials with `Cache-Control: no-store`. Cloudflare's per-IP limiter is approximate and per location. Turnstile and rate limits reduce abuse, **but are not a global bandwidth or spending cap**. Monitor Cloudflare Realtime egress; disable or rotate the dedicated key if abused. A three-hour credential is not a guarantee that an uninterrupted longer session will work; reconnecting requests fresh credentials when needed.

For a real relay-only test, enable **Use TURN relay** on the landing page (or open `https://peerwatch.vercel.app/?relay=1`), start a room, and have the other participant open or paste the complete invite. Both peers must show **TURN relay** in their status bar, based on the selected WebRTC ICE candidate pair, and exchange chat/playback controls. Ordinary rooms prefer direct connections where possible and escalate failed negotiations or sustained ICE interruptions to TURN; transient interruptions are shown as reconnecting rather than immediate partner departure. **Retry with TURN** requests a new connection in the existing room without reloading the page. Repeat on separate networks (Wi-Fi and mobile data) to exercise real NAT traversal. Turnstile is a third-party security check and may require interaction. The landing page preloads the script only if relay is explicitly selected, without generating a credential; the visible widget gives up to 30 seconds to finish verification and reports failure codes. Automated browsers may be challenged or rejected by the real widget. To explicitly run the original real Cloudflare forced-relay check, select `real_cloudflare_relay` when manually dispatching Production E2E verification, or run:
```bash
PEERWATCH_LIVE_URL=https://peerwatch.vercel.app PEERWATCH_E2E_RELAY=production npm run test:e2e -- --grep '@relay'
```
That check fails if either peer cannot complete the real challenge; it is not represented by the controlled automated check. Use the manual two-network acceptance checklist to confirm actual production credential issuance and NAT traversal. To run the controlled relay locally, install coturn and Chromium, then run `bash e2e/run-controlled-relay.sh`; its server and random test credentials exist only for the test run.

### Android local MP4 streaming

Android Chrome can display a local movie while its native element capture sends black frames to the remote viewer. PeerWatch uses a decoded-frame canvas capture (up to 1280×720 or portrait equivalent, 24 fps) on supported Android browsers, retaining the captured movie audio. Keep Chrome foregrounded while hosting; mobile OS suspension, codecs and hardware still require real-device testing. Other supported browsers retain native capture. The E2E suite includes an emulated Android host with deliberately black native video capture and asserts that the desktop receives real non-black MP4 pixels and an audio track.

## Privacy Disclosure

- **PeerWatch itself has no accounts or analytics.** Third-party YouTube, signaling and TURN providers may receive network metadata and use cookies or tracking.
- **Memory-only chat:** Messages and reactions live strictly in RAM and are cleared when leaving the room or closing the tab.
- **External services touched during a session:**
  - **Public Nostr relays** (via Trystero’s Nostr transport) for encrypted WebRTC SDP/ICE signaling handshakes.
  - **Public STUN servers** for ICE address discovery; Google Fonts for the page typography.
  - **YouTube IFrame API** (Google) only when YouTube mode is selected.
  - **Optional TURN relay** only if you configure `VITE_TURN_TOKEN_ENDPOINT`.

## Manual Cross-Network Acceptance Checklist

- [ ] **Wi-Fi ↔ Wi-Fi (different cities):** Create room, join via `#CODE.secret` link, verify YouTube & 4K Sync drift stays within target bounds.
- [ ] **Wi-Fi ↔ 4G/5G Mobile Data:** Verify ICE connects, voice chat stays clear with AEC, and local-stream adapts bitrate cleanly under packet loss.
- [ ] **Mobile ↔ Mobile (iOS Safari / Android Chrome):** Verify 44px touch targets, landscape safe-area insets, viewport-fill fullscreen fallback, and `captureStream()` fallback notice on iOS Safari.
- [ ] **Restrictive NAT + TURN:** Verify actionable error toast without TURN, and successful relay connection when `VITE_TURN_TOKEN_ENDPOINT` is configured.
- [ ] **Network Drop / Tab Sleep Reconnect:** Toggle airplane mode or background tab for 15s, confirm exponential backoff reconnect and automatic `state-response` position recovery.
- [ ] **Simultaneous Movie + Voice + Chat:** Verify movie audio never leaks into mic track, Movie Volume and Voice Volume sliders operate independently, and VAD green speaking rings respond to real speech only.
