import { expect, test, type Page } from '@playwright/test';
import type { Game } from '../../src/game/game';

declare global {
  interface Window {
    game: Game;
  }
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
});

// Move a real pickup to the player for tests that need a specific firearm.
async function collectGun(page: Page, kind: 'weapon_revolver' | 'weapon_shotgun' | 'weapon_smg' = 'weapon_revolver') {
  const time = await page.evaluate(kind => {
    const g = window.game;
    const item = g.pickups.items.find(item => item.kind === kind)!;
    item.x = g.player.x;
    item.y = g.player.y;
    return g.time;
  }, kind);
  await page.waitForFunction(t => window.game.time >= t + 0.65, time);
  expect(await page.evaluate(() => window.game.weapons.currentId)).toBe(
    kind === 'weapon_revolver' ? 'pistol' : kind === 'weapon_shotgun' ? 'shotgun' : 'smg',
  );
}

test('bottom bar loads the portrait and raster icons and tracks the active firearm', async ({ page }) => {
  await page.goto('/?level=freight');
  await page.getByRole('button', { name: 'Click to start' }).click();
  const bar = page.locator('.dg-bar');
  await expect(bar.locator('.dg-slot.active')).toHaveAttribute('title', 'MACHETE');
  await expect(bar.locator('img')).toHaveCount(7);
  await expect.poll(() => bar.evaluate(root => Array.from(root.querySelectorAll('img')).every(img =>
    img.naturalWidth > 0 && img.src.endsWith('.png')))).toBe(true);
  await expect.poll(() => bar.locator('canvas').evaluate(face =>
    (face as HTMLCanvasElement).getContext('2d')!.getImageData(32, 32, 1, 1).data[3])).toBe(255);
  await collectGun(page, 'weapon_shotgun');
  await expect(bar.locator('.dg-slot.active')).toHaveAttribute('title', 'SHOTGUN');
  await expect(bar.locator('.dg-ammo-icon img')).toHaveAttribute('src', /shell\.png$/);
  await expect(bar.locator('.dg-ammo-mag.dg-digits')).toHaveText('6');
});

test('slot 1 starts with a machete that swings and blocks without an ammo count', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  const hud = () => page.evaluate(() => window.game.weapons.hud());
  expect((await hud()).weapons.find((weapon) => weapon.slot === 1)).toMatchObject({
    name: 'MACHETE', owned: true, active: true,
  });
  expect((await hud()).weapons.filter(w => w.owned)).toHaveLength(1);

  await page.keyboard.press('1');
  await expect(page.locator('.dg-ammo-mag')).toHaveText('MACHETE');
  await expect(page.locator('.dg-ammo-res')).toBeEmpty();

  // The HUD changes when the draw begins. Wait for the weapon to come up.
  const drawn = await page.evaluate(() => window.game.time);
  await page.waitForFunction(t => window.game.time >= t + 0.3, drawn);
  await page.mouse.down();
  const meter = page.locator('.dg-melee-meter');
  await expect(meter).toHaveClass(/full/);
  expect(await page.evaluate(() => window.game.weapons.swinging)).toBe(false);
  await page.mouse.up();
  await page.waitForFunction(() => window.game.weapons.swinging);
  await expect(meter).toBeHidden();
  await page.waitForFunction(() => !window.game.weapons.swinging);
  await page.mouse.click(480, 270);
  await page.waitForFunction(() => window.game.weapons.swinging);
  await page.waitForFunction(() => !window.game.weapons.swinging);
  await page.mouse.down({ button: 'right' });
  await page.waitForFunction(() => window.game.weapons.blocking);
  const damage = await page.evaluate(() => {
    const { ctx, player } = window.game;
    const x = Math.cos(player.angle);
    const y = Math.sin(player.angle);
    const initial = player.health + player.armor;
    ctx.damagePlayer(10, player.x + x, player.y + y, 'melee');
    const front = initial - player.health - player.armor;
    ctx.damagePlayer(10, player.x - x, player.y - y, 'melee');
    const rear = initial - player.health - player.armor;
    ctx.damagePlayer(10, player.x + x, player.y + y);
    return [front, rear, initial - player.health - player.armor];
  });
  expect(damage).toEqual([0, 10, 20]);
  await page.mouse.up({ button: 'right' });
  await page.waitForFunction(() => !window.game.weapons.blocking);

  await page.keyboard.press('2');
  await page.mouse.wheel(0, 100);
  const before = await page.evaluate(() => window.game.time);
  await page.waitForFunction(t => window.game.time > t + 0.5, before);
  expect((await hud()).ammoType).toBe('');
});

