import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_VIDEO = path.join(__dirname, 'fixtures', 'sample.webm');

// The default suite exercises ordinary rooms. Controlled mode runs the same
// behavior through a real, authenticated runner-local TURN server. Production
// mode keeps the real Cloudflare challenge and broker completely untouched.
const relayMode = process.env.PEERWATCH_E2E_RELAY;
if (relayMode && relayMode !== 'controlled' && relayMode !== 'production') {
  throw new Error('PEERWATCH_E2E_RELAY must be controlled or production');
}
if (relayMode === 'production' && !process.env.PEERWATCH_LIVE_URL) {
  throw new Error('Production relay verification requires PEERWATCH_LIVE_URL');
}

async function createPeerContext(browser: Browser, controlledRelay = false) {
  const context = await browser.newContext({
    baseURL: process.env.PEERWATCH_LIVE_URL ?? 'http://127.0.0.1:4173',
    permissions: ['microphone', 'clipboard-read', 'clipboard-write'],
  });
  // Fonts are cosmetic; keep loopback WebRTC tests independent of Google availability.
  await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  let brokerRequests = 0;
  if (controlledRelay) {
    const endpoint = process.env.VITE_TURN_TOKEN_ENDPOINT;
    const username = process.env.PEERWATCH_E2E_TURN_USERNAME;
    const credential = process.env.PEERWATCH_E2E_TURN_PASSWORD;
    if (!endpoint || !username || !credential || !process.env.VITE_TURNSTILE_SITE_KEY) {
      await context.close();
      throw new Error('Controlled TURN requires the configured broker/site key and runner-local TURN credentials');
    }
    const origin = new URL(process.env.PEERWATCH_LIVE_URL ?? 'http://127.0.0.1:4173').origin;
    const fixtureToken = 'peerwatch-controlled-e2e-only';
    // Test-only boundary fixtures. Never send this token to Cloudflare or
    // serve these credentials publicly. All ICE/data/media traffic is real.
    await context.route(endpoint, async (route) => {
      const request = route.request();
      const headers = {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
        'cache-control': 'no-store',
      };
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }
      if (request.method() !== 'POST' || request.postDataJSON()?.token !== fixtureToken) {
        await route.fulfill({ status: 403, headers, json: { error: 'Unexpected test request' } });
        return;
      }
      brokerRequests++;
      await route.fulfill({
        status: 200, headers,
        json: { ttl: 900, iceServers: [{
          urls: 'turn:127.0.0.1:34781?transport=udp', username, credential,
        }] },
      });
    });
    await context.addInitScript((token) => {
      Object.defineProperty(window, 'turnstile', {
        value: {
          render: (_container: HTMLElement, options: { callback: (value: string) => void }) => {
            queueMicrotask(() => options.callback(token));
            return 'controlled-e2e-widget';
          },
          remove: () => {},
        },
      });
    }, fixtureToken);
  }
  const page = await context.newPage();
  let signalingReady = false;
  if (controlledRelay && !process.env.PEERWATCH_LIVE_URL) {
    // Wait for the actual local signaling subscription acknowledgement rather
    // than treating a changed URL as proof the host is registered.
    page.on('websocket', socket => {
      if (new URL(socket.url()).origin !== 'ws://127.0.0.1:4175') return;
      socket.on('framereceived', frame => {
        try {
          const message = JSON.parse(String(frame.payload));
          if (Array.isArray(message) && message[0] === 'EOSE') signalingReady = true;
        } catch { /* Ignore unrelated frames. */ }
      });
    });
  }
  page.on('pageerror', (error) => console.error('Browser error:', error.message));
  return { context, page, brokerRequests: () => brokerRequests, signalingReady: () => signalingReady };
}

