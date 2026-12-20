import './ui.css';
import type { HudEvents } from '../game/types';
import type { GameMap } from '../world/map';
import { bitmapEl, hudIcon, ICON_KEY, PAL, weaponIconKey } from './pixel';
import { setDigits } from './digits';
import { damageState, drawPortrait, PORTRAIT_SIZE, type Expression } from './portrait';

export interface HudState {
  health: number;
  armor: number; // 0..100(+)
  ammoMag: number;
  ammoReserve: number; // -1 = infinite / not applicable
  ammoType: string; // e.g. "SHELLS", "9MM"
  weapons: { slot: number; name: string; owned: boolean; active: boolean; count?: number }[];
  objective?: { title: string; detail: string };
  keys: string[]; // 'red'|'blue'|'yellow'
  score: number;
  kills: number;
  reloading: boolean;
  lowAmmo: boolean;
  meleeCharge?: number;
  player: { x: number; y: number; angle: number };
  enemies: { x: number; y: number }[]; // for the minimap
  interactHint?: string; // e.g. "[F] Open door"
}

const MM_SIZE = 96; // minimap canvas pixels (scaled up crisply by CSS)
const MM_SCALE = 4; // canvas pixels per map cell
const KEY_COLORS: Record<string, [string, string]> = {
  red: ['#e0463c', '#7c1a1c'],
  blue: ['#4a86e8', '#1c3a7c'],
  yellow: ['#f0d23e', '#8a6e10'],
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string) {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

interface DamageArc {
  el: HTMLElement;
  angle: number;
  t: number;
}

export class Hud implements HudEvents {
  private readonly host: HTMLElement;
  private readonly reloadPrompt: HTMLElement;
  private readonly meleeMeter: HTMLElement;
  private readonly crosshair: HTMLElement;
  private readonly hitMark: HTMLElement;
  private readonly vignette: HTMLElement;
  private readonly arcLayer: HTMLElement;
  private readonly feedBox: HTMLElement;
  private readonly announceBox: HTMLElement;
  private readonly announceT: HTMLElement;
  private readonly announceS: HTMLElement;
  private readonly hintBox: HTMLElement;
  private readonly objBox: HTMLElement;
  private readonly objTitle: HTMLElement;
  private readonly objDetail: HTMLElement;
  private readonly scoreBox: HTMLElement;
  private readonly keysBox: HTMLElement;
  private readonly portraitPanel: HTMLElement;
  private readonly portraitCtx: CanvasRenderingContext2D;
  private readonly hpBox: HTMLElement;
  private readonly hpNum: HTMLElement;
  private readonly apBox: HTMLElement;
  private readonly apNum: HTMLElement;
  private readonly slotEls: { root: HTMLElement; icon: HTMLElement; cnt: HTMLElement; key: string }[] = [];
  private readonly ammoBox: HTMLElement;
  private readonly ammoIcon: HTMLElement;
  private readonly ammoMag: HTMLElement;
  private readonly ammoRes: HTMLElement;
  private readonly ammoType: HTMLElement;
  private readonly mmCanvas: HTMLCanvasElement;
  private readonly mmCtx: CanvasRenderingContext2D;

  private mapCanvas: HTMLCanvasElement | null = null;
  private arcs: DamageArc[] = [];
  private flash = 0;

  // portrait state
  private poseKey = '';
  private lastHealth = -1;
  private lastKills = -1;
  private killTimes: number[] = [];
  private clock = 0;
  private painT = 0;
  private grinT = 0;
  private lookDir = 0;
  private nextLook = 2;

  // text/dom caches to avoid redundant writes
  private cache: Record<string, string | number | boolean> = {};

  constructor(root: HTMLElement) {
    const host = (this.host = el('div', 'dg-hud'));
    root.appendChild(host);

    this.vignette = el('div', 'dg-vignette', host);
    this.arcLayer = el('div', 'dg-arcs', host);

    // crosshair
    this.crosshair = el('div', 'dg-ch', host);
    this.meleeMeter = el('div', 'dg-melee-meter', this.crosshair);
    this.reloadPrompt = el('div', 'dg-reload-prompt', this.crosshair, 'RELOAD');
    for (const d of ['t', 'b', 'l', 'r']) el('i', `dg-tick ${d}`, this.crosshair);
    el('i', 'dg-dot', this.crosshair);
    this.hitMark = el('div', 'dg-hm', this.crosshair);
    for (let i = 0; i < 4; i++) el('i', `dg-hmk k${i}`, this.hitMark);
    el('b', 'dg-hm-ring', this.hitMark);

    // objective (top-left)
    this.objBox = el('div', 'dg-panel dg-obj', host);
    el('div', 'dg-obj-icon', this.objBox);
    const ot = el('div', 'dg-obj-text', this.objBox);
    this.objTitle = el('div', 'dg-obj-title', ot);
    this.objDetail = el('div', 'dg-obj-detail', ot);
    this.objBox.style.display = 'none';

    // score (top-center)
    this.scoreBox = el('div', 'dg-score', host);

    // minimap (top-right)
    const mm = el('div', 'dg-panel dg-minimap', host);
    this.mmCanvas = el('canvas', 'dg-mm-canvas', mm);
    this.mmCanvas.width = MM_SIZE;
    this.mmCanvas.height = MM_SIZE;
    this.mmCtx = this.mmCanvas.getContext('2d')!;
    el('div', 'dg-mm-n', mm, 'N');

    // center messages
    this.announceBox = el('div', 'dg-announce', host);
    this.announceT = el('div', 'dg-announce-t', this.announceBox);
    this.announceS = el('div', 'dg-announce-s', this.announceBox);
    this.hintBox = el('div', 'dg-hint', host);

    // feed + keys (above the bar)
    this.feedBox = el('div', 'dg-feed', host);
    this.keysBox = el('div', 'dg-keys', host);

    /* ---------------- bottom bar ---------------- */
    const bar = el('div', 'dg-bar', host);

    this.portraitPanel = el('div', 'dg-panel dg-portrait', bar);
    const pc = el('canvas', 'dg-face', this.portraitPanel);
    pc.width = PORTRAIT_SIZE;
    pc.height = PORTRAIT_SIZE;
    this.portraitCtx = pc.getContext('2d')!;

    const vitals = el('div', 'dg-vitals', bar);
    this.hpBox = el('div', 'dg-stat dg-hp', vitals);
    this.hpBox.appendChild(hudIcon('cross', 'dg-stat-icon'));
    this.hpNum = el('span', 'dg-num', this.hpBox, '100');
    el('div', 'dg-vsep', vitals);
    this.apBox = el('div', 'dg-stat dg-ap', vitals);
    this.apBox.appendChild(hudIcon('shield', 'dg-stat-icon'));
    this.apNum = el('span', 'dg-num', this.apBox, '0');

    const weapons = el('div', 'dg-weapons', bar);
    for (let i = 1; i <= 6; i++) {
      const root = el('div', 'dg-slot', weapons);
      setDigits(el('span', 'dg-slot-n', root), String(i));
      const icon = el('div', 'dg-slot-icon', root);
      const cnt = el('span', 'dg-slot-cnt', root);
      this.slotEls.push({ root, icon, cnt, key: '' });
    }

    this.ammoBox = el('div', 'dg-ammo', bar);
    this.ammoIcon = el('div', 'dg-ammo-icon', this.ammoBox);
    const at = el('div', 'dg-ammo-text', this.ammoBox);
    const nums = el('div', 'dg-ammo-nums', at);
    this.ammoMag = el('span', 'dg-ammo-mag', nums, '0');
    this.ammoRes = el('span', 'dg-ammo-res', nums);
    this.ammoType = el('div', 'dg-ammo-type', at);

    this.drawPortraitNow(0, 0, 'neutral', false);
  }

  /* ------------------------------ public API ------------------------------ */

  setVisible(v: boolean) {
    this.host.style.display = v ? '' : 'none';
  }

  /** Crosshair spread in CSS px (distance of the ticks from center). */
  /** Fade the crosshair (e.g. hidden while aiming down sights). Hit markers stay visible. */
  setCrosshairOpacity(a: number) {
    for (const t of this.crosshair.querySelectorAll<HTMLElement>('.dg-tick, .dg-dot')) t.style.opacity = String(a);
  }

  setSpread(px: number) {
    this.crosshair.style.setProperty('--spread', `${Math.max(0, px).toFixed(1)}px`);
  }

  /** Pre-render walls/doors to an offscreen canvas (MM_SCALE px per cell). */
  setMap(map: GameMap) {
    const c = document.createElement('canvas');
    c.width = map.w * MM_SCALE;
    c.height = map.h * MM_SCALE;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0d1016';
    g.fillRect(0, 0, c.width, c.height);
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        const i = y * map.w + x;
        const px = x * MM_SCALE;
        const py = y * MM_SCALE;
        if (map.wall[i] !== 0) {
          g.fillStyle = '#5b6474';
          g.fillRect(px, py, MM_SCALE, MM_SCALE);
          g.fillStyle = '#8791a3';
          g.fillRect(px, py, MM_SCALE, 1);
        } else if (map.doorAt[i] >= 0) {
          const d = map.doors[map.doorAt[i]];
          g.fillStyle = d.key ? (KEY_COLORS[d.key]?.[0] ?? '#d9a13a') : '#d9a13a';
          if (d.planeY) g.fillRect(px, py + 1, MM_SCALE, 2);
          else g.fillRect(px + 1, py, 2, MM_SCALE);
        } else {
          g.fillStyle = '#1a1f29';
          g.fillRect(px, py, MM_SCALE, MM_SCALE);
        }
      }
    this.mapCanvas = c;
  }

  hitMarker(kill: boolean, headshot: boolean) {
    const h = this.hitMark;
    h.classList.remove('hit', 'kill', 'head');
    void h.offsetWidth;
    h.classList.add(kill ? 'kill' : 'hit');
    if (headshot) h.classList.add('head');
  }

  damageFrom(angle: number) {
    const a = el('div', 'dg-arc', this.arcLayer);
    this.arcs.push({ el: a, angle, t: 0 });
    if (this.arcs.length > 8) this.arcs.shift()!.el.remove();
    this.flash = 1;
    this.painT = 0.7;
    this.poseKey = '';
  }

  announce(text: string, sub = '', secs = 2.5) {
    const b = this.announceBox;
    this.announceT.textContent = text;
    this.announceS.textContent = sub;
    this.announceS.style.display = sub ? '' : 'none';
    b.style.animation = 'none';
    void b.offsetWidth;
    b.style.animation = `dg-announce ${Math.max(0.5, secs)}s ease-out forwards`;
  }

  feed(text: string) {
    const line = el('div', 'dg-feed-line', this.feedBox, text);
    line.addEventListener('animationend', () => line.remove());
    while (this.feedBox.childElementCount > 6) this.feedBox.firstElementChild!.remove();
  }

  update(s: HudState, dt: number) {
    this.clock += dt;

    const charge = s.meleeCharge ?? 0;
    this.toggle('charging', this.meleeMeter, 'show', charge > 0);
    this.toggle('charged', this.meleeMeter, 'full', charge >= 1);
    if (charge > 0) this.meleeMeter.style.setProperty('--charge', String(charge));
    this.updateVitals(s);
    this.updateWeapons(s);
    this.updateAmmo(s);
    this.updateMisc(s);
    this.updatePortrait(s, dt);
    this.updateArcs(s, dt);
    this.drawMinimap(s);
  }

  /* ------------------------------ internals ------------------------------ */

  private setText(key: string, node: HTMLElement, text: string) {
    if (this.cache[key] === text) return;
    this.cache[key] = text;
    if (key === 'hp' || key === 'ap' || key === 'ammoMag' || key === 'ammoRes') setDigits(node, text);
    else node.textContent = text;
  }

  private toggle(key: string, node: HTMLElement, cls: string, on: boolean) {
    if (this.cache[key] === on) return;
    this.cache[key] = on;
    node.classList.toggle(cls, on);
  }

  private updateVitals(s: HudState) {
    const hp = Math.max(0, Math.round(s.health));
    const ap = Math.max(0, Math.round(s.armor));
    this.setText('hp', this.hpNum, String(hp));
    this.setText('ap', this.apNum, String(ap));
    this.toggle('hpLow', this.hpBox, 'low', hp < 25);
    this.toggle('apLow', this.apBox, 'low', ap < 25 && ap > 0);
    this.toggle('apNone', this.apBox, 'none', ap === 0);
  }

  private updateWeapons(s: HudState) {
    for (let i = 0; i < 6; i++) {
      const slot = this.slotEls[i];
      const w = s.weapons.find((x) => x.slot === i + 1);
      const key = w ? `${weaponIconKey(w.name, w.slot)}|${w.owned ? 1 : 0}|${w.active ? 1 : 0}|${w.count ?? ''}` : 'none';
      if (slot.key === key) continue;
      slot.key = key;
      slot.root.classList.toggle('active', !!w?.active);
      slot.root.classList.toggle('owned', !!w?.owned);
      slot.root.classList.toggle('empty', !w);
      slot.icon.replaceChildren();
      if (w) {
        const icon = hudIcon(weaponIconKey(w.name, w.slot), 'dg-wicon');
        slot.icon.appendChild(icon);
        slot.root.title = w.name;
      }
      slot.cnt.textContent = w && w.count !== undefined && w.owned ? String(w.count) : '';
    }
  }

  private updateAmmo(s: HudState) {
    const shells = /shell|gauge|buck/i.test(s.ammoType);
    const melee = s.ammoType === '' ? s.weapons.find((weapon) => weapon.active)?.name : undefined;
    const iconKey = melee ? 'melee' : shells ? 'shell' : 'bullet';
    if (this.cache.ammoIcon !== iconKey) {
      this.cache.ammoIcon = iconKey;
      this.ammoIcon.replaceChildren(hudIcon(iconKey, 'dg-ammo-pix'));
    }
    this.toggle('ammoMelee', this.ammoBox, 'melee', !!melee);
    const na = s.ammoMag < 0 && s.ammoReserve < 0;
    this.toggle('ammoNA', this.ammoBox, 'na', na);
    this.toggle('ammoLow', this.ammoBox, 'low', s.lowAmmo && !na && !melee);
    const lastMag = s.ammoReserve === 0;
    const prompt = lastMag ? (s.ammoMag === 0 ? 'NO AMMO' : 'LOW AMMO') : 'RELOAD';
    this.setText('ammoPrompt', this.reloadPrompt, prompt);
    this.toggle('lastMag', this.reloadPrompt, 'low', lastMag);
    this.toggle('reloadPrompt', this.reloadPrompt, 'show', s.lowAmmo && !s.reloading && !melee && !na);
    this.toggle('ammoRel', this.ammoBox, 'reloading', s.reloading);
    let mag: string;
    let res: string;
    if (melee) {
      mag = melee;
      res = '';
    } else if (na) {
      mag = '--';
      res = '';
    } else if (s.ammoMag >= 0) {
      mag = String(Math.floor(s.ammoMag));
      res = s.ammoReserve >= 0 ? ` / ${Math.floor(s.ammoReserve)}` : ' / ∞';
    } else {
      mag = String(Math.floor(s.ammoReserve));
      res = '';
    }
    this.setText('ammoMag', this.ammoMag, s.reloading ? 'RELOADING' : mag);
    this.setText('ammoRes', this.ammoRes, s.reloading ? '' : res);
    this.setText('ammoType', this.ammoType, s.ammoType.toUpperCase());
  }

  private updateMisc(s: HudState) {
    // objective
    const o = s.objective;
    const ok = o ? `${o.title}|${o.detail}` : '';
    if (this.cache.obj !== ok) {
      this.cache.obj = ok;
      this.objBox.style.display = o ? '' : 'none';
      if (o) {
        this.objTitle.textContent = o.title;
        this.objDetail.textContent = o.detail;
      }
    }
    // score / kills
    this.setText('score', this.scoreBox, `SCORE ${String(Math.max(0, Math.floor(s.score))).padStart(6, '0')}   KILLS ${s.kills}`);
    // interact hint (with a keycap for "[F]")
    const hint = s.interactHint ?? '';
    if (this.cache.hint !== hint) {
      this.cache.hint = hint;
      this.hintBox.replaceChildren();
      this.hintBox.classList.toggle('show', !!hint);
      const m = /^\[(.+?)\]\s*(.*)$/.exec(hint);
      if (m) {
        el('kbd', 'dg-kbd', this.hintBox, m[1]);
        el('span', '', this.hintBox, m[2]);
      } else this.hintBox.textContent = hint;
    }
    // keys
    const kk = s.keys.join(',');
    if (this.cache.keys !== kk) {
      this.cache.keys = kk;
      this.keysBox.replaceChildren();
      for (const k of s.keys) {
        const c = KEY_COLORS[k] ?? KEY_COLORS.yellow;
        const chip = el('div', 'dg-key', this.keysBox);
        chip.appendChild(bitmapEl(ICON_KEY, 'dg-key-icon', { ...PAL, y: c[0], Y: c[1] }));
      }
    }
  }

  private drawPortraitNow(damage: number, look: number, expr: Expression, dead: boolean) {
    drawPortrait(this.portraitCtx, { damage, look, expr, dead });
  }

  private updatePortrait(s: HudState, dt: number) {
    const hp = s.health;
    if (this.lastHealth >= 0 && hp < this.lastHealth - 0.5) {
      this.painT = 0.6;
      this.flash = Math.max(this.flash, 0.6);
    }
    this.lastHealth = hp;

    // kill streak: 3+ kills inside 5 seconds -> grin
    if (this.lastKills >= 0 && s.kills > this.lastKills) {
      for (let i = this.lastKills; i < s.kills; i++) this.killTimes.push(this.clock);
      this.killTimes = this.killTimes.filter((t) => this.clock - t < 5);
      if (this.killTimes.length >= 3) this.grinT = 2.2;
    }
    this.lastKills = s.kills;

    this.painT = Math.max(0, this.painT - dt);
    this.grinT = Math.max(0, this.grinT - dt);

    // glance left/right now and then
    this.nextLook -= dt;
    if (this.nextLook <= 0) {
      if (this.lookDir === 0) {
        this.lookDir = Math.random() < 0.5 ? -1 : 1;
        this.nextLook = 0.5 + Math.random() * 0.7;
      } else {
        this.lookDir = 0;
        this.nextLook = 1.5 + Math.random() * 3;
      }
    }

    const dead = hp <= 0;
    const expr: Expression = dead ? 'neutral' : this.painT > 0 ? 'pain' : this.grinT > 0 ? 'grin' : 'neutral';
    const look = expr === 'neutral' && !dead ? this.lookDir : 0;
    const dmg = damageState(hp);
    const key = `${dmg}|${look}|${expr}|${dead ? 1 : 0}`;
    if (key !== this.poseKey) {
      this.poseKey = key;
      this.drawPortraitNow(dmg, look, expr, dead);
    }
    this.toggle('painPanel', this.portraitPanel, 'hurt', this.painT > 0);

    // red screen-edge flash (and a slow heartbeat when low)
    this.flash = Math.max(0, this.flash - dt * 1.6);
    const low = hp > 0 && hp < 25 ? 0.4 + 0.2 * Math.sin(this.clock * 6) : 0;
    this.vignette.style.opacity = String(Math.min(1, Math.max(this.flash * 0.9, low)).toFixed(3));
  }

  private updateArcs(s: HudState, dt: number) {
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.t += dt;
      if (a.t >= 1) {
        a.el.remove();
        this.arcs.splice(i, 1);
        continue;
      }
      // rel = 0 -> source straight ahead (top of the screen); positive = clockwise (to the right)
      const rel = a.angle - s.player.angle;
      a.el.style.transform = `rotate(${(rel * 180) / Math.PI}deg)`;
      const f = 1 - a.t;
      a.el.style.opacity = String((f * f).toFixed(3));
    }
  }

  private drawMinimap(s: HudState) {
    const g = this.mmCtx;
    const c = MM_SIZE / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#07090c';
    g.fillRect(0, 0, MM_SIZE, MM_SIZE);
    g.imageSmoothingEnabled = false;
    const { x, y, angle } = s.player;
    if (this.mapCanvas) {
      g.save();
      g.translate(c, c);
      g.rotate(-Math.PI / 2 - angle); // facing direction points up
      g.drawImage(this.mapCanvas, Math.round(-x * MM_SCALE), Math.round(-y * MM_SCALE));
      // enemies
      const lim = (MM_SIZE / 2 - 3) / MM_SCALE;
      g.fillStyle = '#ff3b30';
      for (const e of s.enemies) {
        const dx = e.x - x;
        const dy = e.y - y;
        if (dx * dx + dy * dy > lim * lim * 1.9) continue;
        const px = Math.round(dx * MM_SCALE);
        const py = Math.round(dy * MM_SCALE);
        g.fillStyle = '#ffd0c8';
        g.fillRect(px - 2, py - 2, 4, 4);
        g.fillStyle = '#ff2a22';
        g.fillRect(px - 1, py - 1, 2, 2);
      }
      g.restore();
    }
    // player arrow + view cone
    g.save();
    g.translate(c, c);
    g.fillStyle = 'rgba(255, 220, 120, 0.14)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-30, -44);
    g.lineTo(30, -44);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffe9a8';
    g.beginPath();
    g.moveTo(0, -5);
    g.lineTo(4, 4);
    g.lineTo(0, 2);
    g.lineTo(-4, 4);
    g.closePath();
    g.fill();
    g.restore();
  }
}

