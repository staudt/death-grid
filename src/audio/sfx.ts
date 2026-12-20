import type { SfxApi, SfxName, SfxPlayOpts } from '../game/types';

/**
 * WebAudio sound effects.
 *
 * - Every SfxName is synthesized once (at unlock) into one or more AudioBuffers.
 * - Optional real files in `public/sfx/` replace the synthesized version (see sfx/README.md).
 * - Playback goes through a fixed pool of voice channels (gain -> panner -> lowpass -> master),
 *   so per-play work only allocates the AudioBufferSourceNode.
 */

const TAU = Math.PI * 2;

const MAX_VOICES = 32;
const MAX_PER_NAME: Partial<Record<SfxName, number>> = { zombie_groan: 4 };
const POS_FULL_DIST = 1.5;
const POS_ZERO_DIST = 20;
const FAR_LP_START = 6;
const MASTER_DEFAULT = 0.8;
const AMBIENCE_GAIN = 0.25;

// ---------------------------------------------------------------------------
// DSP helpers (offline synthesis only, not used during play)
// ---------------------------------------------------------------------------

/** Deterministic PRNG (mulberry32) so synthesized sounds are identical every load. */
class Rnd {
  private s: number;
  constructor(seed: number) {
    this.s = seed | 0;
  }
  /** [0, 1) */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    const a = this.s;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** [-1, 1) */
  sym(): number {
    return this.next() * 2 - 1;
  }
}

/** RBJ biquad. Coefficients can be changed per sample for sweeps. */
class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  set(kind: 'lp' | 'hp' | 'bp', sr: number, freq: number, q: number): this {
    const f = Math.min(Math.max(freq, 20), sr * 0.45);
    const w = (TAU * f) / sr;
    const cs = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    let b0: number;
    let b1: number;
    let b2: number;
    if (kind === 'lp') {
      b0 = (1 - cs) / 2;
      b1 = 1 - cs;
      b2 = b0;
    } else if (kind === 'hp') {
      b0 = (1 + cs) / 2;
      b1 = -(1 + cs);
      b2 = b0;
    } else {
      b0 = al;
      b1 = 0;
      b2 = -al;
    }
    const a0 = 1 + al;
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cs) / a0;
    this.a2 = (1 - al) / a0;
    return this;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

type Wave = 'sine' | 'saw' | 'square' | 'tri';

/** Phase-accumulating oscillator; call the returned function with the frequency per sample. */
function osc(sr: number, wave: Wave): (freq: number) => number {
  let ph = 0;
  return (freq) => {
    ph += freq / sr;
    ph -= Math.floor(ph);
    if (wave === 'sine') return Math.sin(TAU * ph);
    if (wave === 'saw') return 2 * ph - 1;
    if (wave === 'square') return ph < 0.5 ? 1 : -1;
    return 4 * Math.abs(ph - 0.5) - 1;
  };
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Smoothstep 0..1 (input clamped). */
function ss(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
}

function gen(sr: number, dur: number, fn: (t: number) => number): Float32Array {
  const n = Math.max(1, Math.round(sr * dur));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / sr);
  return out;
}

/**
 * Final conditioning for one-shots: 0.5 ms fade-in, 15 ms fade-out to exactly 0 (no clicks
 * even if a recipe's envelope has not fully decayed), and peak normalization to 0.9.
 */
function finish(d: Float32Array, sr: number): Float32Array {
  let peak = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
  }
  const g = peak > 0 ? 0.9 / peak : 1;
  const fadeIn = Math.max(1, Math.round(sr * 0.0005));
  const fadeOut = Math.min(d.length, Math.round(sr * 0.015));
  for (let i = 0; i < d.length; i++) {
    let s = d[i] * g;
    if (i < fadeIn) s *= i / fadeIn;
    const fromEnd = d.length - 1 - i;
    if (fromEnd < fadeOut) s *= fromEnd / fadeOut;
    d[i] = s;
  }
  return d;
}

// ---------------------------------------------------------------------------
// Synthesis recipes
// ---------------------------------------------------------------------------

type Recipe = (sr: number, r: Rnd, variant: number) => Float32Array;

interface Spec {
  variants: number;
  make: Recipe;
}