test('preview a nonlethal knockdown and recovery in the courtyard', async ({ page }) => {
  await page.goto('/?level=rooftops&enemy=sprinter');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.zombies.zombies.some(z => z.roused));
  await page.keyboard.up('w');
  await page.waitForFunction(() => window.game.zombies.zombies[0].state === 'chase');
  expect(await page.evaluate(() => window.game.weapons.has('pistol'))).toBe(true);
  const hp = await page.evaluate(() => window.game.zombies.zombies[0].hp);
  await page.keyboard.press('k');
  await page.waitForFunction(() => window.game.zombies.zombies[0].state === 'down');
  await page.waitForFunction(() => window.game.zombies.zombies[0].state === 'getUp');
  await page.waitForFunction(() => window.game.zombies.zombies[0].state === 'chase');
  expect(await page.evaluate(() => window.game.zombies.zombies[0].hp)).toBe(hp);
});

test('a Possessed caught in an Electrician volley gets up and retaliates', async ({ page }) => {
  await page.goto('/?level=freight');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  const result = await page.evaluate(() => {
    const g = window.game;
    g.zombies.clear();
    const caster = g.zombies.spawn(4.5, 21.5, 'electrician');
    const victim = g.zombies.spawn(3, 21.5, 'possessed');
    let fell = false;
    for (let tick = 0; tick < 600 && caster.hp === caster.maxHp; tick++) {
      g.update(1 / 60);
      // Draw follow-up shots away from the victim and stay outside contact shock range. A volley can kill
      // a slow Possessed before it closes the gap.
      if (!fell && victim.state === 'knockdown') Object.assign(g.player, { x: 5.5, y: 22.6 });
      if (victim.state === 'down') fell = true;
    }
    return { fell, retaliated: caster.hp < caster.maxHp, alive: victim.alive, kills: g.stats.kills };
  });
  expect(result).toEqual({ fell: true, retaliated: true, alive: true, kills: 0 });
});

test('close electrical contact drains health without pushing the player out of range', async ({ page }) => {
  await page.goto('/?level=testbed&enemy=electrician');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  const result = await page.evaluate(() => {
    const game = window.game;
    game.zombies.clear();
    const p = game.player;
    Object.assign(p, { x: 7.5, y: 6.5, angle: 0, armor: 0 });
    game.zombies.spawn(8.5, 6.5);
    const initial = p.health;
    for (let i = 0; i < 90 && p.health === initial; i++) game.update(1 / 60);
    if (p.health === initial) throw new Error('No initial shock');
    const hp = p.health;
    // Sample between the fifth and sixth follow-up shocks (0.70 and 0.84 seconds).
    for (let i = 0; i < 46; i++) game.update(1 / 60);
    const contact = p.health;
    const x = p.x;
    p.x -= 1;
    for (let i = 0; i < 20; i++) game.update(1 / 60);
    return { x, damage: hp - contact, after: contact - p.health };
  });
  expect(result).toEqual({ x: 7.5, damage: 20, after: 0 });
});

test('the Bruiser kick holds fire until the player gets up before the burst', async ({ page }) => {
  await page.goto('/?level=testbed&enemy=bruiser');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await collectGun(page);
  await page.evaluate(() => {
    const game = window.game;
    game.zombies.clear();
    Object.assign(game.player, { x: 7.5, prevX: 7.5, y: 6.5, prevY: 6.5, angle: 0 });
    game.zombies.spawn(8.5, 6.5);
  });
  await page.waitForFunction(() => window.game.player.recovering);
  await page.mouse.down();
  await page.waitForFunction(() => window.game.player.x < 6);
  expect(await page.evaluate(() => window.game.weapons.hud().ammoMag)).toBe(6);
  await page.waitForFunction(() => window.game.weapons.hud().ammoMag === 5);
  await page.mouse.up();
  expect(await page.evaluate(() => window.game.player.recovering)).toBe(false);
  expect(await page.evaluate(() => window.game.player.health)).toBe(88);
});

