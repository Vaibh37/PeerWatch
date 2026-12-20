import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FAKE_VOICE_WAV = path.resolve(__dirname, 'e2e/fixtures/voice.wav');
const liveUrl = process.env.PEERWATCH_LIVE_URL;
if (liveUrl && new URL(liveUrl).protocol !== 'https:') {
  throw new Error('PEERWATCH_LIVE_URL must use HTTPS');
}

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: {
    timeout: 20_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  use: {
    baseURL: liveUrl ?? 'http://127.0.0.1:4173',
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    trace: 'retain-on-failure',
    headless: true,
    launchOptions: {
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu',
        '--allow-loopback-in-peer-connection',
        '--disable-features=WebRtcHideLocalIpsWithMdns',
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        `--use-file-for-fake-audio-capture=${FAKE_VOICE_WAV}`,
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
  },
  webServer: liveUrl ? undefined : [
    {
      command: 'node e2e/localNostrRelay.mjs',
      port: 4175,
      reuseExistingServer: false,
      timeout: 15_000,
    },
    {
      command:
        'VITE_NOSTR_RELAYS=ws://127.0.0.1:4175 VITE_STUN_URL=stun:127.0.0.1:34780 vite build --outDir .e2e-dist --emptyOutDir && vite preview --outDir .e2e-dist --port 4173 --host 127.0.0.1 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
