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

test('a low .38 hit trips a nearby walker and a headshot finishes it after recovery', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await page.keyboard.press('2');
  await page.waitForFunction(() => window.game.weapons.hud().ammoType === '.38');
  await page.evaluate(() => {
    const { player, zombies } = window.game;
    zombies.clear();
    Object.assign(player, { x: 7.5, prevX: 7.5, y: 6.5, prevY: 6.5, angle: 0 });
    zombies.spawn(8.95, 6.5);
  });
  await page.waitForFunction(() => window.game.zombies.zombies[0].state === 'chase');
  await page.evaluate(() => {
    const { player, view, zombies } = window.game;
    const z = zombies.zombies[0];
    player.pitch = (0.17 - player.eyeZ()) * view.F / (view.H * (z.x - player.x - z.radius));
  });
  await page.mouse.click(480, 270);
  await page.waitForFunction(() => window.game.zombies.zombies[0].state === 'down');
  expect(await page.evaluate(() => window.game.zombies.zombies[0].hp)).toBeCloseTo(38.4);
  await page.waitForFunction(() => window.game.zombies.zombies[0].state === 'chase');
  await page.evaluate(() => { window.game.player.pitch = 0; });
  await page.mouse.click(480, 270);
  await page.waitForFunction(() => !window.game.zombies.zombies[0].alive);
  expect(await page.evaluate(() => window.game.zombies.zombies[0].hp)).toBeCloseTo(38.4 - 90);
});

test('slot 2 equips a six-shot revolver that fires once per press and reloads', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await page.keyboard.press('2');
  await page.waitForFunction(() => window.game.weapons.hud().weapons.some((weapon) =>
    weapon.slot === 2 && weapon.active,
  ));
  const hud = () => page.evaluate(() => window.game.weapons.hud());
  expect((await hud()).weapons.find((weapon) => weapon.slot === 2)).toMatchObject({
    name: '.38 REVOLVER',
    owned: true,
    active: true,
  });
  expect(await hud()).toMatchObject({ ammoMag: 6, ammoType: '.38', ammoReserve: -1 });

  await page.mouse.down({ button: 'right' });
  await page.waitForFunction(() => window.game.weapons.aim > 0.99);
  await page.mouse.down();
  await page.waitForFunction(() => window.game.weapons.hud().ammoMag === 5);
  // Keep the trigger held past the next shot's earliest possible time.
  await page.waitForTimeout(750);
  expect((await hud()).ammoMag).toBe(5);
  await page.mouse.up();
  await page.mouse.up({ button: 'right' });
  await page.mouse.down();
  await page.waitForFunction(() => window.game.weapons.hud().ammoMag === 4);
  await page.mouse.up();

  await page.keyboard.press('3');
  await page.waitForFunction(() => window.game.weapons.hud().weapons.some((weapon) =>
    weapon.slot === 3 && weapon.active,
  ));
  await page.keyboard.press('2');
  await page.waitForFunction(() => window.game.weapons.hud().weapons.some((weapon) =>
    weapon.slot === 2 && weapon.active,
  ));
  expect((await hud()).ammoMag).toBe(4);
  await expect(async () => {
    if (!(await hud()).reloading) await page.keyboard.press('r');
    expect((await hud()).reloading).toBe(true);
  }).toPass({ intervals: [100], timeout: 2000 });
  await page.waitForFunction(() => !window.game.weapons.hud().reloading);
  expect(await hud()).toMatchObject({ ammoMag: 6, ammoReserve: -1 });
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

test('a switch opens its door until restart', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  const face = (x: number) => page.evaluate(x => {
    Object.assign(window.game.player, { x, prevX: x, y: 9.4, prevY: 9.4, angle: Math.PI / 2 });
  }, x);
  const hud = page.locator('.dg-hud');
  await face(14.5);
  await expect(hud).toContainText(/Find the switch/i);
  await page.keyboard.press('e');
  await face(13.5);
  await expect(hud).toContainText(/Activate switch/i);
  expect(await page.evaluate(() => window.game.map.doors[1])).toMatchObject({ locked: true, open: 0, dir: 0 });
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.game.map.doors[1].open === 1);
  await page.keyboard.press('e');
  await expect(hud).toContainText(/Switch activated/i);
  await page.evaluate(() => window.game.map.updateDoors(10));
  expect(await page.evaluate(() => window.game.map.doors[1].dir)).toBe(0);
  await page.evaluate(() => document.exitPointerLock());
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  expect(await page.evaluate(() => window.game.map.doors[1])).toMatchObject({ locked: true, open: 0 });
});

test('fight through the courtyard, climb to the switch and escape', async ({ page }) => {
  test.setTimeout(30000);
  await page.goto('/?level=rooftops');
  await page.getByRole('button', { name: 'Click to start' }).click();
  const hud = page.locator('.dg-hud');
  await expect(hud).toContainText('Enter the courtyard');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.zombies.aliveCount === 2);
  await page.keyboard.up('w');
  await expect(hud).toContainText('2 remaining');
  // Resolve combat deterministically through the normal damage and kill handlers.
  await page.evaluate(() => {
    for (const z of window.game.zombies.zombies) z.hurt(999, { z: 0.5, force: 0, dirX: 1, dirY: 0 });
  });
  await expect(hud).toContainText('Use the rooftop switch');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.player.x > 16.1);
  await page.keyboard.up('w');
  expect(await page.evaluate(() => window.game.player.groundZ)).toBe(1);
  await page.evaluate(() => {
    Object.assign(window.game.player, { x: 16.5, y: 3.7, vx: 0, vy: 0, angle: -Math.PI / 2 });
  });
  await expect(hud).toContainText(/Activate switch/i);
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.game.map.doors[0].open === 1);
  await page.evaluate(() => { Object.assign(window.game.player, { y: 4.5, angle: 0 }); });
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.state === 'victory');
  await page.keyboard.up('w');
  await page.getByRole('button', { name: 'Restart' }).click();
  await expect(hud).toContainText('Enter the courtyard');
  expect(await page.evaluate(() => window.game.zombies.aliveCount)).toBe(0);
});