test('holding E fills the meter and kicks only on release', async ({ page }) => {
  await page.goto('/?level=testbed&enemy=possessed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await collectGun(page);
  await page.keyboard.down('e');
  const meter = page.locator('.dg-melee-meter');
  await expect(meter).toBeVisible();
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.keyboard.down('w');
  await expect(meter).toHaveClass(/full/);
  const stance = await page.evaluate(() => {
    const { player, weapons } = window.game;
    return { raised: player.kneeUp, sprint: player.sprinting, ammo: weapons.hud().ammoMag };
  });
  expect(stance).toEqual({ raised: true, sprint: false, ammo: 6 });
  await page.keyboard.up('w');
  await page.keyboard.up('Shift');
  await page.mouse.up();
  expect(await meter.evaluate(el => parseFloat(getComputedStyle(el, '::before').height))).toBeGreaterThan(0);
  expect(await page.evaluate(() => {
    const { zombies, player } = window.game;
    const waiting = zombies.kickTime === Infinity;
    zombies.clear();
    Object.assign(player, { x: 7.5, y: 6.5, angle: 0 });
    const target = zombies.spawn(8.6, 6.5);
    target.state = 'chase';
    return waiting;
  })).toBe(true);
  await page.keyboard.up('e');
  await expect(meter).toBeHidden();
  expect(await page.evaluate(() => window.game.player.kneeUp)).toBe(false);
  const hit = await page.evaluate(() => {
    const target = window.game.zombies.zombies[0];
    return { damage: target.maxHp - target.hp, state: target.state };
  });
  expect(hit).toEqual({ damage: 45, state: 'knockdown' });
});

test('a kick blocks held fire until the weapon comes back up', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await collectGun(page);
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.game.zombies.kickTime < 0.3);
  await page.mouse.down();
  await page.waitForFunction(() => window.game.zombies.kickTime >= 0.35);
  expect(await page.evaluate(() => window.game.weapons.hud().ammoMag)).toBe(6);
  await page.waitForFunction(() => window.game.weapons.hud().ammoMag === 5);
  expect(await page.evaluate(() => window.game.zombies.kickTime)).toBeGreaterThanOrEqual(0.48);
  await page.mouse.up();
});

test('a low .38 hit trips a nearby Possessed and a headshot finishes it after recovery', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await collectGun(page);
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

for (const slot of [2, 3, 4]) {
  test(`slot ${slot} inspection is cosmetic and yields immediately to aiming and firing`, async ({ page }) => {
    await page.goto('/?level=testbed');
    await page.getByRole('button', { name: 'Click to start' }).click();
    await page.waitForFunction(() => window.game.state === 'playing');
    const ammo = slot === 4 ? 30 : 6;
    await collectGun(page, slot === 2 ? 'weapon_revolver' : slot === 3 ? 'weapon_shotgun' : 'weapon_smg');
    const inspect = async () => {
      await page.keyboard.press('i');
      await page.waitForFunction(() => window.game.weapons.inspecting);
    };
    await inspect();
    await page.waitForFunction(() => !window.game.weapons.inspecting);
    expect(await page.evaluate(() => window.game.weapons.hud().ammoMag)).toBe(ammo);
    await inspect();
    await page.mouse.down({ button: 'right' });
    await page.waitForFunction(() => window.game.weapons.aim > 0.5);
    expect(await page.evaluate(() => window.game.weapons.inspecting)).toBe(false);
    await page.mouse.up({ button: 'right' });
    await inspect();
    await page.mouse.down();
    await page.waitForFunction(start => window.game.weapons.hud().ammoMag < start, ammo);
    expect(await page.evaluate(() => window.game.weapons.inspecting)).toBe(false);
    await page.mouse.up();
  });
}

test('the collected six-shot revolver fires once per press and reloads', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await collectGun(page);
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

  await collectGun(page, 'weapon_shotgun');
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

test('RELOAD appears above the reticle for the last two rounds and clears on auto-reload', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await collectGun(page);
  const prompt = page.locator('.dg-reload-prompt');
  const ammo = page.locator('.dg-ammo-mag');
  for (let mag = 6; mag > 0; mag--) {
    await expect(async () => {
      if (await page.evaluate(() => window.game.weapons.hud().ammoMag) === mag) {
        await page.mouse.down();
        await page.mouse.up();
      }
      expect(await page.evaluate(() => window.game.weapons.hud().ammoMag)).toBe(mag - 1);
    }).toPass({ intervals: [100], timeout: 2000 });
    if (mag === 4) await expect(prompt).toBeHidden();
    if (mag === 3 || mag === 2) {
      await expect(prompt).toBeVisible();
      await expect(prompt).toHaveText('RELOAD');
      await expect(ammo).toHaveText(String(mag - 1));
      const box = (await prompt.boundingBox())!;
      const view = page.viewportSize()!;
      expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(1);
      expect(box.y + box.height).toBeLessThan(view.height / 2 - 20);
    }
  }
  await expect(ammo).toHaveText('RELOADING');
  await expect(prompt).toBeHidden();
  await expect(ammo).toHaveText('6');
});

test('ammo collected before a gun stays in reserve without unlocking the gun', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await page.evaluate(() => {
    const { pickups, player } = window.game;
    pickups.spawn(player.x, player.y, 'ammo_shells');
    pickups.spawn(player.x, player.y, 'ammo_9mm');
  });
  await page.waitForFunction(() => !window.game.pickups.items.some(i => i.kind.startsWith('ammo_')));
  const hud = () => page.evaluate(() => window.game.weapons.hud());
  expect((await hud()).weapons.filter(w => w.owned).map(w => w.slot)).toEqual([1]);
  await collectGun(page, 'weapon_shotgun');
  expect(await hud()).toMatchObject({ ammoMag: 6, ammoReserve: 20 });
  await collectGun(page, 'weapon_smg');
  expect(await hud()).toMatchObject({ ammoMag: 30, ammoReserve: 120 });
});

