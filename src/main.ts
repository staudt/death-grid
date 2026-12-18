import './style.css';
import { pack, selectLevel } from './content';
import { loadAssets } from './content/catalog';
import { Sfx } from './audio/sfx';
import { startLoop } from './core/loop';
import { Game } from './game/game';
import { loadSettings } from './game/settings';
import { Input } from './input/input';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { toV2 } from './world/levelFormat';

const params = new URLSearchParams(location.search);
const playtest = import.meta.env.DEV && params.has('playtest') ? sessionStorage.getItem('editor-playtest') : null;
const level = playtest ? JSON.parse(playtest) as ReturnType<typeof selectLevel> : selectLevel(params.get('level'));

async function boot() {
  const app = document.getElementById('app')!;
  const problems = pack.validateLevel(toV2(level));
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
  const assets = await loadAssets(pack, import.meta.env.BASE_URL);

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