const SYNTH: Record<SfxName, Spec> = {
  shotgun_fire: {
    variants: 1,
    make: (sr, r) => {
      const boom = osc(sr, 'sine');
      const thump = osc(sr, 'sine');
      const crack = new Biquad();
      const tail = new Biquad();
      return gen(sr, 0.6, (t) => {
        const b = boom(40 + 110 * Math.exp(-t / 0.04)) * Math.exp(-t / 0.14);
        const th = thump(60) * Math.exp(-t / 0.09);
        // Noise burst through a lowpass sweeping from ~3.5k down to ~300 Hz.
        const c = crack.set('lp', sr, 300 + 3200 * Math.exp(-t / 0.1), 0.8).process(r.sym()) * Math.exp(-t / 0.07);
        const tl = tail.set('lp', sr, 200 + 900 * Math.exp(-t / 0.25), 0.5).process(r.sym()) * Math.exp(-t / 0.2) * 0.6;
        return Math.tanh((0.9 * b + 0.9 * th + 0.9 * c + tl) * 1.8);
      });
    },
  },

  shotgun_pump: {
    variants: 1,
    make: (sr, r) => {
      const bp1 = new Biquad();
      const bp2 = new Biquad();
      const tick = osc(sr, 'sine');
      return gen(sr, 0.22, (t) => {
        const c1 = bp1.set('bp', sr, 1900, 3).process(r.sym()) * Math.exp(-t / 0.008);
        const t2 = t - 0.08;
        const n2 = bp2.set('bp', sr, 1500, 3).process(r.sym());
        const c2 = t2 >= 0 ? n2 * Math.exp(-t2 / 0.008) * 0.9 : 0;
        const m = t2 >= 0 ? tick(2600) * Math.exp(-t2 / 0.004) * 0.2 : tick(2600) * Math.exp(-t / 0.004) * 0.15;
        return Math.tanh((c1 + c2 + m) * 2);
      });
    },
  },

  shell_insert: {
    variants: 1,
    make: (sr, r) => {
      const click = new Biquad();
      const metal = new Biquad();
      const ring = osc(sr, 'sine');
      const ring2 = osc(sr, 'sine');
      return gen(sr, 0.12, (t) => {
        const c = click.set('bp', sr, 3500, 4).process(r.sym()) * Math.exp(-t / 0.003) * 0.6;
        const t2 = t - 0.035;
        const tt = Math.max(0, t2);
        const env = t2 >= 0 ? Math.exp(-tt / 0.012) : 0;
        const m = metal.set('bp', sr, 5000, 6).process(r.sym()) * env * 0.3;
        const rg = ring(2800) * env * 0.4 + ring2(4100) * env * 0.2;
        return Math.tanh((c + m + rg) * 1.5);
      });
    },
  },

  pistol_fire: {
    variants: 3,
    make: (sr, r, variant) => {
      const body = osc(sr, 'sine');
      const crack = new Biquad().set('hp', sr, 1750 + variant * 170, 0.7);
      const blast = new Biquad();
      const slap = new Biquad().set('bp', sr, 820, 0.7);
      return gen(sr, 0.23, (t) => {
        const noise = r.sym();
        const snap = crack.process(noise) * Math.exp(-t / 0.004);
        const pressure = blast.set('lp', sr, 370 + 2400 * Math.exp(-t / 0.009), 0.8)
          .process(noise) * Math.exp(-t / 0.021);
        const punch = body(120 + 95 * Math.exp(-t / 0.016)) * Math.exp(-t / 0.022);
        const delay = Math.max(0, t - 0.039);
        const echo = slap.process(r.sym()) * ss(delay / 0.003) * Math.exp(-delay / 0.027);
        return Math.tanh(2.1 * snap + 1.4 * pressure + 0.74 * punch + 0.33 * echo);
      });
    },
  },

  revolver_open: {
    variants: 1,
    make: (sr, r) => {
      const latch = new Biquad().set('bp', sr, 2950, 1.5);
      const hinge = new Biquad().set('bp', sr, 1150, 2);
      return gen(sr, 0.13, (t) => {
        const noise = r.sym();
        const release = latch.process(noise) * Math.exp(-t / 0.004);
        const swing = Math.max(0, t - 0.031);
        const stop = Math.max(0, t - 0.054);
        const scrape = hinge.process(noise) * ss(swing / 0.005) * Math.exp(-swing / 0.012);
        const clink = Math.sin(TAU * 1490 * stop) * Math.exp(-stop / 0.013);
        return release + 0.8 * scrape + 0.56 * clink;
      });
    },
  },

  revolver_load: {
    variants: 1,
    make: (sr, r) => {
      const brass = new Biquad().set('bp', sr, 4100, 2.2);
      const lock = new Biquad().set('bp', sr, 2200, 1.5);
      const contacts = [0, 0.007, 0.013, 0.016, 0.025, 0.03];
      return gen(sr, 0.14, (t) => {
        const noise = r.sym();
        let rattle = 0;
        for (let i = 0; i < contacts.length; i++) {
          const dt = t - contacts[i];
          if (dt >= 0) {
            rattle += (0.25 + 0.17 * Math.sin(TAU * (3050 + i * 240) * dt)) * Math.exp(-dt / 0.006);
          }
        }
        const release = Math.max(0, t - 0.062);
        const click = lock.process(noise) * ss(release / 0.001) * Math.exp(-release / 0.006);
        return brass.process(noise) * rattle + 0.64 * click;
      });
    },
  },

  revolver_close: {
    variants: 1,
    make: (sr, r) => {
      const strike = new Biquad().set('bp', sr, 1950, 1.1);
      const latch = new Biquad().set('bp', sr, 3450, 2);
      return gen(sr, 0.1, (t) => {
        const noise = r.sym();
        const clack = strike.process(noise) * Math.exp(-t / 0.007);
        const frame = Math.sin(TAU * 560 * t) * Math.exp(-t / 0.011);
        const bounce = Math.max(0, t - 0.012);
        const lock = latch.process(noise) * ss(bounce / 0.001) * Math.exp(-bounce / 0.003);
        return clack + 0.48 * frame + 0.52 * lock;
      });
    },
  },

  minigun_spin: {
    variants: 1,
    make: (sr, r) => {
      const motor = osc(sr, 'saw');
      const whine = osc(sr, 'sine');
      const bearing = new Biquad();
      return gen(sr, 1, (t) => {
        const rpm = 1 - (1 - t) ** 2;
        const teeth = (0.5 + 0.5 * Math.cos(2 * Math.PI * (6 * t + 19 * t * t))) ** 4;
        const clatter = bearing.set('bp', sr, 1250 + 1500 * rpm, 1.3).process(r.sym());
        return ss(t * 30) * ss((1 - t) * 25) * (motor(52 + 140 * rpm) * 0.25 +
          whine(145 + 670 * rpm) * 0.19 + clatter * (0.2 + teeth * 1.4));
      });
    },
  },

  smg_fire: {
    variants: 1,
    make: (sr, r) => {
      const body = osc(sr, 'sine');
      const crack = new Biquad();
      const tail = new Biquad();
      return gen(sr, 0.16, (t) => {
        const c = crack.set('bp', sr, 2500, 1.2).process(r.sym()) * Math.exp(-t / 0.008) * 0.9;
        const b = body(120 + 180 * Math.exp(-t / 0.02)) * Math.exp(-t / 0.025) * 0.6;
        const tl = tail.set('lp', sr, 3000, 0.7).process(r.sym()) * Math.exp(-t / 0.035) * 0.3;
        return Math.tanh((c + b + tl) * 1.5);
      });
    },
  },

  dry_fire: {
    variants: 1,
    make: (sr, r) => {
      const hp = new Biquad();
      const tone = osc(sr, 'sine');
      return gen(sr, 0.05, (t) => {
        const c = hp.set('hp', sr, 3000, 0.7).process(r.sym()) * Math.exp(-t / 0.002) * 0.7;
        const k = tone(1200) * Math.exp(-t / 0.002) * 0.3;
        return c + k;
      });
    },
  },

  weapon_switch: {
    variants: 1,
    make: (sr, r) => {
      const ticks = [0, 0.07, 0.12, 0.2, 0.25];
      const tickFreq = [4000, 3300, 4600, 3800, 4200];
      const clank = osc(sr, 'sine');
      const rustle = new Biquad();
      const tickBp = new Biquad();
      return gen(sr, 0.35, (t) => {
        // Cloth rustle: lowpassed noise with a slow swell.
        const rs = rustle.set('lp', sr, 1200, 0.6).process(r.sym()) * Math.sin((Math.PI * Math.min(t, 0.3)) / 0.3) ** 2 * 0.3;
        // Metal ticks.
        let tk = 0;
        for (let k = 0; k < ticks.length; k++) {
          const tt = t - ticks[k];
          if (tt >= 0 && tt < 0.06) {
            const n = tickBp.set('bp', sr, tickFreq[k], 3).process(r.sym());
            tk += n * Math.exp(-tt / 0.008);
          }
        }
        const tt2 = t - 0.2;
        const cl = tt2 >= 0 ? clank(1700) * Math.exp(-tt2 / 0.03) * 0.25 : 0;
        return Math.tanh((rs + tk * 0.8 + cl) * 1.5);
      });
    },
  },

  zombie_groan: {
    variants: 3,
    make: (sr, r, v) => {
      const i = v % 3;
      const base = [72, 92, 110][i];
      const wob = [4.2, 6.0, 3.4][i];
      const fs = [0.9, 1.0, 1.12][i];
      const dur = 1.2;
      const s1 = osc(sr, 'saw');
      const s2 = osc(sr, 'saw');
      const f500 = new Biquad().set('bp', sr, 500 * fs, 4);
      const f1200 = new Biquad().set('bp', sr, 1200 * fs, 5);
      const f2600 = new Biquad().set('bp', sr, 2600 * fs, 6);
      const breathBp = new Biquad().set('bp', sr, 800, 1.5);
      return gen(sr, dur, (t) => {
        const lfo = Math.sin(TAU * wob * t);
        const f = base * (1 + 0.05 * lfo + 0.02 * Math.sin(TAU * 13 * t)) * (1 - (0.12 * t) / dur);
        const src = s1(f) + 0.5 * s2(f * 1.012);
        const form = f500.process(src) + 0.6 * f1200.process(src) + 0.25 * f2600.process(src);
        const breath = breathBp.process(r.sym()) * 0.15 * (0.5 + 0.5 * lfo);
        const env = ss(t / 0.25) * ss((dur - t) / 0.35);
        const am = 0.75 + 0.25 * Math.sin(TAU * 9 * t);
        return Math.tanh((form * 0.5 + breath) * 2) * env * am;
      });
    },
  },

  zombie_attack: {
    variants: 1,
    make: (sr, r) => {
      const s = osc(sr, 'saw');
      const fmt = new Biquad();
      const nb = new Biquad();
      return gen(sr, 0.5, (t) => {
        const f = 85 + 70 * Math.exp(-t / 0.12);
        const src = s(f) * (0.7 + 0.3 * Math.sin(TAU * 28 * t));
        const form = fmt.set('bp', sr, 700 + 300 * Math.exp(-t / 0.1), 3).process(src);
        const n = nb.set('bp', sr, 1400, 1.5).process(r.sym()) * 0.6;
        const env = Math.min(1, t / 0.005) * Math.exp(-t / 0.12);
        return Math.tanh((src * 0.6 + form * 0.8 + n) * 3.2) * env;
      });
    },
  },

  machete_swing: {
    variants: 3,
    make: (sr, r) => {
      const air = new Biquad();
      const edge = osc(sr, 'sine');
      return gen(sr, 0.22, (t) => {
        const u = t / 0.22;
        const rush = air.set('bp', sr, 300 + 2400 * (1 - u) ** 2, 0.9).process(r.sym());
        return (rush + edge(1650 - 1050 * u) * 0.045) * Math.sin(Math.PI * u) ** 2;
      });
    },
  },

  kick_swing: {
    variants: 1,
    make: (sr, r) => {
      const air = new Biquad();
      return gen(sr, 0.18, (t) => {
        const u = t / 0.18;
        return air.set('bp', sr, 800 - 600 * u, 0.8).process(r.sym()) * Math.sin(Math.PI * u);
      });
    },
  },

  electric_charge: {
    variants: 1,
    make: (sr, r) => {
      const buzz = osc(sr, 'saw');
      return gen(sr, 0.36, (t) => {
        const u = t / 0.36;
        const tone = buzz(95 + 360 * u * u);
        return (tone * 0.45 + r.sym() * 0.12) * ss(u * 4) * ss((1 - u) * 15);
      });
    },
  },

  electric_release: {
    variants: 1,
    make: (sr, r) => {
      const crack = new Biquad();
      const snap = osc(sr, 'sine');
      return gen(sr, 0.24, (t) => {
        const sweep = Math.exp(-t * 30);
        const noise = crack.set('bp', sr, 700 + 3800 * sweep, 1).process(r.sym());
        return Math.tanh(3 * noise + snap(75 + 830 * sweep)) * Math.exp(-t * 17);
      });
    },
  },

  electric_impact: {
    variants: 3,
    make: (sr, r) => {
      const snap = new Biquad();
      const thump = osc(sr, 'sine');
      return gen(sr, 0.3, (t) => {
        const fizz = snap.set('bp', sr, 1300 + 2700 * Math.exp(-t * 22), 1.4).process(r.sym());
        const arc = Math.exp(-t * 20) + 0.45 * Math.exp(-Math.abs(t - 0.065) * 125);
        return Math.tanh(fizz * arc * 5 + thump(62 + 180 * Math.exp(-t * 44)) * Math.exp(-t * 17));
      });
    },
  },

  zombie_hurt: {
    variants: 1,
    make: (sr, r) => {
      const s = osc(sr, 'saw');
      const f1 = new Biquad();
      const f2 = new Biquad();
      const breath = new Biquad();
      return gen(sr, 0.32, (t) => {
        const src = s(120 + 90 * Math.exp(-t / 0.06));
        const form = f1.set('bp', sr, 650, 4).process(src) + 0.6 * f2.set('bp', sr, 1100, 5).process(src);
        const br = breath.set('bp', sr, 900, 2).process(r.sym()) * 0.15 * Math.exp(-t / 0.1);
        const env = Math.min(1, t / 0.01) * Math.exp(-t / 0.1);
        return Math.tanh((form * 0.7 + br) * 1.8) * env;
      });
    },
  },

  zombie_death: {
    variants: 1,
    make: (sr, r) => {
      const s = osc(sr, 'saw');
      const lp = new Biquad();
      const bub = new Biquad();
      return gen(sr, 1.1, (t) => {
        const f = 40 + 120 * Math.exp(-t * 2.5);
        const gurgle = 0.5 + 0.5 * Math.sin(TAU * 11 * t + 0.5 * Math.sin(TAU * 3 * t));
        const voice = lp.set('lp', sr, 500 - 250 * Math.min(1, t), 1.5).process(s(f)) * gurgle;
        const bubbles = bub.set('bp', sr, 500, 2).process(r.sym()) * gurgle * gurgle * 0.5;
        const env = Math.min(1, t / 0.04) * Math.exp(-t / 0.35);
        return Math.tanh((voice * 1.2 + bubbles) * 1.5) * env;
      });
    },
  },

  player_hurt: {
    variants: 1,
    make: (sr, r) => {
      const thump = osc(sr, 'sine');
      const vox = osc(sr, 'saw');
      const f1 = new Biquad();
      const f2 = new Biquad();
      const nb = new Biquad();
      return gen(sr, 0.28, (t) => {
        const th = thump(95 + 135 * Math.exp(-t / 0.03)) * Math.exp(-t / 0.07) * 0.9;
        const src = vox(170 - 40 * Math.min(1, t / 0.1));
        const env = Math.min(1, t / 0.01) * Math.exp(-t / 0.09);
        const oof = (f1.set('bp', sr, 600, 4).process(src) + 0.7 * f2.set('bp', sr, 900, 3).process(src)) * env * 0.6;
        const n = nb.set('bp', sr, 400, 2).process(r.sym()) * Math.exp(-t / 0.05) * 0.2;
        return Math.tanh((th + oof + n) * 1.3);
      });
    },
  },

  player_death: {
    variants: 1,
    make: (sr, r) => {
      const dur = 2.8;
      const saw = osc(sr, 'saw');
      const sub = osc(sr, 'sine');
      const lp = new Biquad();
      const wind = new Biquad();
      return gen(sr, dur, (t) => {
        const detune = 1 + 0.01 * Math.sin(TAU * 0.3 * t);
        const body = saw(55 * detune) * 0.5 + sub(41.2) * 0.6 + sub(27.5) * 0.4;
        const drone = lp.set('lp', sr, 400 - (260 * t) / dur, 0.9).process(body);
        const w = wind.set('lp', sr, 300, 0.7).process(r.sym()) * 0.08;
        const env = ss(t / 0.25) * ss((dur - t) / 1.2);
        return Math.tanh((drone + w) * 1.2) * env;
      });
    },
  },

  pickup_health: {
    variants: 1,
    make: (sr) => {
      // Rising arpeggio C5 E5 G5 C6, each note a soft bell.
      const notes: [number, number][] = [
        [523.25, 0],
        [659.25, 0.055],
        [783.99, 0.11],
        [1046.5, 0.165],
      ];
      return gen(sr, 0.35, (t) => {
        let s = 0;
        for (const [f, start] of notes) {
          const tt = t - start;
          if (tt < 0) continue;
          const env = Math.min(1, tt / 0.004) * Math.exp(-tt / 0.09);
          s += (Math.sin(TAU * f * tt) + 0.3 * Math.sin(TAU * 2 * f * tt)) * env;
        }
        return Math.tanh(s * 0.5) * (1 - ss((t - 0.3) / 0.05));
      });
    },
  },

  pickup_ammo: {
    variants: 1,
    make: (sr, r) => {
      const hp = new Biquad();
      return gen(sr, 0.22, (t) => {
        const click = hp.set('hp', sr, 2500, 0.7).process(r.sym()) * Math.exp(-t / 0.004) * 0.6;
        const a = Math.sin(TAU * 1800 * t) * Math.exp(-t / 0.07) + 0.6 * Math.sin(TAU * 2730 * t) * Math.exp(-t / 0.05);
        const t2 = t - 0.04;
        const b = t2 >= 0 ? Math.sin(TAU * 2400 * t2) * Math.exp(-t2 / 0.06) * 0.5 : 0;
        return Math.tanh((click + a * 0.6 + b) * 1.4) * Math.exp(-t / 0.05);
      });
    },
  },

  pickup_armor: {
    variants: 1,
    make: (sr) => {
      // Shimmering chord with tremolo and a detuned double.
      const partials: [number, number][] = [
        [880, 1],
        [1108.7, 0.7],
        [1318.5, 0.6],
        [1760, 0.3],
      ];
      return gen(sr, 0.6, (t) => {
        const trem = 0.7 + 0.3 * Math.sin(TAU * 14 * t);
        let s = 0;
        for (const [f, a] of partials) {
          s += a * (Math.sin(TAU * f * t) + 0.6 * Math.sin(TAU * f * 1.005 * t));
        }
        const env = Math.min(1, t / 0.01) * Math.exp(-t / 0.35);
        return Math.tanh(s * 0.35 * trem) * env;
      });
    },
  },

  door_open: {
    variants: 1,
    make: (sr, r) => {
      const dur = 0.8;
      const rumble = new Biquad();
      const sub = osc(sr, 'sine');
      const creak = osc(sr, 'saw');
      const creakBp = new Biquad();
      return gen(sr, dur, (t) => {
        const p = t / dur;
        const rb = rumble.set('lp', sr, 120 + 300 * p, 0.8).process(r.sym());
        const ripple = 0.6 + 0.4 * Math.sin(TAU * 9 * t);
        const low = sub(48 - 10 * p) * 0.5;
        const cr = creakBp.set('bp', sr, 380, 6).process(creak(210 + 40 * Math.sin(TAU * 2.2 * t))) * 0.25;
        const env = Math.min(1, t / 0.15) * (1 - 0.6 * p ** 3) * ss((dur - t) / 0.12);
        return Math.tanh((rb * 1.4 * ripple + low + cr) * 1.3) * env;
      });
    },
  },

  footstep: {
    variants: 2,
    make: (sr, r, v) => {
      const i = v % 2;
      const dur = [0.14, 0.16][i];
      const f0 = [95, 115][i];
      const tone = osc(sr, 'sine');
      const wet = new Biquad();
      const heel = new Biquad();
      return gen(sr, dur, (t) => {
        const w = wet.set('lp', sr, 480, 0.7).process(r.sym()) * Math.exp(-t / 0.02) * 0.7;
        const body = tone(f0 * (0.6 + 0.4 * Math.exp(-t / 0.02))) * Math.exp(-t / 0.03) * 0.6;
        const h = heel.set('bp', sr, 1200, 2).process(r.sym()) * Math.exp(-t / 0.008) * 0.15;
        return Math.tanh((w + body + h) * 1.4) * Math.min(1, t / 0.002);
      });
    },
  },

  wave_start: {
    variants: 1,
    make: (sr) => {
      // Ominous low horn: detuned saws, slow swell, vibrato, lowpass opening up.
      const dur = 2.6;
      const h1 = osc(sr, 'saw');
      const h2 = osc(sr, 'saw');
      const h3 = osc(sr, 'saw');
      const sub = osc(sr, 'sine');
      const lp = new Biquad();
      return gen(sr, dur, (t) => {
        const vib = 1 + 0.01 * Math.sin(TAU * 5 * t);
        const src = h1(49 * vib) * 0.5 + h2(49.4 * vib) * 0.4 + h3(73.4 * vib) * 0.25;
        const filt = lp.set('lp', sr, 300 + 400 * Math.min(1, t / 1.5), 1).process(src);
        const s = filt * 0.8 + sub(24.5) * 0.6;
        const env = ss(t / 0.9) * ss((dur - t) / 0.6);
        return Math.tanh(s * 1.3) * env;
      });
    },
  },

  wave_clear: {
    variants: 1,
    make: (sr) => {
      // Rising resolved C major chord; each note enters slightly after the last and rings out.
      const notes: [number, number][] = [
        [261.63, 0],
        [329.63, 0.07],
        [392, 0.14],
        [523.25, 0.21],
        [659.25, 0.3],
      ];
      const dur = 1.6;
      return gen(sr, dur, (t) => {
        let s = 0;
        for (const [f, start] of notes) {
          const tt = t - start;
          if (tt < 0) continue;
          const env = Math.min(1, tt / 0.01) * Math.exp(-tt / 0.7);
          s += (Math.sin(TAU * f * tt) + 0.4 * Math.sin(TAU * 2 * f * tt) + 0.15 * Math.sin(TAU * 3 * f * tt)) * env;
        }
        return Math.tanh(s * 0.4) * (1 - ss((t - (dur - 0.3)) / 0.3));
      });
    },
  },

  impact_flesh: {
    variants: 1,
    make: (sr, r) => {
      const splat = new Biquad();
      const squelch = new Biquad();
      const thud = osc(sr, 'sine');
      return gen(sr, 0.25, (t) => {
        const s = splat.set('lp', sr, 900, 0.8).process(r.sym()) * Math.exp(-t / 0.03) * 0.8;
        const th = thud(60 + 140 * Math.exp(-t / 0.02)) * Math.exp(-t / 0.05) * 0.5;
        const sq = squelch.set('bp', sr, 350, 3).process(r.sym()) * Math.exp(-t / 0.09) * (0.5 + 0.5 * Math.sin(TAU * 40 * t)) * 0.5;
        return Math.tanh((s + th + sq) * 1.6);
      });
    },
  },

  impact_wall: {
    variants: 1,
    make: (sr, r) => {
      const hp = new Biquad();
      const bp = new Biquad();
      return gen(sr, 0.08, (t) => {
        const a = hp.set('hp', sr, 2000, 0.7).process(r.sym()) * Math.exp(-t / 0.008) * 0.7;
        const b = bp.set('bp', sr, 4500, 2).process(r.sym()) * Math.exp(-t / 0.015) * 0.4;
        return a + b;
      });
    },
  },

  glass_break: {
    variants: 2,
    make: (sr, r) => {
      const crash = new Biquad();
      const air = new Biquad();
      // Tinkles: short ringing partials started at random times as the shards land.
      const tink: { t: number; f: number; a: number }[] = [];
      for (let i = 0; i < 26; i++) tink.push({ t: 0.02 + r.next() ** 1.6 * 0.7, f: 2800 + r.next() * 4800, a: 0.08 + r.next() * 0.14 });
      return gen(sr, 0.9, (t) => {
        const c = crash.set('hp', sr, 2400, 0.8).process(r.sym()) * Math.exp(-t / 0.06) * 0.9;
        const n = air.set('bp', sr, 6000, 1.2).process(r.sym()) * Math.exp(-t / 0.25) * 0.25;
        let k = 0;
        for (let i = 0; i < tink.length; i++) {
          const d = t - tink[i].t;
          if (d > 0 && d < 0.12) k += Math.sin(TAU * tink[i].f * d) * Math.exp(-d / 0.02) * tink[i].a;
        }
        return Math.tanh((c + n + k) * 1.4);
      });
    },
  },

  headshot: {
    variants: 1,
    make: (sr, r) => {
      const pop = osc(sr, 'sine');
      const ring = osc(sr, 'sine');
      const crunch = new Biquad();
      return gen(sr, 0.3, (t) => {
        const p = pop(220 + 680 * Math.exp(-t / 0.02)) * Math.exp(-t / 0.035) * 0.8;
        // Crunch: bandpassed noise gated at random so it reads as crackle rather than hiss.
        const gate = r.next() < 0.5 ? 1 : 0.35;
        const c = crunch.set('bp', sr, 2200, 1).process(r.sym()) * Math.exp(-t / 0.05) * gate * 0.6;
        const rg = ring(1400) * Math.exp(-t / 0.06) * 0.2;
        return Math.tanh((p + c + rg) * 2.5);
      });
    },
  },

};

