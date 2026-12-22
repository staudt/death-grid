import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('inspect a shared door from both sides and find its texture', async ({ page }) => {
  await page.goto('/tools/editor.html?level=alley');
  await expect(page.locator('h1')).toHaveText('Cell 16, 12');
  await page.getByLabel('Level', { exact: true }).selectOption('testbed');
  await expect(page.locator('#play')).toHaveAttribute('href', '/?level=testbed');
  const grid = page.locator('#grid');
  for (let i = 0; i < 4; i++) await grid.press('ArrowDown');
  const details = page.locator('#details');
  await expect(details).toContainText('West edge');
  await expect(details).toContainText('door_safe');
  await grid.press('ArrowLeft');
  await expect(details).toContainText('East edge');
  await expect(details).toContainText('door_safe');
  await page.getByText('Catalog', { exact: true }).click();
  await page.getByLabel('Filter catalog').fill('door_safe');
  await expect(page.locator('#results img')).toHaveCount(1);
});

test('choose wall, floor and ceiling textures for one block and export them', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await expect(page.locator('h1')).toHaveText('Cell 7, 6');
  await page.locator('#camera').click();
  const grid = page.locator('#grid');
  await grid.press('ArrowUp');
  await grid.press('ArrowUp');
  await page.getByLabel('Raise Floor').click();
  const scene = page.locator('#scene');
  // The testbed revolver overlaps the center of this face. Sample to its left.
  const redBrick = () => scene.evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(170, 200, 20, 10).data;
    let warmth = 0;
    for (let i = 0; i < data.length; i += 4) warmth += data[i] - data[i + 2];
    return warmth > 0;
  });
  const picker = (name: string) => page.getByRole('button', { name: name + ' texture', exact: true });
  const choose = async (surface: string, texture: string, filter = '') => {
    await picker(surface).click();
    const dialog = page.getByRole('dialog');
    if (filter) await dialog.getByRole('searchbox').fill(filter);
    await dialog.getByRole('button', { name: texture, exact: true }).click();
    await expect(picker(surface)).toContainText(texture);
  };
  await choose('Floor', 'floor_tile');
  await choose('Ceiling', 'ceiling_light_panel', 'light panel');
  await expect(page.locator('#details')).toContainText('1.25');
  await choose('Wall', 'brick_red');
  await expect.poll(redBrick).toBe(true);
  await choose('Wall', 'metal_shutter');
  await expect.poll(redBrick).toBe(false);
  await page.locator('#undo').click();
  await expect.poll(redBrick).toBe(true);
  await page.locator('#redo').click();
  await expect.poll(redBrick).toBe(false);
  await choose('Upper wall', 'concrete');
  await choose('Ceiling', 'Open sky');
  await page.locator('#undo').click();
  await expect(picker('Ceiling')).toContainText('ceiling_light_panel');
  await page.locator('#redo').click();
  await expect(picker('Ceiling')).toContainText('Open sky');
  await page.locator('#undo').click();
  await grid.press('ArrowRight');
  await expect(picker('Wall')).toContainText('Automatic');
  await expect(picker('Floor')).toContainText('wet_asphalt');
  await expect(picker('Ceiling')).toContainText('Open sky');
  const pending = page.waitForEvent('download');
  await page.locator('#export').click();
  const level = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  expect(level.brushes[level.rows[4][7]]).toMatchObject({
    side: 'metal_shutter', sideUpper: 'concrete', floor: 'floor_tile', ceil: 'ceiling_light_panel',
  });
  expect(level.rows[4][8]).toBe('.');
});

test('resize an existing draft, protect its start and restore it with undo', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await page.locator('#files').click();
  await page.locator('#resizeLevel').click();
  const width = page.locator('#resizeWidth');
  const apply = page.locator('#applyResize');
  await expect(width).toHaveValue('16');
  await width.fill('8');
  await expect(page.locator('#resizeSummary')).toContainText('player start');
  await expect(apply).toBeDisabled();
  await width.fill('20');
  await page.locator('#anchorX').selectOption('1');
  await apply.click();
  await expect(page.locator('#size')).toHaveText('20 × 12');
  await expect(page.locator('h1')).toHaveText('Cell 11, 6');
  await page.locator('#undo').click();
  await expect(page.locator('#size')).toHaveText('16 × 12');
  await expect(page.locator('h1')).toHaveText('Cell 7, 6');
  await page.locator('#redo').click();
  const pending = page.waitForEvent('download');
  await page.locator('#export').click();
  const level = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  expect(level.rows[6]).toHaveLength(20);
  expect(level.rows[6][11]).toBe('P');
  expect(level.edges).toContainEqual({ x: 17, y: 10, side: 'n', brush: 'S', opens: '18,10n' });
  await page.locator('#files').click();
  await page.locator('#resizeLevel').click();
  await width.fill('14');
  await expect(apply).toHaveText('Crop and resize');
  await apply.click();
  await expect(page.locator('#size')).toHaveText('14 × 12');
  await page.locator('#undo').click();
  await expect(page.locator('#size')).toHaveText('20 × 12');
});