async function createAndJoinRoom(browser: Browser, hostName = 'Alice', guestName = 'Bob', forceRelay = false) {
  const controlled = forceRelay && relayMode === 'controlled';
  const host = await createPeerContext(browser, controlled);
  const guest = await createPeerContext(browser, controlled);

  await host.page.goto('/');
  await host.page.getByPlaceholder('e.g. Alex').fill(hostName);
  if (forceRelay) await host.page.getByRole('checkbox', { name: /Use TURN relay/ }).check();
  await host.page.getByRole('button', { name: 'Start Private Room' }).click({ noWaitAfter: true });

  await expect(host.page).toHaveURL(/#[A-Z2-9]{4}\.[A-Za-z0-9_-]{22}$/);
  const inviteUrl = host.page.url();
  if (controlled) {
    // The host must acquire credentials and finish subscribing before the guest
    // joins. The app's room URL changes before these async operations finish.
    await expect.poll(host.brokerRequests, { timeout: 15_000 }).toBeGreaterThan(0);
    if (!process.env.PEERWATCH_LIVE_URL) {
      await expect.poll(host.signalingReady, { timeout: 15_000 }).toBe(true);
    }
  }

  await guest.page.goto(forceRelay ? '/' : inviteUrl);
  if (!forceRelay) await expect(guest.page.getByPlaceholder(/Paste full invite link/i)).toHaveValue(new URL(inviteUrl).hash);
  await guest.page.getByPlaceholder('e.g. Alex').fill(guestName);
  await guest.page.getByPlaceholder(/Paste full invite link/i).fill(inviteUrl);
  if (forceRelay) await expect(guest.page.getByRole('checkbox', { name: /Use TURN relay/ })).toBeChecked();
  await guest.page.getByRole('button', { name: 'Join Room' }).click({ noWaitAfter: true });

  // Wait for real WebRTC peer connection over Nostr relays. On failure, log
  // sanitized status (never the invite, credentials, or full URL).
  try {
    if (controlled) {
      await expect.poll(guest.brokerRequests, { timeout: 15_000 }).toBeGreaterThan(0);
    }
    const joinTimeout = forceRelay || process.env.PEERWATCH_LIVE_URL ? 75_000 : 30_000;
    await expect(host.page.getByText(guestName, { exact: true })).toBeVisible({ timeout: joinTimeout });
    await expect(guest.page.getByText(hostName, { exact: true })).toBeVisible({ timeout: joinTimeout });
  } catch (error) {
    for (const peer of [host, guest]) {
      const status = await peer.page.getByRole('status').allTextContents().catch(() => []);
      console.error('Peer connection status:', status.join(' | ') || 'No status detail',
        controlled ? `(controlled broker requests: ${peer.brokerRequests()}; local signaling acknowledged: ${peer.signalingReady()})` : '');
    }
    await host.context.close().catch(() => {});
    await guest.context.close().catch(() => {});
    throw error;
  }

  if (forceRelay) {
    if (controlled) {
      expect(host.brokerRequests()).toBeGreaterThan(0);
      expect(guest.brokerRequests()).toBeGreaterThan(0);
    }
    await expect(guest.page).toHaveURL(/\?relay=1#/);
    for (const peer of [host, guest]) {
      await peer.page.getByRole('button', { name: /Connection and audio settings/ }).click();
      await expect(peer.page.getByTestId('ice-path')).toContainText('TURN relay', { timeout: 15_000 });
      await peer.page.getByRole('button', { name: 'Close room settings' }).click();
    }
  }
  return { host, guest, inviteUrl };
}

test.describe('PeerWatch two-context WebRTC E2E', () => {
  for (const forceRelay of [false, ...(relayMode ? [true] : [])]) {
    test(`verifies room join, chat, reactions, ready states, 4K sync playback, and host failover${forceRelay ? ` @relay (${relayMode})` : ' (direct)'}`, async ({
      browser,
    }) => {
      const { host, guest } = await createAndJoinRoom(browser, 'Alice', 'Bob', forceRelay);

      try {
        // 1. Chat & Reactions
        await host.page.getByRole('button', { name: 'Toggle chat' }).click();
        await host.page.getByPlaceholder('Message...').fill('Hey Bob, ready for movie night?');
        await host.page.getByRole('button', { name: 'Send message' }).click();

        await guest.page.getByRole('button', { name: 'Toggle chat' }).click();
        await expect(guest.page.getByText('Hey Bob, ready for movie night?')).toBeVisible();

        await guest.page.getByPlaceholder('Message...').fill('Ready!');
        await guest.page.getByRole('button', { name: 'Send message' }).click();
        await expect(host.page.getByText('Ready!')).toBeVisible();

        // Send reaction from host and verify overlay renders on guest
        await host.page.getByRole('button', { name: 'Send 🍿 reaction' }).click();
        await expect(guest.page.locator('.animate-reaction-float', { hasText: '🍿' })).toBeVisible();

        // Close chats so controls stay unobscured
        await host.page.getByRole('button', { name: 'Close chat' }).click();
        await guest.page.getByRole('button', { name: 'Close chat' }).click();

        // 2. Load 4K Local Sync on both peers
        await host.page.getByRole('button', { name: /Source/i }).first().click();
        await host.page.getByRole('button', { name: '4K Sync', exact: true }).click();
        await host.page.locator('input[type="file"]').setInputFiles(SAMPLE_VIDEO);

        await expect(guest.page.getByText('Open your local copy for 4K Sync')).toBeVisible();
        await guest.page.getByRole('button', { name: 'Select Local File' }).click();
        await guest.page.getByRole('button', { name: '4K Sync', exact: true }).click();
        await guest.page.locator('input[type="file"]').setInputFiles(SAMPLE_VIDEO);

        // Matching fingerprints should not show any mismatch warning
        await expect(guest.page.getByText(/File fingerprints differ/i)).toHaveCount(0);

        // 3. Ready States
        await guest.page.getByRole('button', { name: 'I’m Ready' }).click();
        await expect(guest.page.locator('.pw-ready-banner')).toHaveCount(0);
        await expect(host.page.getByText(/Partner is ready/i)).toBeVisible();
        await guest.page.getByRole('button', { name: /Connection and audio settings/ }).click();
        await expect(guest.page.getByRole('checkbox', { name: /Auto-pause if partner buffers or disconnects/ })).toBeChecked();
        await guest.page.getByRole('button', { name: 'Mark not ready' }).click();
        await guest.page.getByRole('button', { name: 'Close room settings' }).click();
        await expect(guest.page.getByRole('button', { name: 'I’m Ready' })).toBeVisible();
        await guest.page.getByRole('button', { name: 'I’m Ready' }).click();
        await expect(host.page.getByText(/Partner is ready/i)).toBeVisible();

        await host.page.getByRole('button', { name: 'I’m Ready' }).click();
        await expect(host.page.getByText('Both participants are ready')).toBeVisible();

        // 4. Playback Synchronization (play, seek, pause)
        await host.page.getByRole('button', { name: 'Start Playback' }).click();

        await expect
          .poll(
            () =>
              host.page.evaluate(() => {
                const v = document.querySelector('video');
                return v ? !v.paused : false;
              }),
            { timeout: 10_000 }
          )
          .toBe(true);

        await expect
          .poll(
            () =>
              guest.page.evaluate(() => {
                const v = document.querySelector('video');
                return v ? !v.paused : false;
              }),
            { timeout: 10_000 }
          )
          .toBe(true);

        // Host seeks via slider to 4.0s -> Guest must sync near 4.0s
        await host.page.mouse.move(400, 300);
        await host.page.getByRole('slider', { name: 'Playback timeline' }).fill('4');
        await expect
          .poll(
            () =>
              guest.page.evaluate(() => {
                const v = document.querySelector('video');
                return v ? v.currentTime : 0;
              }),
            { timeout: 10_000 }
          )
          .toBeGreaterThanOrEqual(3.0);

        // Wake cinema auto-hide UI before clicking Pause -> Guest pauses
        await host.page.mouse.move(420, 320);
        await host.page.getByRole('button', { name: 'Pause' }).click();
        await expect
          .poll(
            () =>
              guest.page.evaluate(() => {
                const v = document.querySelector('video');
                return v ? v.paused : false;
              }),
            { timeout: 10_000 }
          )
          .toBe(true);

        await expect(host.page.locator('.pw-ready-banner')).toHaveCount(0);
        await expect(guest.page.locator('.pw-ready-banner')).toHaveCount(0);

        // 5. Deterministic Host Failover (4K Sync mode)
        await host.context.close();

        await expect(guest.page.getByText('You are now the host')).toBeVisible({ timeout: 20_000 });
        await expect(guest.page.locator('header').getByText('Host', { exact: true })).toBeVisible();
        await expect(guest.page.locator('.pw-ready-banner')).toHaveCount(0);
      } finally {
        await host.context.close().catch(() => {});
        await guest.context.close().catch(() => {});
      }
    });

  }

  test('verifies voice communication with fake mic stream and clean mute teardown', async ({
    browser,
  }) => {
    const { host, guest } = await createAndJoinRoom(browser, 'VoiceHost', 'VoiceGuest');

    try {
      // Enable voice on Host
      await host.page.getByRole('button', { name: 'Enable voice chat' }).click();
      await expect(host.page.getByRole('button', { name: 'Mute microphone' })).toBeVisible();

      // Fake Chromium audio device emits a beep/tone -> VAD speaking ring activates on host
      await expect
        .poll(
          () =>
            host.page.evaluate(() =>
              Boolean(document.querySelector('header .pw-avatar.is-speaking'))
            ),
          { timeout: 10_000 }
        )
        .toBe(true);

      // Guest also enables voice and both exchange live audio tracks over WebRTC
      await guest.page.getByRole('button', { name: 'Enable voice chat' }).click();
      await expect(guest.page.getByRole('button', { name: 'Mute microphone' })).toBeVisible();

      // Remote WebRTC voice stream triggers partner's VAD speaking ring on Guest (>= 2 active rings)
      await expect
        .poll(
          () =>
            guest.page.evaluate(
              () => document.querySelectorAll('header .pw-avatar.is-speaking').length
            ),
          { timeout: 15_000 }
        )
        .toBeGreaterThanOrEqual(2);

      // Mute microphone -> speaking ring clears and button resets
      await host.page.getByRole('button', { name: 'Mute microphone' }).click();
      await expect(host.page.getByRole('button', { name: 'Enable voice chat' })).toBeVisible();
    } finally {
      await host.context.close().catch(() => {});
      await guest.context.close().catch(() => {});
    }
  });

  test('verifies local video streaming over WebRTC and safe non-promotion on host disconnect', async ({
    browser,
  }) => {
    const { host, guest } = await createAndJoinRoom(browser, 'StreamHost', 'StreamGuest');

    try {
      await host.page.getByRole('button', { name: /Source/i }).first().click();
      await host.page.getByRole('button', { name: 'P2P Stream', exact: true }).click();
      await host.page.locator('input[type="file"]').setInputFiles(SAMPLE_VIDEO);

      await host.page.getByRole('button', { name: 'Start Now' }).click();

      // Verify Guest receives real remote MediaStream on its <video> element
      await expect
        .poll(
          () =>
            guest.page.evaluate(() => {
              const v = document.querySelector('video');
              if (!v || !v.srcObject) return false;
              const stream = v.srcObject as MediaStream;
              return stream.getVideoTracks().length > 0 && v.readyState >= 2;
            }),
          { timeout: 25_000 }
        )
        .toBe(true);

      // Disconnect streaming host -> Guest must NOT be promoted and must see safe notice
      await host.context.close();

      await expect(
        guest.page.getByText('Host disconnected. Waiting for reconnection or a new video.')
      ).toBeVisible({ timeout: 20_000 });
      await expect(guest.page.locator('header').getByText('Host', { exact: true })).toHaveCount(0);
    } finally {
      await host.context.close().catch(() => {});
      await guest.context.close().catch(() => {});
    }
  });

  test('verifies deterministic resource cleanup on room leave', async ({ browser }) => {
    const { context, page } = await createPeerContext(browser);

    try {
      // Spy on MediaStreamTrack.stop and URL.revokeObjectURL in browser context
      await page.addInitScript(() => {
        const w = window as unknown as {
          __stoppedTracks: number;
          __revokedUrls: string[];
        };
        w.__stoppedTracks = 0;
        w.__revokedUrls = [];

        const origStop = MediaStreamTrack.prototype.stop;
        MediaStreamTrack.prototype.stop = function stopWrapper(...args) {
          w.__stoppedTracks += 1;
          return origStop.apply(this, args);
        };

        const origRevoke = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = (url: string) => {
          w.__revokedUrls.push(url);
          return origRevoke(url);
        };
      });

      await page.goto('/');
      await page.getByPlaceholder('e.g. Alex').fill('Cleaner');
      await page.getByRole('button', { name: 'Start Private Room' }).click({ noWaitAfter: true });
      await expect(page).toHaveURL(/#[A-Z2-9]{4}\.[A-Za-z0-9_-]{22}$/);

      // Activate mic, load local file (creates blob URL), and send memory-only chat
      await page.getByRole('button', { name: 'Enable voice chat' }).click();
      await expect(page.getByRole('button', { name: 'Mute microphone' })).toBeVisible();

      await page.getByRole('button', { name: /Source/i }).first().click();
      await page.getByRole('button', { name: '4K Sync', exact: true }).click();
      await page.locator('input[type="file"]').setInputFiles(SAMPLE_VIDEO);

      await page.getByRole('button', { name: 'Toggle chat' }).click();
      await page.getByPlaceholder('Message...').fill('Ephemeral message');
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(page.getByText('Ephemeral message')).toBeVisible();

      // Leave room
      await page.getByRole('button', { name: 'Leave room' }).click();
      await expect(page.getByRole('button', { name: 'Start Private Room' })).toBeVisible();
      expect(page.url()).not.toContain('#');

      const cleanupMetrics = await page.evaluate(() => {
        const w = window as unknown as {
          __stoppedTracks: number;
          __revokedUrls: string[];
        };
        return { stoppedTracks: w.__stoppedTracks, revokedUrls: w.__revokedUrls };
      });

      expect(cleanupMetrics.stoppedTracks).toBeGreaterThanOrEqual(1);
      expect(cleanupMetrics.revokedUrls.length).toBeGreaterThanOrEqual(1);

      // Re-entering a fresh room must have zero leftover chat messages
      await page.getByRole('button', { name: 'Start Private Room' }).click({ noWaitAfter: true });
      await page.getByRole('button', { name: 'Toggle chat' }).click();
      await expect(page.getByText('Ephemeral message')).toHaveCount(0);
      await expect(page.getByText('No messages yet.')).toBeVisible();
    } finally {
      await context.close().catch(() => {});
    }
  });
});

test('mobile landing preserves pasted relay invite and explains unavailable TURN', async ({ browser }) => {
  test.skip(Boolean(process.env.PEERWATCH_LIVE_URL), 'Loopback has no TURN service; production uses the real broker.');
  const { context, page } = await createPeerContext(browser);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const invite = new URL('/?relay=1#K7X2.AAAAAAAAAAAAAAAAAAAAAA', page.url()).href;
    await page.getByPlaceholder(/Paste full invite link/i).fill(invite);
    await expect(page.getByRole('checkbox', { name: /Use TURN relay/ })).toBeChecked();
    await page.getByRole('button', { name: 'Join Room' }).click();
    await expect(page).toHaveURL(/\?relay=1#K7X2\./);
    await expect(page.getByRole('status').filter({ hasText: /TURN unavailable/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry with TURN' })).toBeVisible();
    await page.getByRole('button', { name: 'Retry direct' }).click();
    await expect(page).toHaveURL(/\/#K7X2\./);
    await expect(page.getByRole('status').filter({ hasText: /TURN unavailable/ })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('keeps the monochrome room controls usable on desktop and narrow mobile', async ({ browser }) => {
  const { context, page } = await createPeerContext(browser);
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 720 }]) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await page.getByPlaceholder('e.g. Alex').fill('A long display name');
      await page.getByRole('button', { name: 'Start Private Room' }).click();
      await expect(page.locator('.pw-header')).toBeVisible();
      await expect(page.locator('.pw-status-dot')).toHaveCount(0);
      for (const selector of ['.pw-header', '.pw-presence-row', '.pw-transport-buttons', '.pw-media-details']) {
        const bounds = await page.locator(selector).boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.x).toBeGreaterThanOrEqual(-1);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
      }
      await page.getByRole('button', { name: /Connection and audio settings/ }).click();
      await expect(page.getByRole('slider', { name: 'Movie volume' })).toBeVisible();
      await page.getByRole('button', { name: 'Close room settings' }).click();
      await page.getByRole('button', { name: /Source/i }).first().click();
      await expect(page.getByRole('dialog', { name: 'Choose video source' })).toBeVisible();
      await page.getByRole('button', { name: 'Close modal' }).click();
      await page.getByRole('button', { name: 'Leave room' }).click();
    }
  } finally {
    await context.close();
  }
});

test('mobile fullscreen requests landscape orientation and releases it on exit', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: process.env.PEERWATCH_LIVE_URL ?? 'http://127.0.0.1:4173',
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const state = { locks: [] as string[], unlocks: 0 };
      Object.defineProperty(window, '__cinemaRotation', { value: state });
      Object.defineProperty(screen, 'orientation', {
        configurable: true,
        value: {
          lock: async (mode: string) => { state.locks.push(mode); },
          unlock: () => { state.unlocks++; },
        },
      });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start Private Room' }).click();
    await page.getByRole('button', { name: 'Enter fullscreen' }).click();
    await expect(page.locator('.pw-room')).toHaveClass(/pw-cinema/);
    await expect(page.locator('.pw-media-details')).toHaveCount(0);
    await expect(page.locator('.pw-cinema-actions').getByRole('button', { name: 'Select or switch media source' })).toBeVisible();
    await expect(page.locator('.pw-cinema-actions').getByRole('button', { name: 'Toggle chat' })).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      (window as unknown as { __cinemaRotation: { locks: string[] } }).__cinemaRotation.locks
    )).toEqual(['landscape']);
    // Even if the native request resolves without rotating (as in Chromium emulation),
    // the actual video stage must be landscape inside the portrait screen.
    await expect.poll(() => page.locator('.pw-stage').evaluate(el => el.clientWidth > el.clientHeight)).toBe(true);
    await page.getByRole('button', { name: 'Exit fullscreen' }).click();
    await expect(page.locator('.pw-room')).not.toHaveClass(/pw-cinema/);
    await expect.poll(() => page.evaluate(() =>
      (window as unknown as { __cinemaRotation: { unlocks: number } }).__cinemaRotation.unlocks
    )).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});

test('mobile fullscreen rotates the cinema even when the browser rejects rotation and native fullscreen', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: process.env.PEERWATCH_LIVE_URL ?? 'http://127.0.0.1:4173',
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(Element.prototype, 'requestFullscreen', {
        configurable: true, value: async () => { throw new Error('Fullscreen denied'); },
      });
      Object.defineProperty(screen, 'orientation', {
        configurable: true, value: {
          lock: async () => { throw new Error('Orientation lock denied'); },
          unlock: () => {},
        },
      });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start Private Room' }).click();
    await page.getByRole('button', { name: 'Enter fullscreen' }).click();
    await expect(page.locator('.pw-fullscreen-shell')).toHaveClass(/viewport-fullscreen/);
    const room = page.locator('.pw-room');
    await expect(room).toHaveClass(/pw-mobile-cinema/);
    await expect.poll(() => room.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const transform = getComputedStyle(el).transform;
      return el.clientWidth > el.clientHeight && transform !== 'none' &&
        rect.x >= -1 && rect.y >= -1 &&
        rect.right <= window.innerWidth + 1 && rect.bottom <= window.innerHeight + 1;
    })).toBe(true);
    const separateControls = await page.locator('.pw-transport-rail').evaluate(el => {
      const a = el.querySelector('.pw-transport-buttons')!.getBoundingClientRect();
      const b = el.querySelector('.pw-cinema-actions')!.getBoundingClientRect();
      return a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
    });
    expect(separateControls).toBe(true);
    await page.getByRole('button', { name: 'Select or switch media source' }).click();
    await expect(page.getByRole('dialog', { name: 'Choose video source' })).toBeVisible();
    await page.getByRole('button', { name: 'Close modal' }).click();
    // Real device rotation must not cause double rotation.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => room.evaluate(el => getComputedStyle(el).transform)).toBe('none');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => room.evaluate(el => getComputedStyle(el).transform !== 'none')).toBe(true);
    await page.getByRole('button', { name: 'Exit fullscreen' }).click();
    await expect(room).not.toHaveClass(/pw-cinema/);
    await expect.poll(() => room.evaluate(el => getComputedStyle(el).transform)).toBe('none');
  } finally {
    await context.close();
  }
});