test('last magazine warns above the reticle until ammo is picked up', async ({ page }) => {
  await page.goto('/?level=testbed');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  await page.evaluate(() => {
    const guns = window.game.weapons;
    guns.give('smg');
    guns['pool'].set('9MM', 0);
    guns['cores'].find(core => core.def.id === 'smg')!.mag = 8;
  });
  await page.waitForFunction(() => window.game.weapons.currentId === 'smg');
  const prompt = page.locator('.dg-reload-prompt');
  await expect(prompt).toBeHidden();
  await page.mouse.down();
  await expect(prompt).toBeVisible();
  await expect(prompt).toHaveText('LOW AMMO');
  await expect(prompt).toHaveText('NO AMMO');
  await page.mouse.up();
  await page.evaluate(() => window.game.weapons.addAmmo('9MM', 30));
  await expect(prompt).not.toHaveText('NO AMMO');
});

test('survival loads the current wave roster without the retired atlas', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.goto('/?level=alley');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  const kinds = await page.evaluate(() => {
    const g = window.game;
    g.waves!.update(5);
    g.waves!.update(0.5);
    g.zombies.spawn(3.5, 3.5, 'sprinter');
    g.zombies.spawn(4.5, 3.5, 'bruiser');
    return g.zombies.zombies.map(z => z.kind);
  });
  expect(kinds).toEqual(['possessed', 'sprinter', 'bruiser']);
  expect(requests.some(path => path.includes('/sprites/zombie.'))).toBe(false);
});

test('start a survival run, walk, pause and restart', async ({ page }) => {
  await page.goto('/?level=alley');
  await page.getByRole('button', { name: 'Click to start' }).click();
  await expect(page.locator('.dg-hud')).toContainText(/Wave 1/i);
  await collectGun(page);
  const start = await page.evaluate(() => window.game.player.y);
  await page.keyboard.down('w');
  await page.waitForFunction((y) => window.game.player.y < y - 0.2, start);
  await page.keyboard.up('w');
  await page.evaluate(() => document.exitPointerLock());
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  expect(await page.evaluate(() => window.game.player.y)).toBeCloseTo(start);
  expect(await page.evaluate(() => window.game.weapons.hud().weapons.filter(w => w.owned).map(w => w.slot))).toEqual([1]);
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
  await page.keyboard.press('f');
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
  await page.keyboard.press('f');
  await face(13.5);
  await expect(hud).toContainText(/Activate switch/i);
  expect(await page.evaluate(() => window.game.map.doors[1])).toMatchObject({ locked: true, open: 0, dir: 0 });
  await page.keyboard.press('f');
  await page.waitForFunction(() => window.game.map.doors[1].open === 1);
  await page.keyboard.press('f');
  await expect(hud).toContainText(/Switch activated/i);
  await page.evaluate(() => window.game.map.updateDoors(10));
  expect(await page.evaluate(() => window.game.map.doors[1].dir)).toBe(0);
  await page.evaluate(() => document.exitPointerLock());
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  expect(await page.evaluate(() => window.game.map.doors[1])).toMatchObject({ locked: true, open: 0 });
});