test('select the same map cell after panning and zooming', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await expect(page.locator('h1')).toHaveText('Cell 7, 6');
  await page.getByText('Elevations').click();
  const grid = page.locator('#grid');
  const box = (await grid.boundingBox())!;
  const x = Math.floor(box.x + box.width / 2) + 6;
  const y = Math.floor(box.y + box.height / 2) + 6;
  await page.mouse.click(x, y);
  await expect(page.locator('h1')).toHaveText('Cell 8, 6');
  const fit = await page.locator('#percent').textContent();
  await page.mouse.wheel(0, -100);
  await expect(page.locator('#percent')).not.toHaveText(fit!);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 45, { steps: 4 });
  await page.mouse.up();
  await grid.press('ArrowRight');
  await page.mouse.click(x + 90, y + 45);
  await expect(page.locator('h1')).toHaveText('Cell 8, 6');
  await page.getByRole('button', { name: 'Fit' }).click();
  await expect(page.locator('#percent')).toHaveText(fit!);
});

test('paint a stroke, undo, redo and export a height edit', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await expect(page.locator('h1')).toHaveText('Cell 7, 6');
  const grid = page.locator('#grid');
  const box = (await grid.boundingBox())!;
  const x = box.x + box.width / 2 + 6;
  const y = box.y + box.height / 2 + 6;
  await page.getByRole('button', { name: 'Paint', exact: true }).click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 65, y);
  await page.mouse.up();
  const details = page.locator('#details');
  await expect(details).toContainText('brick_red');
  await page.keyboard.press('Control+z');
  await expect(details).not.toContainText('brick_red');
  await expect(page.locator('#undo')).toBeDisabled();
  await page.keyboard.press('Control+Shift+z');
  await page.getByRole('button', { name: 'Raise Floor' }).click();
  await expect(details).toContainText('2.25');
  await page.getByLabel('Level', { exact: true }).selectOption('alley');
  await expect(page.locator('#undo')).toBeDisabled();
  await page.getByLabel('Level', { exact: true }).selectOption('testbed');
  await expect(page.locator('#play')).toHaveText('Play original');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await pending;
  const level = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(level.rows[6]).toContain('P###');
  expect(level.floorZ[6]).toContain('d');
  expect(level.edges).toContainEqual({ x: 7, y: 10, side: 'w', brush: 'D' });
});

test('preview, draw and erase shared borders without affecting adjacent cells', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await page.getByRole('button', { name: 'Edge', exact: true }).click();
  await page.getByLabel('Edge brush').selectOption('Chainlink fence');
  const box = (await page.locator('#grid').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 2, y + 9);
  await expect(page.locator('#position')).toContainText('W (8, 6) x1');
  await page.mouse.down();
  await page.mouse.move(x + 4, y + 47);
  await expect(page.locator('#undo')).toBeDisabled();
  await page.mouse.up();
  await expect(page.locator('#details')).toContainText('chainlink_fence');
  await page.locator('#undo').click();
  await expect(page.locator('#details')).not.toContainText('chainlink_fence');
  await page.locator('#redo').click();
  await page.getByRole('button', { name: 'Erase' }).click();
  await page.mouse.click(x + 2, y + 9);
  await expect(page.locator('#details')).not.toContainText('chainlink_fence');
  await page.locator('#grid').press('ArrowDown');
  await expect(page.locator('#details')).toContainText('chainlink_fence');
  await page.locator('#grid').press('Escape');
  await expect(page.locator('#select')).toHaveAttribute('aria-pressed', 'true');
});

test('selecting cells leaves the live camera in place until a double-click', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await page.locator('#camera').click();
  const grid = page.locator('#grid');
  const pixels = () => page.locator('#scene').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const start = await pixels();
  const { width, height } = (await grid.boundingBox())!;
  const position = { x: width / 2 + 8, y: height / 2 + 8 };
  await grid.click({ position });
  await expect(page.locator('h1')).not.toHaveText('Cell 7, 6');
  await grid.press('ArrowRight');
  expect(await pixels() === start).toBe(true);
  await grid.dblclick({ position });
  expect(await pixels() === start).toBe(false);
});

test('paint low walls and resize just one segment from either side', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await page.locator('#edge').click();
  const size = page.getByLabel('Wall height', { exact: true });
  await expect(size).toHaveValue('1');
  await size.fill('0.5');
  const grid = page.locator('#grid');
  const box = (await grid.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y + 5);
  await page.mouse.down();
  await page.mouse.move(x, y + 40);
  await page.mouse.up();
  await expect(size).toHaveValue('0.5');
  await page.locator('#select').click();
  const west = page.getByLabel('West wall height');
  await expect(west).toHaveValue('0.5');
  await west.fill('0.25');
  await west.press('Enter');
  await grid.press('ArrowLeft');
  const east = page.getByLabel('East wall height');
  await expect(east).toHaveValue('0.25');
  await grid.press('ArrowUp');
  await expect(east).toHaveValue('0.5');
  await page.locator('#undo').click();
  await grid.press('ArrowDown');
  await expect(east).toHaveValue('0.5');
  await page.locator('#redo').click();
  await expect(east).toHaveValue('0.25');
});

