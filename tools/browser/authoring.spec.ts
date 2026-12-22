import testbed from '../../src/content/levels/testbed.json' with { type: 'json' };
import { expect, test } from '@playwright/test';
import type { WorldSprite } from '../../src/render/sprites';

test('fenced enemies warn but allow saving and playtesting', async ({ page }) => {
  const level = {
    version: 2, name: 'Fence', mode: 'explore', rows: ['#####', '#...#', '#...#', '#...#', '#####'],
    brushes: { '#': { floorZ: 2, side: 'brick_red' }, '.': {} },
    defaultFloor: 'wet_asphalt', defaultCeil: null, sky: 'sky_night',
    ambient: testbed.ambient, fog: testbed.fog, lights: [],
    entities: [{ type: 'player_start', x: 1.5, y: 1.5 }, { type: 'zombie_spawn', x: 2.5, y: 3.5 }],
    edgeBrushes: { fence: { tex: 'chainlink_fence', cutout: true, z1: 1.3 } },
    edges: [1, 2, 3].map(x => ({ x, y: 3, side: 'n', brush: 'fence' })),
  };
  await page.goto('/tools/editor.html');
  await page.locator('#files').click();
  await page.locator('#import').setInputFiles({
    name: 'fence_' + Date.now() + '.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(level)),
  });
  await expect(page.locator('#check')).toHaveText('Checks 1');
  await page.locator('#check').click();
  await expect(page.locator('#issues')).toContainText('Enemy at 2, 3 has no walking route');
  await page.locator('#save').click();
  await expect(page.locator('#notice')).toContainText('Saved');
  const pending = page.waitForEvent('popup');
  await page.locator('#test').click();
  const game = await pending;
  await expect(game.getByRole('button', { name: 'Click to start' })).toBeVisible();
  await game.close();
});

test('preview, save and play individual enemy types in an Explore room', async ({ page }) => {
  const key = 'roster_' + Date.now();
  await page.goto('/tools/editor.html');
  await page.locator('#files').click();
  await page.locator('#fileName').fill(key);
  await page.locator('#create').click();
  await page.locator('#objects').click();
  await page.locator('#objectType').selectOption('zombie_spawn');
  const grid = page.locator('#grid');
  const { width, height } = (await grid.boundingBox())!;
  const scale = Math.min((width - 60) / 16, (height - 60) / 12, 96);
  const type = page.getByLabel('Enemy type');
  const names = ['possessed', 'sprinter', 'electrician', 'bruiser'];
  for (const [i, name] of names.entries()) {
    await grid.click({ position: { x: width / 2 + (i * 2 - 3.5) * scale, y: height / 2 + scale / 2 } });
    await expect(type).toHaveValue('possessed');
    await type.selectOption(name);
    const image = page.getByRole('img', { name: name + ' preview' });
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBeGreaterThan(0);
  }
  await page.locator('#undo').click();
  await expect(type).toHaveValue('possessed');
  await page.locator('#redo').click();
  await expect(type).toHaveValue('bruiser');
  await page.locator('#save').click();
  await expect(page.locator('#notice')).toContainText('Saved');
  await page.reload();
  await page.locator('#files').click();
  await page.locator('#fileName').fill(key);
  await page.locator('#openFile').click();
  await expect(page.locator('#level')).toHaveValue(key);
  const pending = page.waitForEvent('popup');
  await page.locator('#test').click();
  const game = await pending;
  await game.bringToFront();
  await game.getByRole('button', { name: 'Click to start' }).click();
  await game.waitForFunction(() => window.game.state === 'playing');
  const kinds = await game.evaluate(() => {
    const g = window.game;
    const sprites: WorldSprite[] = [];
    g.zombies.collectSprites(sprites, g.player.x, g.player.y);
    return sprites.map(s => s.atlas.name.split('-')[0]);
  });
  expect(kinds).toEqual(names);
  await game.close();
});

