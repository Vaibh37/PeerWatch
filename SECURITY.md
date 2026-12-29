# Security policy

Security fixes target the current main branch and latest 2.x release. Older
signaling namespaces are not supported.

## Reporting a vulnerability

Please use [GitHub private vulnerability reporting](https://github.com/Vaibh37/PeerWatch/security/advisories/new)
if available, or contact the [maintainer](https://github.com/Vaibh37) privately.
Do not post live invite links, room passwords, TURN credentials, verification
tokens or other people's information in public issues or pull requests.

Include the affected version, browser, minimal reproduction, impact and any
proposed mitigation. Use disposable rooms and synthetic media for testing.
Do not test against other people's rooms, exhaust hosted relay resources or
attack third-party infrastructure.

## Security boundaries

- A complete invitation is a bearer secret. Only share it with the intended
  participant; create a new room if a link has been exposed.
- Invite holders are trusted participants. Room codes alone are not authentication.
- WebRTC traffic is encrypted; third-party signaling, STUN, TURN and YouTube
  services may receive connection metadata. Local sync sends playback commands,
  not the movie file; local streaming sends captured media to the other peer.
- TURN issuance requires server-side Turnstile validation, short-lived credentials,
  and rate limiting. CORS is not authentication, and there is no account-wide
  bandwidth or spending cap. See [relay operations](docs/architecture-and-operations.md).
- The MIT license covers the project's software, not third-party media or services.