test('step a single chain-link fence up and down from the inspector', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await expect(page.locator('h1')).toHaveText('Cell 7, 6');
  const grid = page.locator('#grid');
  for (let i = 0; i < 6; i++) await grid.press('ArrowRight');
  for (let i = 0; i < 3; i++) await grid.press('ArrowUp');
  const size = page.getByLabel('East wall height');
  await expect(size).toHaveValue('1.3');
  await page.getByRole('button', { name: 'Lower East wall' }).click();
  await expect(size).toHaveValue('1.05');
  await expect(page.locator('#details')).toContainText('0 / 1.05');
  await grid.press('ArrowUp');
  await expect(size).toHaveValue('1.3');
  await grid.press('ArrowDown');
  await page.getByRole('button', { name: 'Raise East wall' }).click();
  await expect(size).toHaveValue('1.3');
  await page.locator('#undo').click();
  await expect(size).toHaveValue('1.05');
});

test('edit a switch from either side of the wall', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await expect(page.locator('h1')).toHaveText('Cell 7, 6');
  const grid = page.locator('#grid');
  for (let i = 0; i < 6; i++) await grid.press('ArrowRight');
  for (let i = 0; i < 3; i++) await grid.press('ArrowDown');
  const south = page.getByLabel('South switch target');
  await page.getByLabel('South wall height').fill('0.6');
  await page.getByLabel('South wall height').press('Enter');
  await expect(south).toHaveValue('14,10n');
  await south.selectOption('7,10w');
  await grid.press('ArrowDown');
  await expect(page.getByLabel('North switch target')).toHaveValue('7,10w');
});

test('author encounter groups and an exit in an explore room', async ({ page }) => {
  await page.goto('/tools/editor.html?level=alley');
  await page.getByRole('button', { name: 'Objects', exact: true }).click();
  const types = page.getByLabel('Object type');
  await expect(types.getByRole('group', { name: 'Explore' })).toBeHidden();

  await page.locator('#files').click();
  await page.locator('#fileName').fill('encounter_room');
  await page.locator('#create').click();
  await expect(page.getByLabel('Level', { exact: true })).toHaveValue('encounter_room');
  await page.getByRole('button', { name: 'Objects', exact: true }).click();

  const grid = page.locator('#grid');
  const { width, height } = (await grid.boundingBox())!;
  const scale = Math.min((width - 60) / 16, (height - 60) / 12, 96);
  const place = async (type: string, col: number) => {
    await types.selectOption(type);
    await grid.click({ position: { x: width / 2 + (col - 7.5) * scale, y: height / 2 + scale / 2 } });
  };
  await place('encounter', 6);
  const encounter = page.getByLabel('Encounter group');
  await expect(encounter).toHaveValue('');
  await encounter.fill(' courtyard ');
  await encounter.press('Tab');
  await expect(encounter).toHaveValue('courtyard');

  await place('zombie_spawn', 7);
  const spawn = page.getByLabel('Enemy spawn group');
  await spawn.fill('courtyard');
  await spawn.press('Tab');
  const facing = page.getByLabel('Facing (degrees)');
  await expect(facing).toHaveValue('');
  await page.getByRole('button', { name: 'Face north', exact: true }).click();
  await expect(facing).toHaveValue('270');
  await page.getByLabel('Enemy type').selectOption('electrician');
  await place('zombie_spawn', 8);
  await facing.fill('45');
  await facing.press('Tab');
  await expect(page.getByRole('button', { name: 'Face southeast' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Face toward encounter' }).click();
  await expect(facing).toHaveValue('');
  await spawn.fill('roof');
  await spawn.press('Tab');
  await spawn.fill(' ');
  await spawn.press('Tab');
  await expect(spawn).toHaveValue('');

  await place('exit', 9);
  const hint = page.getByLabel('Exit hint');
  await hint.fill('Find the green door');
  await hint.press('Tab');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const level = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  expect(level.entities.slice(1)).toEqual([
    { type: 'encounter', x: 6.5, y: 6.5, group: 'courtyard' },
    { type: 'zombie_spawn', x: 7.5, y: 6.5, group: 'courtyard', angle: 4.7124, enemy: 'electrician' },
    { type: 'zombie_spawn', x: 8.5, y: 6.5 },
    { type: 'exit', x: 9.5, y: 6.5, hint: 'Find the green door' },
  ]);
});

test('the favela catalog applies a sky to the level without repainting a brush', async ({ page }) => {
  await page.goto('/tools/editor.html?level=testbed');
  await page.getByText('Catalog', { exact: true }).click();
  await page.getByLabel('Filter catalog').fill('favela_');
  await expect(page.locator('#results img')).toHaveCount(51);
  await expect(page.locator('#objectType option[value^="prop:favela_"]')).toHaveCount(16);
  await page.getByText('favela_sky', { exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const level = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  expect(level.sky).toBe('favela_sky');
  expect(JSON.stringify(level.brushes)).not.toContain('favela_sky');
});
