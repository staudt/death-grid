import { expect, test } from '@playwright/test';
import type { Game } from '../../src/game/game';

declare global {
  interface Window {
    game: Game;
  }
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
});

test('start a survival run, walk, pause and restart', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await expect(page.locator('.dg-hud')).toContainText(/Wave 1/i);
  const start = await page.evaluate(() => window.game.player.y);
  await page.keyboard.down('w');
  await page.waitForFunction((y) => window.game.player.y < y - 0.2, start);
  await page.keyboard.up('w');
  await page.evaluate(() => document.exitPointerLock());
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  expect(await page.evaluate(() => window.game.player.y)).toBeCloseTo(start);
});

test('explore the testbed and walk through a sliding door', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  // Start just east of the test doorway and drive the rest through keyboard input.
  await page.evaluate(() => {
    Object.assign(window.game.player, { x: 7.6, prevX: 7.6, y: 10.5, prevY: 10.5, angle: Math.PI });
  });
  const hud = page.locator('.dg-hud');
  await expect(hud).toContainText(/Open door/i);
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.game.map.doors[0].open === 1);
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.player.x < 6.7);
  await page.keyboard.up('w');
  expect(await page.evaluate(() => !!window.game.waves)).toBe(false);
});
