# PeerWatch

**Watch together, wherever you are.**

A private, two-person watch party built on WebRTC. Synchronize a YouTube video,
stream a local file directly to your partner, or watch matching local files
without transferring the movie. No accounts, no application database, no analytics.

[Open PeerWatch](https://peerwatch.vercel.app) · [Architecture & self-hosting](docs/architecture-and-operations.md) · [Report a bug](https://github.com/Vaibh37/PeerWatch/issues/new)

[![Release verification](https://github.com/Vaibh37/PeerWatch/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/Vaibh37/PeerWatch/actions/workflows/verify.yml)
[![Production E2E](https://github.com/Vaibh37/PeerWatch/actions/workflows/live-verification.yml/badge.svg?branch=main)](https://github.com/Vaibh37/PeerWatch/actions/workflows/live-verification.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-white.svg)](LICENSE)

![PeerWatch desktop landing page](docs/screenshots/landing.png)

[See the mobile layout](docs/screenshots/mobile.png)

## How it works

Create a private room, share the full invitation, and choose a playback mode.
Both participants can chat, use voice and reactions, and mark themselves ready.

| Mode | What travels between peers |
| --- | --- |
| YouTube sync | Playback commands; each browser streams from YouTube |
| Local video stream | Captured video and movie audio over WebRTC |
| Local file sync | Playback commands and file fingerprints; each peer selects their own copy |

- **Synchronized playback:** drift correction, ready gates, buffering-aware
  pause behavior and host failover.
- **Direct by default:** WebRTC negotiation over encrypted Nostr signaling;
  optional authorized TURN fallback for difficult networks.
- **Private by design:** 128-bit invite secret in the URL fragment,
  ephemeral chat, and runtime validation of peer messages.
- **Cinema mode:** responsive controls, mobile fullscreen fallback and
  independent movie/voice volume.

## Architecture

```mermaid
flowchart LR
    A["Browser A"] <-->|Encrypted WebRTC media and data| B["Browser B"]
    A <-->|Encrypted signaling| N["Public Nostr relays"]
    B <-->|Encrypted signaling| N
    A -.->|If direct ICE fails| T["Optional TURN relay"]
    B -.->|If direct ICE fails| T
    C["Credential broker + Turnstile"] -.->|Short-lived credentials| A
    C -.->|Short-lived credentials| B
```

**Stack:** React, TypeScript, Vite, Zustand, Trystero (Nostr), WebRTC, Playwright
and Vitest. The SPA is static; the optional Cloudflare Worker is only a TURN
credential broker.

## Run locally

Node.js 24 is recommended (22.12+ in the 22.x series and 26+ also supported).

```bash
git clone https://github.com/Vaibh37/PeerWatch.git
cd PeerWatch
npm ci
npm run dev
```

Open the URL printed by Vite. Use fresh invitations when switching versions.
Both peers must be on a compatible version.

For deployment, run `npm run build` and serve `dist/` over HTTPS.
The app works without a TURN broker on networks that permit direct WebRTC.
Configure your own optional TURN endpoint and Turnstile site key using
[.env.example](.env.example); never expose permanent credentials through Vite.
See the [full deployment, privacy and relay operations guide](docs/architecture-and-operations.md).

## Verification

```bash
npm audit --audit-level=low
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The E2E suite uses real Chromium peer connections, synthetic media and a local
signaling relay. A separate test uses authenticated runner-local coturn to
verify actual relay-only ICE. Production CI tests the matching deployed
bundle, live signaling and broker rejection behavior; its controlled TURN test
uses temporary local credentials and browser-only verification fixtures.

These checks do **not** prove successful real Cloudflare token issuance,
physical-device mobile network traversal, Safari compatibility or multi-hour
playback. See the [manual acceptance checklist](docs/architecture-and-operations.md#manual-cross-network-acceptance-checklist)
and [Actions results](https://github.com/Vaibh37/PeerWatch/actions) for the current
status. The [initial dependency audit](AUDIT.md) is historical.

## Privacy and security

The complete invite is a bearer secret. Only share it with your intended
partner. The application has no accounts or analytics; external providers
may receive network metadata, and YouTube may use cookies. Hosted TURN access
is challenge-protected and rate-limited, but it does not have a global spend
cap. See [SECURITY.md](SECURITY.md) for private vulnerability reporting.

## Credits

Built and maintained by [Vaibh37](https://github.com/Vaibh37).

Special thanks to **[Likitha (@Likitha_3126)](https://x.com/Likitha_3126)** for
the inspiration behind PeerWatch.

## Contributing & license

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT](LICENSE). Use, modify and redistribute the software with the copyright
and license notice preserved.
