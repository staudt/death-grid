/** Run with npx tsx tools/sprites/revolver.ts. Transparent sources need no chroma key. */
import sharp from 'sharp';
import { writeFileSync } from 'node:fs';
import type { SpriteAtlas } from '../../src/assets/atlas';
import { WEAPON_DEFS } from '../../src/game/weapons';
import { drawScreenFrame } from '../../src/render/sprites';
import { renderShot, shots } from '../scenes';
import { blit, createImage, shelfPack, type RGBA } from './lib';

const poses: { image: RGBA; x: number; y: number }[] = [];
const raw = (width: number, height: number) => ({ width, height, channels: 4 as const });

async function readPose(input: ReturnType<typeof sharp>): Promise<RGBA> {
  const { data, info } = await input.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) data[i] = data[i] >= 128 ? 255 : 0;
  return { data, width: info.width, height: info.height };
}

// Work in 480x270 alley coordinates. Keep the red sight at (276,156) at rest.
const closed = await sharp('assets/sheets/revolver-idle-grit.png')
  .extract({ left: 452, top: 120, width: 964, height: 756 })
  .resize(137, 125, { fit: 'fill' }).png().toBuffer();
const burst = await readPose(sharp(Buffer.from(`<svg width="90" height="90" xmlns="http://www.w3.org/2000/svg">
    <path fill="#e65013" d="M47 46L37 35 41 36 17 16 43 31 41 25 54 39 55 32 61 39 66 28 66 41 76 34 70 49 83 52 73 56 74 65 66 62 62 77 58 67 51 69 54 63 31 72 40 62 34 60 43 55 22 53 26 50 7 44 41 49 33 42Z M25 31h3v3h-3Z M41 22h2v2h-2Z M29 59h4v2h-4Z"/>
    <path fill="#ffb426" d="M52 51L41 39 47 42 32 27 55 44 56 37 62 45 67 38 66 49 73 51 66 58 67 65 60 61 56 67 53 60 40 65 48 57 27 51 46 53 43 49Z"/>
    <path fill="#fffbd4" d="M47 43L59 50 58 45 64 51 68 52 65 60 59 62 57 58 49 60 52 56 40 54 54 54Z"/>
  </svg>`)));
async function hold(angle: number, sightX: number, sightY: number, flash = false, zoom = 1) {
  const a = angle * Math.PI / 180;
  const gun = await readPose(sharp(closed).resize(Math.round(137 * zoom)).rotate(angle, { background: '#00000000' }));
  const x = Math.round(sightX - zoom * (10 * Math.cos(a) + (angle > 0 ? 122 : -3) * Math.sin(a)));
  const y = Math.round(sightY - zoom * (3 * Math.cos(a) + (angle > 0 ? 10 : -127) * Math.sin(a)));
  if (!flash) return poses.push({ image: gun, x, y }) - 1;

  const image = createImage(gun.width + 60, gun.height + 48);
  blit(image, burst, 31, 6);
  blit(image, gun, 60, 48);
  return poses.push({ image, x: x - 60, y: y - 48 }) - 1;
}
const idle = await hold(10, 276, 156);
const fire = [await hold(14, 284, 150, true), await hold(22, 298, 142),
  await hold(18, 291, 146), await hold(12, 280, 153), idle];
