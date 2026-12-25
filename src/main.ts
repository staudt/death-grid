import './style.css';
import { loadEnemies, pack, selectLevel } from './content';
import { loadAssets } from './content/catalog';
import { Sfx } from './audio/sfx';
import { startLoop } from './core/loop';
import { campaignStep, clearCarry, readCarry, saveCarry } from './game/campaign';
import { Game } from './game/game';
import { loadSettings } from './game/settings';
import { Input } from './input/input';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { toV2 } from './world/levelFormat';

const params = new URLSearchParams(location.search);
const playtest = import.meta.env.DEV && params.has('playtest') ? sessionStorage.getItem('editor-playtest') : null;
const level = playtest ? JSON.parse(playtest) as ReturnType<typeof selectLevel> : selectLevel(params.get('level'));
const levelName = playtest ? null : pack.levels.has(params.get('level') ?? '') ? params.get('level') : pack.defaultLevel;
const step = campaignStep(pack.episodes, levelName);

async function boot() {
  const app = document.getElementById('app')!;
  const data = toV2(level);
  const problems = pack.validateLevel(data);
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
  const sfx = new Sfx(pack.sounds);
  sfx.setVolume(settings.volume);
  // No sound from a background tab.
  sfx.setHidden(document.hidden);
  document.addEventListener('visibilitychange', () => sfx.setHidden(document.hidden));
  const hud = new Hud(app);
  hud.setVisible(false);
  const base = import.meta.env.BASE_URL;
  const [common, enemies] = await Promise.all([
    loadAssets(pack, base), loadEnemies(data, params.get('enemy'), base),
  ]);
  const assets = { ...common, ...enemies };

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
    onNext: () => {
      if (!step?.next) return;
      saveCarry(sessionStorage, step.next, game.carry());
      const url = new URL(location.href);
      url.searchParams.set('level', step.next);
      location.assign(url);
    },
    onPickLevel: (id) => {
      clearCarry(sessionStorage);
      const url = new URL(location.href);
      url.searchParams.set('level', id);
      url.searchParams.delete('playtest');
      location.assign(url);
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
  }, step ? readCarry(sessionStorage, levelName) : undefined);
  const nextLevel = step?.next ? pack.levels.get(step.next) : undefined;
  menus.setLevel({
    episode: step ? `${step.episode.name} · Map ${step.index + 1} of ${step.count}` : undefined,
    name: level.name,
    objective: level.objective,
    next: nextLevel?.name,
    last: !!step && !step.next,
  });
  menus.setEpisodes(pack.episodes.map(ep => ({
    name: ep.name,
    maps: ep.levels.filter(id => pack.levels.has(id)).map(id => ({ id, name: pack.levels.get(id)!.name })),
  })), levelName);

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

  // Repeatable, nonlethal hits for reviewing the front-view studies at game scale.
  if (assets.enemyPreview) {
    window.addEventListener('keydown', (event) => {
      if (game.state !== 'playing' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code !== 'KeyJ' && event.code !== 'KeyK') return;
      const force = event.code === 'KeyK' ? 4 : 1;
      for (const enemy of game.zombies.zombies) {
        if (!enemy.alive || enemy.state === 'spawning') continue;
        const dx = enemy.x - game.player.x;
        const dy = enemy.y - game.player.y;
        const d = Math.hypot(dx, dy) || 1;
        enemy.hurt(0, { z: 0.5, force, dirX: dx / d, dirY: dy / d });
      }
    });
  }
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
