# PeerWatch 2.1 — historical dependency remediation and browser verification

This is an archived audit of the initial 2.1 migration, not the current release status. See the [current verification workflows](https://github.com/Vaibh37/PeerWatch/actions) and [README](README.md) for present-day checks.

## Dependency advisories

| Severity | Original lockfile | Updated lockfile |
|---|---:|---:|
| Critical | 3 | 0 |
| High | 24 | 0 |
| Moderate | 4 | 0 |
| Low / informational | 0 | 0 |
| Total affected package entries | 31 | 0 |

The advisory counts are from actual `npm audit --json` results, not inferred from package versions. The before and after registry reports are included in `dependency-audit-v2-before.json` and `dependency-audit.json`. These are affected package entries, not necessarily 31 distinct CVEs. A clean dependency audit is not a proof that the application has no security defects.

## Changes

- Migrated Trystero 0.20.1 → 0.27.0, using the Nostr entrypoint at `trystero`. This removes unrelated alternative transport dependency trees. Adapted asynchronous per-room peer identity, callbacks, data actions, ICE configuration, relay settings, and stream metadata to the new API.
- Enforced the two-person room limit, ephemeral identity and a 64 KiB receive limit; retained runtime application message validation and host authority checks. Removed obsolete global byte-array polyfills that could interfere with the upgraded library's base64url encoding.
- Updated Vite to 6.4.6, Vitest to 5.1.2 and Playwright to 1.66.1; pinned versions through the lockfile and explicitly declared the WebSocket test-relay dependency. The upgrade removed 399 packages, added 7 and changed 17 according to npm install.
- Bumped the app version and signaling namespace to 2.1; use a fresh invite and the same version on both peers. Node 22.12+ (22.x), 24.x or 26+ is required by the updated tooling.
- E2E now tests a separately built static bundle using explicit loopback relay/STUN URLs, with a JSON report. The production build retains normal public relay/STUN defaults. Expanded strict TypeScript coverage to E2E and runner config; added a GitHub Actions verification workflow (not executed on GitHub here).

## Executed verification

Node 24.24.0, npm 11.21.3, Playwright 1.66.1, Chromium 158.0.8127.0. Browser download from the default Playwright CDN was blocked; the actual tests ran using a compatible Chromium binary supplied by `@sparticuz/chromium` outside the repository. No browser or test dependency was switched back to a vulnerable version.

- `npm install`: completed successfully; no peer dependency errors.
- `npm audit --json`: 0 vulnerabilities (all severities).
- `npm run typecheck`: 0 TypeScript errors; strict includes application, tests and config.
- `npm test`: 22/22 across 5 unit test files.
- `CHROMIUM_PATH=/tmp/chromium npm run test:e2e`: **4/4 passed**, 106.5 seconds total, zero skipped, flaky or failed tests (see `verification/e2e-results.json`).
  1. Room joining, bidirectional chat, reactions, 4K local sync, ready checks, play/seek/pause, host failover (18.9 s).
  2. Live WebRTC voice with synthetic microphone fixture and mute teardown (27.7 s).
  3. Actual captured local video delivered over WebRTC, safe host-disconnect behavior (28.8 s).
  4. Track stop, ObjectURL revocation, and ephemeral chat cleanup (16.2 s).
- `npm run build`: passed (Vite 6.4.6); production JS 406.99 kB / 132.33 kB gzip, CSS 20.53 kB / 4.88 kB gzip.

## Remaining release checks

These tests used real WebRTC connections across isolated Chromium contexts with a controlled loopback Nostr relay and UDP STUN service. They do not constitute tests of public relay availability, real Wi-Fi/mobile/symmetric NAT traversal, the optional TURN service, real YouTube embeds/ads/autoplay, Safari, or multi-hour playback. Run the README manual checklist before treating global connectivity as proven. Optional TURN needs real deployment, provider quota/abuse controls, and valid credentials; no permanent credentials are bundled. Invite holders remain trusted participants; host epochs are not a general consensus protocol for partitions. No deployment was performed.

For the previous independent source audit, see `AUDIT-v2-history.md` (historical results only; its old E2E and dependency blockers are superseded by the above).
