import { expect, test } from '@playwright/test';

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
]) {
  test(`room controls, chat, and media selector fit ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport, baseURL: process.env.PEERWATCH_LIVE_URL ?? 'http://127.0.0.1:4173' });
    await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
    const page = await context.newPage();
    try {
      await page.goto('/');
      const createButton = page.getByRole('button', { name: 'Start Private Room' });
      const joinButton = page.getByRole('button', { name: 'Join Room' });
      const [primary, secondary] = await Promise.all([createButton, joinButton].map(button => button.evaluate(el => {
        const css = getComputedStyle(el);
        return { background: css.backgroundColor, height: el.getBoundingClientRect().height };
      })));
      expect(primary.background).not.toBe(secondary.background);
      expect(primary.height).toBeGreaterThanOrEqual(44);
      expect(secondary.height).toBeGreaterThanOrEqual(44);
      await page.getByPlaceholder('e.g. Alex').fill('A very long display name');
      await page.getByRole('button', { name: 'Start Private Room' }).click();
      await expect(page.getByRole('button', { name: 'Choose Media Source' })).toBeVisible();

      const chat = page.getByRole('complementary', { name: 'Room chat' });
      if (!(await chat.isVisible())) await page.getByRole('button', { name: 'Toggle chat' }).click();
      await expect(chat).toBeVisible();

      const bounds = await page.locator('.pw-stage, .pw-chat, .pw-transport-buttons').evaluateAll((elements) => elements.map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }));
      const [video, transport, chatBounds] = bounds;
      for (const box of bounds) {
        expect(box.left).toBeGreaterThanOrEqual(-1);
        expect(box.right).toBeLessThanOrEqual(viewport.width + 1);
      }
      const disjoint = chatBounds.left >= video.right - 1 || chatBounds.top >= video.bottom - 1;
      expect(disjoint).toBe(true);
      const buttons = await page.locator('.pw-transport-buttons > button').evaluateAll((els) => els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, width: r.width, height: r.height };
      }));
      expect(buttons).toHaveLength(6);
      for (const button of buttons) {
        expect(button.width).toBeGreaterThanOrEqual(44);
        expect(button.height).toBeGreaterThanOrEqual(44);
        expect(Math.abs(button.top - buttons[0].top)).toBeLessThanOrEqual(1);
      }
      expect(transport.right).toBeLessThanOrEqual(viewport.width + 1);

      await page.getByPlaceholder('Message...').fill('Mobile layout test');
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(chat.getByText('Mobile layout test')).toBeVisible();
      await page.getByRole('button', { name: 'Close chat' }).click();
      await expect(chat).toHaveCount(0);

      await page.getByRole('button', { name: 'Choose Media Source' }).click();
      const modal = page.getByRole('dialog', { name: 'Choose video source' });
      await expect(modal).toBeVisible();
      await modal.getByRole('button', { name: '4K Sync', exact: true }).click();
      await expect(modal.getByRole('button', { name: '4K Sync', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(modal.getByRole('button', { name: 'YouTube', exact: true })).toHaveAttribute('aria-pressed', 'false');
      await expect(modal.getByRole('button', { name: 'Open Local Video File (4K Sync)' })).toBeVisible();
      await modal.getByRole('button', { name: 'YouTube', exact: true }).click();
      await modal.getByPlaceholder(/youtube/i).fill('invalid');
      await modal.getByRole('button', { name: 'Load YouTube Video' }).click();
      await expect(modal.getByText(/Paste a valid YouTube URL/)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(modal).toHaveCount(0);
      await page.getByRole('button', { name: 'Leave room' }).click();
      await expect(page.getByRole('button', { name: 'Start Private Room' })).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
