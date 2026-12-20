import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, expect, test } from '@playwright/test';

const SAMPLE_VIDEO = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'mobile-sample.mp4');

test('mobile-sized Chromium host streams a local file to a desktop guest', async ({ browser }) => {
  const phone = await browser.newContext({ ...devices['Pixel 7'], permissions: ['clipboard-read', 'clipboard-write'] });
  // Reproduce the symptom deterministically without pretending desktop emulation
  // reproduces Android's hardware decoder: native captured video is black, while
  // its audio tracks and the original media element still work.
  await phone.addInitScript(() => {
    const proto = HTMLMediaElement.prototype as HTMLMediaElement & { captureStream?: () => MediaStream };
    const native = proto.captureStream;
    if (native) {
      proto.captureStream = function (this: HTMLMediaElement) {
        const stream = native.call(this);
        stream.getVideoTracks().forEach(track => { track.enabled = false; });
        return stream;
      };
    }
  });
  const laptop = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  try {
    const host = await phone.newPage();
    const guest = await laptop.newPage();
    await host.goto('/');
    await host.getByPlaceholder('e.g. Alex').fill('MobileHost');

    await host.getByRole('button', { name: 'Start Private Room' }).click();
    await expect(host).toHaveURL(/#[A-Z2-9]{4}\.[A-Za-z0-9_-]{22}$/);
    await guest.goto(host.url());
    await guest.getByPlaceholder('e.g. Alex').fill('LaptopGuest');
    await guest.getByRole('button', { name: 'Join Room' }).click();
    await expect(host.locator('header').getByText('LaptopGuest', { exact: true })).toBeVisible({ timeout: 65000 });
    await expect(guest.locator('header').getByText('MobileHost', { exact: true })).toBeVisible({ timeout: 65000 });

    await host.getByRole('button', { name: 'Choose Media Source' }).click();
    await host.getByRole('button', { name: 'P2P Stream' }).click();
    await expect(host.getByText(/Android compatible mode/)).toBeVisible();
    await host.locator('input[type="file"]').setInputFiles(SAMPLE_VIDEO);
    await host.getByRole('button', { name: 'Start Now' }).click();
    await expect.poll(() => host.locator('video').evaluate((v: HTMLVideoElement) => !v.paused && v.videoWidth > 0 && v.currentTime > 0.1)).toBe(true);
    await expect.poll(() => guest.locator('video').evaluate((v: HTMLVideoElement) => v.srcObject instanceof MediaStream && v.srcObject.getVideoTracks().length > 0 && v.srcObject.getAudioTracks().length > 0 && v.readyState >= 2 && v.videoWidth > 0)).toBe(true);
    // A live track and readyState alone are insufficient: assert decoded,
    // non-black pixels on the laptop, plus sustained playback.
    await expect.poll(() => guest.locator('video').evaluate((v: HTMLVideoElement) => {
      if (v.readyState < 2 || v.paused || v.currentTime < 0.5) return false;
      const canvas = document.createElement('canvas');
      canvas.width = 32; canvas.height = 18;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.drawImage(v, 0, 0, 32, 18);
      const pixels = ctx.getImageData(0, 0, 32, 18).data;
      let bright = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (Math.max(pixels[i], pixels[i+1], pixels[i+2]) > 32) bright += 1;
      }
      return bright > 100;
    }), { timeout: 20000 }).toBe(true);
  } finally {
    await phone.close();
    await laptop.close();
  }
});
