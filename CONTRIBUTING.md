# Contributing

Thanks for helping improve PeerWatch.

1. Fork the repository and create a focused branch.
2. Use Node.js 24.15+ in the 24.x series and run `npm ci`.
3. Make your change, including regression tests when practical.
4. Run `npm run typecheck`, `npm test`, `npm run build` and
   `npx playwright install chromium && npm run test:e2e`.
5. Open a pull request describing the change, test results and any browser
   or network limitations. For UI changes include desktop and mobile screenshots.

The local test suite uses synthetic media and loopback signaling. Do not
hardcode credentials, share real invitations, or use the hosted TURN broker
as a load-test target. Forks must configure their own relay services if needed.
Report vulnerabilities privately according to [SECURITY.md](SECURITY.md).

Contributions to the project are made under the [MIT license](LICENSE).