/**
 * Looping rain bed. Filtered noise plus random droplet clicks. Built so the first and last
 * samples continue each other: the filters are warmed up on a periodic input and droplets
 * wrap modulo the length, so there is no seam.
 */
function makeRain(sr: number, r: Rnd): Float32Array {
  const len = 4 * sr;
  const out = new Float32Array(len);
  const src = new Float32Array(len);
  for (let i = 0; i < len; i++) src[i] = r.sym();

  const hp = new Biquad().set('hp', sr, 600, 0.7);
  const lp = new Biquad().set('lp', sr, 7000, 0.7);
  const bp = new Biquad().set('bp', sr, 3000, 0.6);
  const warm = Math.round(sr * 0.5);
  for (let i = -warm; i < len; i++) {
    const x = src[((i % len) + len) % len];
    const y = 0.7 * lp.process(hp.process(x)) + 0.3 * bp.process(x);
    if (i >= 0) out[i] = y;
  }

  const drops = Math.round(len / sr) * 70;
  const decay = 0.0008 * sr;
  const span = Math.round(sr * 0.01);
  for (let k = 0; k < drops; k++) {
    const p = Math.floor(r.next() * len);
    const amp = 0.1 + 0.4 * r.next() ** 2;
    const f = 2000 + 3000 * r.next();
    for (let j = 0; j < span; j++) {
      const idx = (p + j) % len;
      out[idx] += amp * Math.sin((TAU * f * j) / sr) * Math.exp(-j / decay);
    }
  }

  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) {
    const g = 0.5 / peak;
    for (let i = 0; i < len; i++) out[i] *= g;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------------

interface Voice {
  gain: GainNode;
  panner: StereoPannerNode;
  filter: BiquadFilterNode;
  busy: boolean;
  name: SfxName | null;
}

function toBuffer(ctx: AudioContext, data: Float32Array): AudioBuffer {
  const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
  buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return buf;
}

export class Sfx implements SfxApi {
  private readonly known: Set<string>;

  constructor(private readonly names: readonly SfxName[]) {
    this.known = new Set(names);
  }

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambGain: GainNode | null = null;
  private voices: Voice[] = [];
  private buffers = new Map<SfxName, AudioBuffer[]>();
  private active = new Map<SfxName, number>();
  private lx = 0;
  private ly = 0;
  private la = 0;
  private volume = MASTER_DEFAULT;
  private ambLevel = 0;
  /** Page is hidden (background tab): keep the context suspended until it is visible again. */
  private hidden = false;

  /** Silence everything while the page is hidden; resume when it is visible again. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state !== 'running' && !this.hidden) void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor();
    this.ctx = ctx;
    if (this.hidden) void ctx.suspend();
    else void ctx.resume();

    // Graph: voices -> master -> compressor -> destination. Ambience -> master.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 6;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    comp.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this.volume;
    master.connect(comp);
    this.master = master;

    this.voices = [];
    for (let i = 0; i < MAX_VOICES; i++) {
      const gain = ctx.createGain();
      const panner = ctx.createStereoPanner();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 20000;
      gain.connect(panner);
      panner.connect(filter);
      filter.connect(master);
      this.voices.push({ gain, panner, filter, busy: false, name: null });
    }

    // Synthesize every sound up front. Seeds are fixed so the output is deterministic.
    const sr = ctx.sampleRate;
    this.names.forEach((name, idx) => {
      const spec = SYNTH[name];
      const list: AudioBuffer[] = [];
      for (let v = 0; v < spec.variants; v++) {
        const rnd = new Rnd(1000 + idx * 97 + v * 31);
        list.push(toBuffer(ctx, finish(spec.make(sr, rnd, v), sr)));
      }
      this.buffers.set(name, list);
    });

    // Rain bed, looping, gain driven by setAmbience.
    const ambGain = ctx.createGain();
    ambGain.gain.value = 0;
    ambGain.connect(master);
    this.ambGain = ambGain;
    const rain = ctx.createBufferSource();
    rain.buffer = toBuffer(ctx, makeRain(sr, new Rnd(4242)));
    rain.loop = true;
    rain.connect(ambGain);
    rain.start();
    this.setAmbience(this.ambLevel);

    void this.loadOverrides(ctx, import.meta.env.BASE_URL);
  }

  play(name: SfxName, opts: SfxPlayOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const list = this.buffers.get(name);
    if (!list || list.length === 0) return;

    const cap = MAX_PER_NAME[name];
    if (cap !== undefined && (this.active.get(name) ?? 0) >= cap) return;

    let vol = opts.volume ?? 1;
    let pan = 0;
    let cutoff = 20000;
    if (opts.x !== undefined && opts.y !== undefined) {
      const dx = opts.x - this.lx;
      const dy = opts.y - this.ly;
      const d = Math.hypot(dx, dy);
      if (d > POS_FULL_DIST) {
        const t = clamp01((POS_ZERO_DIST - d) / (POS_ZERO_DIST - POS_FULL_DIST));
        vol *= t * t;
      }
      if (d > 1e-4) pan = Math.sin(Math.atan2(dy, dx) - this.la);
      if (d > FAR_LP_START) {
        const t = clamp01((d - FAR_LP_START) / (POS_ZERO_DIST - FAR_LP_START));
        cutoff = 18000 * Math.pow(2200 / 18000, t);
      }
    }
    if (vol < 0.001) return;

    const voice = this.voices.find((v) => !v.busy);
    if (!voice) return;

    const src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = (opts.pitch ?? 1) * (0.94 + 0.12 * Math.random());
    voice.gain.gain.value = vol;
    voice.panner.pan.value = pan;
    voice.filter.frequency.value = cutoff;

    voice.busy = true;
    voice.name = name;
    this.active.set(name, (this.active.get(name) ?? 0) + 1);
    src.connect(voice.gain);
    src.onended = () => {
      voice.busy = false;
      const n = (this.active.get(name) ?? 1) - 1;
      if (n > 0) this.active.set(name, n);
      else this.active.delete(name);
      voice.name = null;
      src.disconnect();
    };
    src.start();
  }

  setListener(x: number, y: number, angle: number): void {
    this.lx = x;
    this.ly = y;
    this.la = angle;
  }

  setAmbience(level: number): void {
    this.ambLevel = clamp01(level);
    if (this.ctx && this.ambGain) {
      this.ambGain.gain.setTargetAtTime(this.ambLevel * AMBIENCE_GAIN, this.ctx.currentTime, 0.25);
    }
  }

  setVolume(v: number): void {
    this.volume = clamp01(v);
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  /** Replace synthesized sounds with files from public/sfx/ when index.json lists them. */
  private async loadOverrides(ctx: AudioContext, base: string): Promise<void> {
    let names: unknown;
    try {
      const res = await fetch(`${base}sfx/index.json`);
      if (!res.ok) return;
      names = await res.json();
    } catch {
      return;
    }
    if (!Array.isArray(names)) return;

    for (const entry of names) {
      if (typeof entry !== 'string' || !this.known.has(entry)) continue;
      const name = entry as SfxName;
      const loaded: AudioBuffer[] = [];
      // name.ogg/.mp3, then name_1, name_2, ... Stop at the first gap after the base file.
      for (let k = 0; k < 16; k++) {
        const stem = k === 0 ? name : `${name}_${k}`;
        const buf = await this.fetchDecode(ctx, base, stem);
        if (buf) loaded.push(buf);
        else if (k >= 1) break;
      }
      if (loaded.length > 0) this.buffers.set(name, loaded);
    }
  }

  private async fetchDecode(ctx: AudioContext, base: string, stem: string): Promise<AudioBuffer | null> {
    for (const ext of ['ogg', 'mp3']) {
      try {
        const res = await fetch(`${base}sfx/${stem}.${ext}`);
        if (!res.ok) continue;
        return await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {
        // Missing or undecodable (e.g. an HTML fallback from the dev server): try the next format.
      }
    }
    return null;
  }
}
