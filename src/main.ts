import './style.css';
import { applyTextureOverrides } from './assets/overrides';
import { Sfx } from './audio/sfx';
import { startLoop } from './core/loop';
import { Game, type Assets } from './game/game';
import { loadSettings } from './game/settings';
import { Input } from './input/input';
import { PROCEDURAL_TEXTURE_NAMES, registerProceduralTextures } from './render/procedural';
import { createPropAtlas } from './render/props';
import { loadAtlas, type LoadedAtlas } from './render/sprites';
import { TextureBank } from './render/texture';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { toV2, validateLevel, type LevelData } from './world/levelFormat';
// All levels in src/world/levels; pick one with ?level=<name> (default: alley).
const LEVELS = import.meta.glob<LevelData>('./world/levels/*.json', { eager: true, import: 'default' });
const levelName = new URLSearchParams(location.search).get('level') ?? 'alley';
const level = LEVELS[`./world/levels/${levelName}.json`] ?? LEVELS['./world/levels/alley.json'];

const BASE = import.meta.env.BASE_URL;

async function loadAssets(): Promise<Assets> {
  const bank = new TextureBank();
  registerProceduralTextures(bank);
  await applyTextureOverrides(bank, BASE, [...PROCEDURAL_TEXTURE_NAMES]);
  const atlases = new Map<string, LoadedAtlas>();
  // Optional sheets: pistol/smg fall back to procedural placeholders when absent.
  for (const name of ['zombie', 'shotgun', 'pistol', 'smg']) {
    try {
      atlases.set(name, await loadAtlas(BASE, name));
    } catch {
      if (name === 'zombie' || name === 'shotgun') console.warn(`Sprite atlas "${name}" missing — run npm run sprites`);
    }
  }
  atlases.set('props', createPropAtlas());
  return { bank, atlases };
}

async function boot() {
  const app = document.getElementById('app')!;
  const problems = validateLevel(toV2(level));
  if (problems.length) {
    app.textContent = [level.name, ...problems].join(' - ');
    return;
  }
  app.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.id = 'screen';
  app.appendChild(canvas);

  const input = new Input(canvas);
  const settings = loadSettings();
  const sfx = new Sfx();
  sfx.setVolume(settings.volume);
  // No sound from a background tab.
  sfx.setHidden(document.hidden);
  document.addEventListener('visibilitychange', () => sfx.setHidden(document.hidden));
  const hud = new Hud(app);
  hud.setVisible(false);
  const assets = await loadAssets();

  let game: Game;
  const menus = new Menus(app, settings, {
    onStart: () => {
      sfx.unlock();
      game.start();
      game.state = 'paused';
      input.requestLock();
    },
    onResume: () => input.requestLock(),
    onRestart: () => {
      game.start();
      game.state = 'paused';
      input.requestLock();
    },
    onSettingsChanged: (s) => {
      Object.assign(settings, s);
      sfx.setVolume(settings.volume);
      game.resize();
    },
  });

  game = new Game(canvas, input, assets, level, settings, sfx, hud, {
    onDeath: (stats) => {
      input.exitLock();
      hud.setVisible(false);
      menus.show('gameover', stats);
    },
    onVictory: (stats) => {
      input.exitLock();
      hud.setVisible(false);
      menus.show('victory', stats);
    },
  });

  input.onLockChange = (locked) => {
    if (locked) {
      if (game.state === 'paused' || game.state === 'title') game.state = 'playing';
      menus.show(null);
      hud.setVisible(true);
    } else if (game.state === 'playing') {
      game.state = 'paused';
      menus.show('pause');
    }
  };
  // Clicking the canvas while paused (menu hidden) re-locks.
  canvas.addEventListener('click', () => {
    if (!input.locked && game.state === 'paused' && !menus.visible) input.requestLock();
  });

  menus.show('title');

  // FPS readout (dev aid)
  const fps = document.createElement('div');
  fps.id = 'fps';
  app.appendChild(fps);
  let frames = 0;
  let acc = 0;
  startLoop(
    (dt) => game.update(dt),
    (alpha, frameDt) => {
      game.render(alpha, frameDt);
      frames++;
      acc += frameDt;
      if (acc >= 0.5) {
        fps.textContent = `${Math.round(frames / acc)} fps · ${game.view.W}×${game.view.H}`;
        frames = 0;
        acc = 0;
      }
    },
  );
  (window as unknown as { game: Game }).game = game;
}

boot();