// Roll the closed cylinder into view, pause, then return to the idle grip.
const turn = [idle];
for (const amount of [0.15, 0.4, 0.7, 0.9, 1]) {
  turn.push(await hold(10 - 20 * amount, 276 - 7 * amount, 156 + 7 * amount, false, 1 + 0.45 * amount));
}
const inspect = [...turn, turn[5], turn[5], turn[5], ...turn.slice().reverse()];
const tilt = await hold(4, 265, 157);
const open = [];
for (let i = 0; i < 4; i++) {
  const image = await readPose(sharp('assets/sheets/revolver-reload.png')
    .extract({ left: (i % 2) * 887, top: i < 2 ? 7 : 452, width: 887, height: 422 })
    .resize(264));
  open.push(poses.push({ image, x: 157, y: 151 }) - 1);
}
const [empty, approach, seat, full] = open;
// Animate the brass over the empty cylinder. Each case starts at a chamber
// and fans out with a slightly different spin as it falls past the glove.
async function eject(step: number) {
  const image = createImage(264, 126);
  blit(image, poses[empty].image, 0, 0);
  const brass = [];
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    const x = 121 + (10 + 4 * step) * Math.sin(a) - 12 * step;
    const y = 66 - (12 + 3 * step) * Math.cos(a) + 6 * step * step;
    brass.push(`<g transform="translate(${x} ${y}) rotate(${-20 + (i - 3) * step * 14})">
      <path fill="#a56527" stroke="#27180f" d="M0 -3h12v6H0z"/>
      <path fill="#ffe298" d="M0 -2h12v1H0z"/>
      <ellipse rx="2.5" ry="3.5" fill="#e3a657" stroke="#4d301b"/>
      <circle r="1" fill="#523622"/></g>`);
  }
  const cases = await readPose(sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="264" height="126">${brass.join('')}</svg>`)));
  blit(image, cases, 0, 0);
  return poses.push({ image, x: 157, y: 151 }) - 1;
}

// The loader hand is isolated on the approach sheet. Follow its curved
// black rim on withdrawal so the brass stays in the cylinder.
function loaderHand(dx: number, dy: number, loaded: boolean) {
  const image = createImage(264, 126);
  blit(image, poses[loaded ? empty : full].image, 0, 0);
  const hand = poses[approach].image;
  for (let y = 63; y + dy < image.height; y++) {
    const rim = 67 + Math.sqrt(Math.max(0, 17 ** 2 - (y - 91) ** 2));
    const edge = loaded ? (y < 69 ? 83 : 98) : rim;
    for (let x = Math.max(0, -dx); x < edge; x++) {
      const src = (y * hand.width + x) * 4;
      if (!hand.data[src + 3]) continue;
      const dst = ((y + dy) * image.width + x + dx) * 4;
      image.data.set(hand.data.subarray(src, src + 4), dst);
    }
  }
  return poses.push({ image, x: 157, y: 151 }) - 1;
}
const reload = [
  tilt, full, full, await eject(1), await eject(2), await eject(3), empty,
  loaderHand(-24, 27, true), approach, loaderHand(13, 0, true), seat, seat,
  loaderHand(23, 0, false), loaderHand(1, 15, false), loaderHand(-20, 42, false), full, tilt, idle,
];
const lower = [idle, ...[20, 64, 126].map(drop =>
  poses.push({ ...poses[idle], y: poses[idle].y + drop }) - 1)];
// Looking along the barrel, the front post is level with the rear notch.
// Only the frame below the top strap is visible from this height.
const receiver = await readPose(sharp('assets/sheets/revolver-ads.png')
  .extract({ left: 377, top: 340, width: 500, height: 800 }).resize(90));
const sight = await readPose(sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="34" height="12">
  <path fill="#100f12" d="M1 0h11v6h10V0h11l1 9-4 3H4L0 9z"/>
  <path fill="#403d40" d="M2 1h9v6h12V1h9v6l-4 3H6L2 7z"/>
  <path fill="#998f82" d="M2 1h9v1H2zM23 1h9v1h-9zM5 9h24v1H5z"/>
  <path fill="#18171b" d="M14 0h6v7h-6z"/>
  <path fill="#f43c21" d="M15 0h4v5h-4z"/>
  <path fill="#ffad6f" d="M15 0h4v1h-4z"/>
</svg>`)));
const rear = createImage(90, 152);
blit(rear, receiver, 0, 8);
blit(rear, sight, 28, 0);
const ads = poses.push({ image: rear, x: 411, y: 292 }) - 1;
const lit = createImage(116, 212);
blit(lit, burst, 0, 0);
blit(lit, rear, 13, 60);
const adsFire = poses.push({ image: lit, x: 398, y: 232 }) - 1;

const pack = shelfPack(poses.map(p => ({ w: p.image.width, h: p.image.height })), 2);
const sheet = createImage(pack.width, pack.height);
const atlas: SpriteAtlas = {
  name: 'revolver', image: 'revolver.png', directions: 1, refHeight: 125,
  frames: poses.map(({ image, x, y }, i) => {
    const pos = pack.positions[i];
    blit(sheet, image, pos.x, pos.y);
    return { ...pos, w: image.width, h: image.height, ax: 456 - x, ay: 292 - y };
  }),
  anims: {
    idle: { frames: [[idle]], fps: 1, loop: true },
    fire: { frames: [fire], fps: 15, loop: false },
    inspect: { frames: [inspect], fps: 13, loop: false },
    reload: { frames: [reload], fps: 12, loop: false },
    ads: { frames: [[ads]], fps: 1, loop: true },
    ads_fire: { frames: [[adsFire]], fps: 15, loop: false },
    switch_out: { frames: [lower], fps: 20, loop: false },
    switch_in: { frames: [lower.slice().reverse()], fps: 16, loop: false },
  },
};
await sharp(sheet.data, { raw: raw(sheet.width, sheet.height) }).png().toFile('public/sprites/revolver.png');
writeFileSync('public/sprites/revolver.json', JSON.stringify(atlas, null, 2) + '\n');

const { view } = renderShot(shots[2]);
const alley = view.buf.slice();
const loaded = { ...atlas, pixels: new Uint32Array(sheet.data.buffer), pw: sheet.width, ph: sheet.height };
const frames: Buffer[] = [];
const delay: number[] = [];
const layout = WEAPON_DEFS.find(d => d.atlas === atlas.name)!.view;
function show(index: number, ms: number, lift = 0) {
  view.buf.set(alley);
  const x = Math.round(view.W * layout.x - view.H * lift * (layout.reloadShift ?? 0));
  const y = Math.round(view.H * (layout.y - lift * (layout.reloadLift ?? 0)));
  const scale = view.H * layout.scale * (1 + lift * (layout.reloadZoom ?? 0));
  drawScreenFrame(view, loaded, index, x, y, scale, [1, 1, 1], true);
  frames.push(Buffer.from(new Uint8Array(view.buf.buffer)));
  delay.push(ms);
}
show(idle, 650);
for (const i of fire) show(i, i === idle ? 480 : 67);
for (let i = 0; i < reload.length; i++) {
  const rise = Math.min(1, (i + 1) / 3, (reload.length - i) / 4);
  show(reload[i], 83, rise * rise * (3 - 2 * rise));
}
await sharp(Buffer.concat(frames), {
  raw: { ...raw(view.W, view.H * frames.length), pageHeight: view.H },
}).gif({ delay, loop: 0, dither: 0 }).toFile('assets/concept/revolver-action.gif');
