import './ui.css';
import { saveSettings, type Settings } from '../game/settings';

export type MenuScreen = 'title' | 'pause' | 'settings' | 'gameover' | 'victory';

export interface MenuStats {
  kills: number;
  score: number;
  time: number;
  /** Placed enemies, shown as kills out of this when set. */
  enemies?: number;
  secrets?: number;
  secretTotal?: number;
}

/** An episode as the title screen lists it. */
export interface MenuEpisode {
  name: string;
  maps: { id: string; name: string }[];
}

/** Where the loaded level sits in a campaign. */
export interface MenuLevelInfo {
  /** Shown above the level name, e.g. "Episode 1: Blackout · Map 2 of 5". */
  episode?: string;
  name: string;
  objective?: string;
  /** Name of the next campaign level. Victory offers to continue when set. */
  next?: string;
  /** The final campaign level. Victory reports the episode as complete. */
  last?: boolean;
}

export interface MenuCallbacks {
  onStart(): void;
  onResume(): void;
  onRestart(): void;
  /** Continue to the next campaign level. */
  onNext?(): void;
  /** Start a level picked on the title screen, with a fresh loadout. */
  onPickLevel?(id: string): void;
  onSettingsChanged(s: Settings): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

const CONTROLS: [string[], string][] = [
  [['W', 'A', 'S', 'D'], 'Move'],
  [['Mouse'], 'Look'],
  [['LMB'], 'Fire / Machete (hold to charge)'],
  [['RMB'], 'Aim / Block melee (hold with machete)'],
  [['R'], 'Reload'],
  [['I'], 'Inspect firearm'],
  [['Shift'], 'Sprint'],
  [['Ctrl', 'C'], 'Crouch'],
  [['Space'], 'Jump'],
  [['E'], 'Kick (hold to charge)'],
  [['F'], 'Use'],
  [['1'], 'Draw machete'],
  [['2–4', 'Wheel'], 'Switch collected weapons'],
  [['Esc'], 'Pause'],
];

export function formatTime(secs: number): string {
  const t = Math.max(0, Math.floor(secs));
  const m = Math.floor(t / 60);
  const s = t % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class Menus {
  private readonly layer: HTMLElement;
  private readonly screens = new Map<MenuScreen, HTMLElement>();
  private current: MenuScreen | null = null;
  private settingsReturn: MenuScreen = 'pause';
  private readonly statEls = new Map<MenuScreen, Record<string, HTMLElement>>();
  private levelEls?: { episode: HTMLElement; name: HTMLElement; objective: HTMLElement };
  private episodeCard?: HTMLElement;
  private victoryEls?: { title: HTMLElement; tagline: HTMLElement; next: HTMLButtonElement; restart: HTMLButtonElement };

  constructor(
    root: HTMLElement,
    private settings: Settings,
    private readonly cb: MenuCallbacks,
  ) {
    this.settings = { ...settings };
    this.layer = el('div', 'dg-menu', root);
    this.layer.style.display = 'none';
    // Don't let menu clicks fall through to the game canvas.
    for (const ev of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu'] as const) {
      this.layer.addEventListener(ev, (e) => {
        if (ev === 'contextmenu') e.preventDefault();
        e.stopPropagation();
      });
    }
    this.buildTitle();
    this.buildPause();
    this.buildSettings();
    this.buildEnd('gameover');
    this.buildEnd('victory');
  }

  get visible(): boolean {
    return this.current !== null;
  }

  show(screen: MenuScreen | null, stats?: MenuStats) {
    if (screen === 'settings' && this.current && this.current !== 'settings') this.settingsReturn = this.current;
    this.current = screen;
    for (const [name, node] of this.screens) node.classList.toggle('active', name === screen);
    this.layer.style.display = screen ? 'flex' : 'none';
    this.layer.dataset.screen = screen ?? '';
    if (screen === 'gameover' || screen === 'victory') this.fillStats(screen, stats);
    if (screen === 'settings') this.syncSettingsUI();
    if (screen) {
      const first = this.screens.get(screen)?.querySelector<HTMLElement>('.dg-btn.primary:not([hidden])');
      first?.focus({ preventScroll: true });
    } else if (document.activeElement instanceof HTMLElement && this.layer.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }

  /** Show the level and campaign position on the title screen and set up the victory actions. */
  setLevel(info: MenuLevelInfo) {
    if (this.levelEls) {
      this.levelEls.episode.textContent = info.episode ?? '';
      this.levelEls.name.textContent = info.name;
      this.levelEls.objective.textContent = info.objective ?? '';
    }
    const v = this.victoryEls;
    if (!v) return;
    v.next.hidden = !info.next;
    if (info.next) v.next.textContent = 'Next: ' + info.next;
    v.restart.className = 'dg-btn ' + (info.next ? 'small' : 'primary big');
    v.title.textContent = info.last ? 'EPISODE COMPLETE' : info.next ? 'LEVEL CLEAR' : 'VICTORY';
    v.tagline.textContent = info.last ? 'The grid is back online. For now.' : info.next ? info.name + ' is behind you.' : 'You made it out alive.';
  }

  /** List the episodes on the title screen. Selecting a tab shows its maps; picking a map loads it. */
  setEpisodes(episodes: MenuEpisode[], current: string | null) {
    const card = this.episodeCard;
    if (!card) return;
    card.replaceChildren();
    card.hidden = !episodes.length;
    el('div', 'dg-card-title', card, 'EPISODES');
    const tabs = el('div', 'dg-episode-tabs', card);
    const list = el('div', 'dg-episode-maps', card);
    const show = (index: number) => {
      tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', i === index));
      list.replaceChildren();
      episodes[index].maps.forEach((map, i) => {
        const b = this.button(list, `${i + 1}. ${map.name}`, () => this.cb.onPickLevel?.(map.id), 'small dg-map');
        b.classList.toggle('current', map.id === current);
        b.dataset.level = map.id;
      });
    };
    episodes.forEach((ep, i) => this.button(tabs, ep.name, () => show(i), 'small dg-episode'));
    show(Math.max(0, episodes.findIndex(ep => ep.maps.some(m => m.id === current))));
  }

  /* ------------------------------ builders ------------------------------ */

  private screen(name: MenuScreen, cls = '') {
    const s = el('div', `dg-screen ${cls}`, this.layer);
    this.screens.set(name, s);
    return s;
  }

  private button(parent: HTMLElement, label: string, onClick: () => void, cls = '') {
    const b = el('button', `dg-btn ${cls}`, parent, label);
    b.type = 'button';
    b.addEventListener('click', () => {
      b.blur(); // keep Space/Enter from re-triggering it in-game
      onClick();
    });
    return b;
  }

  private logo(parent: HTMLElement, small = false) {
    const h = el('h1', `dg-logo${small ? ' small' : ''}`, parent);
    el('span', 'dead', h, 'DEAD');
    h.appendChild(document.createTextNode(' '));
    el('span', 'grid', h, 'GRID');
    return h;
  }

  private buildTitle() {
    const s = this.screen('title');
    this.logo(s);
    el('div', 'dg-tagline', s, 'Hold the line. Survive the grid.');
    const level = el('div', 'dg-level', s);
    this.levelEls = {
      episode: el('div', 'dg-level-episode', level),
      name: el('div', 'dg-level-name', level),
      objective: el('div', 'dg-level-objective', level),
    };
    const actions = el('div', 'dg-actions', s);
    this.button(actions, 'Click to start', () => this.cb.onStart(), 'primary big');
    this.button(actions, 'Settings', () => this.show('settings'), 'small');

    const row = el('div', 'dg-title-row', s);
    this.episodeCard = el('div', 'dg-card dg-episodes', row);
    this.episodeCard.hidden = true;
    const card = el('div', 'dg-card dg-controls', row);
    el('div', 'dg-card-title', card, 'CONTROLS');
    const grid = el('div', 'dg-controls-grid', card);
    for (const [keys, action] of CONTROLS) {
      const row = el('div', 'dg-ctl', grid);
      const k = el('span', 'dg-ctl-keys', row);
      keys.forEach((key, i) => {
        if (i > 0 && keys[0] !== 'W') el('span', 'dg-ctl-or', k, '/');
        el('kbd', 'dg-kbd', k, key);
      });
      el('span', 'dg-ctl-act', row, action);
    }
  }

  private buildPause() {
    const s = this.screen('pause');
    this.logo(s, true);
    el('div', 'dg-heading', s, 'PAUSED');
    const actions = el('div', 'dg-actions col', s);
    this.button(actions, 'Resume', () => this.cb.onResume(), 'primary');
    this.button(actions, 'Settings', () => this.show('settings'));
    this.button(actions, 'Restart', () => this.cb.onRestart(), 'danger');
  }

  private buildSettings() {
    const s = this.screen('settings');
    el('div', 'dg-heading', s, 'SETTINGS');
    const card = el('div', 'dg-card dg-settings', s);

    const slider = (label: string, key: 'sensitivity' | 'fov' | 'volume', min: number, max: number, step: number, fmt: (v: number) => string) => {
      const row = el('label', 'dg-row', card);
      el('span', 'dg-row-label', row, label);
      const input = el('input', 'dg-range', row);
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      const val = el('span', 'dg-row-val', row);
      const paint = () => {
        const v = Number(input.value);
        val.textContent = fmt(v);
        input.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
      };
      input.addEventListener('input', () => {
        this.settings[key] = Number(input.value);
        paint();
        this.commit();
      });
      this.syncers.push(() => {
        input.value = String(this.settings[key]);
        paint();
      });
    };
    slider('Mouse sensitivity', 'sensitivity', 0.2, 3, 0.05, (v) => v.toFixed(2));
    slider('Field of view', 'fov', 70, 110, 1, (v) => `${Math.round(v)}°`);
    slider('Volume', 'volume', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`);

    const resRow = el('label', 'dg-row', card);
    el('span', 'dg-row-label', resRow, 'Render resolution');
    const sel = el('select', 'dg-select', resRow);
    for (const h of [240, 300, 360, 480, 540]) {
      const o = el('option', '', sel, `${h}p`);
      o.value = String(h);
    }
    sel.addEventListener('change', () => {
      this.settings.renderHeight = Number(sel.value);
      this.commit();
    });
    el('span', 'dg-row-val', resRow);
    this.syncers.push(() => {
      // keep non-standard stored values selectable
      if (![...sel.options].some((o) => o.value === String(this.settings.renderHeight))) {
        const o = el('option', '', sel, `${this.settings.renderHeight}p`);
        o.value = String(this.settings.renderHeight);
      }
      sel.value = String(this.settings.renderHeight);
    });

    const check = (label: string, key: 'bloom' | 'scanlines') => {
      const row = el('label', 'dg-row dg-check', card);
      el('span', 'dg-row-label', row, label);
      const input = el('input', '', row);
      input.type = 'checkbox';
      el('span', 'dg-box', row);
      input.addEventListener('change', () => {
        this.settings[key] = input.checked;
        this.commit();
      });
      this.syncers.push(() => {
        input.checked = this.settings[key];
      });
    };
    check('Bloom', 'bloom');
    check('CRT scanlines', 'scanlines');

    const actions = el('div', 'dg-actions', s);
    this.button(actions, 'Back', () => this.show(this.settingsReturn), 'primary');
  }

  private readonly syncers: (() => void)[] = [];

  private syncSettingsUI() {
    for (const f of this.syncers) f();
  }

  private commit() {
    saveSettings(this.settings);
    this.cb.onSettingsChanged({ ...this.settings });
  }

  private buildEnd(kind: 'gameover' | 'victory') {
    const s = this.screen(kind, kind);
    const title = el('div', 'dg-end-title', s, kind === 'gameover' ? 'YOU DIED' : 'VICTORY');
    const tagline = el('div', 'dg-tagline', s, kind === 'gameover' ? 'The grid claimed another one.' : 'You made it out alive.');
    const card = el('div', 'dg-card dg-stats', s);
    const els: Record<string, HTMLElement> = {};
    for (const [k, label] of [
      ['kills', 'Kills'],
      ['secrets', 'Secrets'],
      ['score', 'Score'],
      ['time', 'Time'],
    ] as const) {
      const row = el('div', 'dg-stat-row', card);
      el('span', 'dg-stat-label', row, label);
      els[k] = el('span', 'dg-stat-val', row, '0');
    }
    this.statEls.set(kind, els);
    const actions = el('div', 'dg-actions', s);
    if (kind === 'victory') {
      const next = this.button(actions, 'Next level', () => this.cb.onNext?.(), 'primary big');
      next.hidden = true;
      const restart = this.button(actions, 'Restart', () => this.cb.onRestart(), 'primary big');
      this.victoryEls = { title, tagline, next, restart };
    } else this.button(actions, 'Restart', () => this.cb.onRestart(), 'primary big');
  }

  private fillStats(kind: MenuScreen, stats?: MenuStats) {
    const e = this.statEls.get(kind);
    if (!e) return;
    const st = stats ?? { kills: 0, score: 0, time: 0 };
    e.kills.textContent = st.enemies ? `${st.kills} / ${st.enemies}` : String(st.kills);
    e.secrets.textContent = `${st.secrets ?? 0} / ${st.secretTotal ?? 0}`;
    e.secrets.parentElement!.hidden = !st.secretTotal;
    e.score.textContent = Math.floor(st.score).toLocaleString('en-US');
    e.time.textContent = formatTime(st.time);
  }
}