test('landing credit is top-right, animated, accessible, and absent from the watch room', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: process.env.PEERWATCH_LIVE_URL ?? 'http://127.0.0.1:4173', reducedMotion: 'no-preference' });
  await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  try {
    const page = await context.newPage();
    for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 568 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      const credit = page.getByRole('link', { name: /Special thanks to Likitha/ });
      await expect(credit).toBeVisible();
      await expect(credit.locator('.pw-credit-kicker')).toHaveText('Special thanks to');
      await expect(credit.locator('.pw-credit-handle')).toHaveText('@Likitha_3126');
      await expect(credit).toHaveAttribute('href', 'https://x.com/Likitha_3126');
      await expect(credit).toHaveAttribute('rel', 'noopener noreferrer');
      await expect.poll(() => credit.evaluate(el => getComputedStyle(el).opacity)).toBe('1');
      const bounds = await credit.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(viewport.width - (bounds!.x + bounds!.width)).toBeLessThanOrEqual(32);
      expect(bounds!.y).toBeGreaterThanOrEqual(0);
      expect(bounds!.y).toBeLessThanOrEqual(40);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      await expect.poll(() => credit.evaluate(el => getComputedStyle(el).animationName)).toBe('pw-credit-reveal');
      const butterfly = credit.locator('svg.pw-credit-butterfly');
      await expect(butterfly).toBeVisible();
      await expect(butterfly).toHaveAttribute('aria-hidden', 'true');
      await expect(butterfly.locator('.pw-credit-wing')).toHaveCount(2);
      expect(await butterfly.evaluate(el => getComputedStyle(el).animationName)).toBe('pw-credit-flight');
      for (const wing of await butterfly.locator('.pw-credit-wing').all()) {
        expect(await wing.evaluate(el => getComputedStyle(el).animationName)).toBe('pw-credit-wing-fold');
      }
      if (viewport.width === 1440) {
        const leftWing = butterfly.locator('.pw-credit-wing-left');
        const firstTransform = await leftWing.evaluate(el => getComputedStyle(el).transform);
        await expect.poll(() => leftWing.evaluate(el => getComputedStyle(el).transform), { timeout: 6000 }).not.toBe(firstTransform);
      }
      expect(await credit.locator('.pw-credit-handle').evaluate(el => getComputedStyle(el).animationName)).toBe('pw-credit-light');
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reduceCredit = page.getByRole('link', { name: /Special thanks to Likitha/ });
    const reducedStyles = await reduceCredit.evaluate(el => [el, ...el.querySelectorAll('*')].map(node => getComputedStyle(node).animationName));
    expect(reducedStyles.every(name => name === 'none')).toBe(true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByPlaceholder('e.g. Alex').fill('Alex');
    await page.getByRole('button', { name: 'Start Private Room' }).click();
    await expect(page.locator('.pw-header')).toBeVisible();
    await expect(page.getByRole('link', { name: /Special thanks to Likitha/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Enter fullscreen' }).click();
    await expect(page.getByRole('link', { name: /Special thanks to Likitha/ })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