for (const scenario of [
  {
    name: 'Moonrise Market', url: '/', groups: [2, 2, 3, 4, 20], smgAt: 3,
    path: [[15.5, 18.5], [15.5, 8.5], [26.5, 8.5], [26.5, 14.5], [37.5, 14.5], [37.5, 12.5], [52.5, 12.5]],
  },
  {
    name: 'Freight Loop', url: '/?level=freight', groups: [6, 5, 8, 4, 7], smgAt: 0,
    path: [[21.5, 21.5], [21.5, 24.5], [36.5, 24.5], [36.5, 7.5], [1.5, 7.5]],
  },
]) test(scenario.name + ' connects every fight and the exit on foot', async ({ page }) => {
  await page.goto(scenario.url);
  await page.getByRole('button', { name: 'Click to start' }).click();
  await page.waitForFunction(() => window.game.state === 'playing');
  const result = await page.evaluate(path => {
    const g = window.game;
    const p = g.player;
    const groups: number[] = [];
    let smgAt = -1;
    // Walk the route through collision and step handling. Resolve each fight at activation.
    for (const [x, y] of path) {
      for (let step = 0; step < 500 && g.state === 'playing'; step++) {
        const d = Math.hypot(x - p.x, y - p.y);
        if (d < 0.05) break;
        p.moveAndSlide((x - p.x) * 0.1 / d, (y - p.y) * 0.1 / d, g.map);
        g.update(1 / 60);
        // Every enemy stands idle from the start. Count and resolve each group as it is roused.
        const awake = g.zombies.zombies.filter(z => z.alive && z.roused);
        if (!awake.length) continue;
        if (smgAt < 0 && g.weapons.has('smg')) smgAt = groups.length;
        groups.push(awake.length);
        for (const z of awake) z.hurt(999, { z: 0.5, force: 0, dirX: 1, dirY: 0 });
      }
    }
    return { groups, smgAt, allGuns: g.weapons.hud().weapons.every(w => w.owned), state: g.state, height: p.groundZ, health: g.zombies.zombies.map(z => z.maxHp) };
  }, scenario.path);
  expect(result.groups).toEqual(scenario.groups);
  expect(result.allGuns).toBe(true);
  expect(result.smgAt).toBe(scenario.smgAt);
  expect(result.health).toEqual(expect.arrayContaining([105, 120]));
  expect(result.height).toBe(1);
  expect(result.state).toBe('victory');
});

test('fight through the courtyard, climb to the switch and escape', async ({ page }) => {
  test.setTimeout(30000);
  await page.goto('/?level=rooftops');
  await page.getByRole('button', { name: 'Click to start' }).click();
  const hud = page.locator('.dg-hud');
  await expect(hud).toContainText('Enter the courtyard');
  // Both courtyard enemies already stand at their marks, idle until the player arrives.
  expect(await page.evaluate(() => window.game.zombies.zombies.map(z => z.state))).toEqual(['idle', 'idle']);
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.zombies.zombies.every(z => !z.idle));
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
  await page.keyboard.press('f');
  await page.waitForFunction(() => window.game.map.doors[0].open === 1);
  await page.evaluate(() => { Object.assign(window.game.player, { y: 4.5, angle: 0 }); });
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.state === 'victory');
  await page.keyboard.up('w');
  await page.getByRole('button', { name: 'Restart' }).click();
  await expect(hud).toContainText('Enter the courtyard');
  expect(await page.evaluate(() => window.game.zombies.zombies.map(z => z.state))).toEqual(['idle', 'idle']);
});
