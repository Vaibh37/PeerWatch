#!/usr/bin/env bash
# Run only the controlled-relay E2E against the chosen app bundle.
# coturn is bound exclusively to loopback and removed at the end of the run.
set -euo pipefail

tmp="$(mktemp -d)"
pid=""
cleanup() {
  status=$?
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  if (( status != 0 )); then
    echo "Controlled TURN test failed; coturn log (credentials redacted):" >&2
    if [[ -f "$tmp/coturn.log" ]]; then
      sed -e "s/$PEERWATCH_E2E_TURN_USERNAME/[test-user]/g" -e "s/$PEERWATCH_E2E_TURN_PASSWORD/[redacted]/g" "$tmp/coturn.log" | tail -60 >&2
    fi
  fi
  rm -rf "$tmp"
}
export PEERWATCH_E2E_TURN_USERNAME="pw-ci-$(openssl rand -hex 8)"
export PEERWATCH_E2E_TURN_PASSWORD="$(openssl rand -hex 24)"
trap cleanup EXIT
export PEERWATCH_E2E_RELAY=controlled
# Local runs use a fixture-only endpoint; production must supply its real public
# build configuration to match the exact deployed broker URL in Playwright.
if [[ -z "${PEERWATCH_LIVE_URL:-}" ]]; then
  export VITE_TURN_TOKEN_ENDPOINT="${VITE_TURN_TOKEN_ENDPOINT:-http://127.0.0.1:4173/turn}"
  export VITE_TURNSTILE_SITE_KEY="${VITE_TURNSTILE_SITE_KEY:-controlled-e2e-key}"
fi
"${TURN_SERVER_BIN:-turnserver}" -c /dev/null \
  --listening-ip=127.0.0.1 --relay-ip=127.0.0.1 --listening-port=34781 \
  --min-port=49160 --max-port=49199 --relay-threads=1 \
  --no-tls --no-dtls --no-cli --no-multicast-peers --allow-loopback-peers \
  --lt-cred-mech --realm=peerwatch-ci \
  --user="$PEERWATCH_E2E_TURN_USERNAME:$PEERWATCH_E2E_TURN_PASSWORD" \
  --verbose --userdb="$tmp/turndb" --pidfile="$tmp/turnserver.pid" --log-file=stdout \
  >"$tmp/coturn.log" 2>&1 &
pid=$!
sleep 2
kill -0 "$pid"
npm run test:e2e -- --grep '@relay'
