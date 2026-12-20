# Independent audit and patched revision

Source: user-supplied PeerWatch v2 archive. The original archive was preserved.

## Changes
- Reject duplicate and stale state-response sequences just like other sync messages; reject stale revisions before advancing the host epoch.
- Validate claimed host/requester identity against the actual data-channel sender; reject unsafe integer counters and inherited payload fields; restrict normal playback commands to the host and ignore sync for other media revisions.
- Avoid resetting playback and the ready state for repeated source announcements; release obsolete local file URLs and request fresh state when a guest adapter becomes ready.
- Keep remote live streams playing instead of applying file-style seek/drift correction; use the host's timeline, and avoid buffering-triggered pauses on the live stream itself.
- Dispose replaced captured tracks, prevent pending microphone permission requests from reviving an exited room, retry blocked remote audio on user interaction, and ignore duplicate voice stream attachment.
- Preserve native YouTube controls, remove the click-blocking overlay, surface load/player errors, and restore buffering state on playback. Live YouTube was not tested.
- Reject TURN entries missing string credentials, apply the initial bitrate cap even in good network conditions, handle rejected sends/reconnect setup, and avoid claiming a peer is connected before a connection exists.
- Correct third-party privacy disclosure and clarify TURN Origin/CORS limitations and the need for provider quota/access controls. The Worker is documentation, not deployed infrastructure.

## Independently verified
- npm ci: succeeded; package deprecation and install-script warnings were present.
- Strict TypeScript: passed.
- Vitest: 22/22 across 5 files; includes 2 new regression tests and a corrected replay assertion.
- Production build: passed; JS 363.21 kB / 113.97 kB gzip.

## Remaining limitations
- Public signaling, actual TURN and Wi-Fi/mobile/cross-city connectivity require real network tests.
- Host identity is connection-bound, not authenticated identity; participants with the invite are trusted. Epochs alone are not a consensus algorithm across network partitions; refresh/reconnect and simultaneous takeover remain areas for additional testing.
- TURN credentials must last through the session or be renewed with ICE restart; no deployed credential renewal service or cost quota has been verified.
- Real YouTube autoplay/ads, iOS Safari, actual device microphones and long-running movie sessions still need manual testing.

### Dependency audit

The npm advisory check reported 31 affected package entries (4 moderate, 24 high, 3 critical), including Trystero's alternative signaling dependencies and the Vite/Vitest/Playwright development toolchain. These counts include transitive entries and do not establish that every affected code path is in the static Nostr bundle. The raw registry report is included as dependency-audit.json. Do not expose dev/test servers publicly. The recommended Trystero and Vitest upgrades are major API migrations; they were not blindly applied to this patched revision because the networking behavior must be reverified. This remains a release blocker for public deployment.
- Room creation now proceeds without awaiting the system clipboard; copy is best-effort. The landing privacy disclosure now mentions third-party metadata and Google fonts.

### Browser verification outcome

The original Playwright command attempted all four scenarios but all failed to launch because /usr/bin/chromium referenced a missing binary. A separate Chromium 134 headless shell was downloaded successfully; the app landing page rendered in a real browser, and two isolated contexts loaded it. A direct interaction test timed out waiting for scheduled navigations after the Start Private Room click. The full loopback reruns also timed out in the first scenario and were stopped rather than reporting false passes. The E2E suite now aborts cosmetic Google font requests to reduce external dependencies; the final clipboard fix has not been E2E-certified. No real two-peer connection or two-hour viewing session was independently verified. To reproduce locally, run npm ci, npx playwright install chromium, npm run test:e2e, then the manual checklist.

Final build was rerun after the clipboard and disclosure change; strict TypeScript and Vite passed. The unit test run preceded these UI-only changes.