test('create, edit, save, reopen and play a room with the live renderer', async ({ page }) => {
  const key = 'room_' + Date.now();
  await page.goto('/tools/editor.html');
  await page.locator('#files').click();
  await page.locator('#fileName').fill(key);
  await page.locator('#title').fill('Studio room');
  await page.locator('#create').click();
  await expect(page.locator('#level')).toHaveValue(key);
  await page.locator('#camera').click();
  const scene = page.locator('#scene');
  await expect(scene).toBeVisible();
  const pixels = () => scene.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const initial = await pixels();
  await scene.focus();
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction((before) => document.querySelector<HTMLCanvasElement>('#scene')!.toDataURL() !== before, initial);
  await page.keyboard.up('ArrowRight');
  await page.locator('#home').click();
  await page.locator('#objects').click();
  await page.locator('#objectType').selectOption('prop:crate');
  const grid = page.locator('#grid');
  await grid.click();
  await expect(page.locator('#details')).toContainText('crate');
  const box = (await grid.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x + 7, y + 7);
  await page.mouse.down();
  await page.mouse.move(x + 53, y + 7, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#details')).toContainText('crate');
  await page.locator('#objectType').selectOption('light');
  await page.mouse.click(x - 30, y - 20);
  await page.getByLabel('Radius').fill('5');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Radius')).toHaveValue('5');
  await page.locator('#save').click();
  await expect(page.locator('#notice')).toContainText('Saved');
  await page.reload();
  await page.locator('#files').click();
  await page.locator('#fileName').fill(key);
  await page.locator('#openFile').click();
  await expect(page.locator('#level')).toHaveValue(key);
  await page.getByLabel('Raise Floor').click();
  const pending = page.waitForEvent('popup');
  await page.locator('#test').click();
  const game = await pending;
  await game.waitForURL('**/?playtest=1');
  await game.bringToFront();
  await game.getByRole('button', { name: 'Click to start' }).click();
  await game.waitForFunction(() => window.game.state === 'playing');
  const room = await game.evaluate(() => ({
    title: window.game.level.name,
    crate: window.game.map.entities.find((e) => e.name === 'crate')?.x,
    radius: window.game.level.lights[0].radius,
    floor: window.game.player.z,
  }));
  expect(room.title).toBe('Studio room');
  expect(room.radius).toBe(5);
  expect(room.crate).toBeGreaterThan(8.5);
  expect(room.floor).toBeCloseTo(0.25);
  await game.close();
  await page.locator('#undo').click();
  await expect(page.locator('#undo')).toBeDisabled();
});

test('edit a shared texture, paint rectangles, sample and fill', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await page.locator('#browse').click();
  await page.getByLabel('Edit brush').selectOption('.');
  await page.getByLabel('Filter catalog').fill('floor_tile');
  await page.locator('#results button').click();
  await page.getByText('Use brush').click();
  await page.locator('#shape').selectOption('pick');
  const grid = page.locator('#grid');
  const box = (await grid.boundingBox())!;
  const x = box.x + box.width / 2 + 5;
  const y = box.y + box.height / 2 + 5;
  await page.mouse.click(x, y);
  await expect(page.locator('#brush')).toHaveValue('.');
  await page.locator('#brush').selectOption('#');
  await page.locator('#shape').selectOption('rect');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 43, y + 28);
  await page.mouse.up();
  await expect(page.locator('#details')).toContainText('brick_red');
  await page.locator('#brush').selectOption('.');
  await page.locator('#shape').selectOption('fill');
  await page.mouse.click(x, y);
  await expect(page.locator('#details')).toContainText('floor_tile');
  await expect(page.locator('#details')).not.toContainText('brick_red');
});

test('round-trip the testbed and refuse an outdated overwrite', async ({ page }) => {
  const key = 'testbed_copy_' + Date.now();
  await page.goto('/tools/editor.html?level=testbed');
  await page.locator('#files').click();
  await page.locator('#fileName').fill(key);
  await page.locator('#saveAs').click();
  await expect(page.locator('#notice')).toContainText('Saved');
  const url = '/__levels/' + key;
  expect(await (await page.request.get(url)).json()).toEqual(testbed);
  const status = await page.evaluate(async ({ url, level }) => {
    const put = async (name: string) => (await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level: { ...level, name }, previous: level }),
    })).status;
    return [await put('Fresh'), await put('Stale')];
  }, { url, level: testbed });
  expect(status).toEqual([200, 409]);
  expect((await (await page.request.get(url)).json()).name).toBe('Fresh');
});
