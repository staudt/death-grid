/** Tiny helpers for hand-authored pixel-art icons (bitmap strings -> data URLs). */

export const PAL: Record<string, string> = {
  k: '#0b0b0e', // outline
  d: '#3a3d46', // dark steel
  m: '#6c717c', // mid steel
  l: '#aab0bb', // light steel
  w: '#eef1f6', // white
  b: '#7a4b24', // wood dark
  B: '#b0703a', // wood light
  r: '#d3342e', // red
  R: '#7c1a1c', // dark red
  y: '#f0bb3e', // gold
  Y: '#a97b1c', // dark gold
  g: '#58a042', // green
  G: '#2d5c2b', // dark green
  o: '#e07a24', // orange
};

const cache = new Map<string, string>();

/** Render a bitmap (rows of palette chars, '.' = transparent) to a PNG data URL. */
export function bitmapURL(rows: string[], pal: Record<string, string> = PAL): string {
  const key = rows.join('|') + (pal === PAL ? '' : JSON.stringify(pal));
  const hit = cache.get(key);
  if (hit) return hit;
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < rows[y].length; x++) {
      const col = pal[rows[y][x]];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(x, y, 1, 1);
    }
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

/** A div sized in the bitmap's own pixel grid; scale it with CSS (--px). */
export function bitmapEl(rows: string[], cls = '', pal: Record<string, string> = PAL): HTMLElement {
  const el = document.createElement('div');
  el.className = `dg-pix ${cls}`;
  const w = Math.max(...rows.map((r) => r.length));
  el.style.setProperty('--bw', String(w));
  el.style.setProperty('--bh', String(rows.length));
  el.style.backgroundImage = `url(${bitmapURL(rows, pal)})`;
  return el;
}

/* ------------------------------ icon bitmaps ------------------------------ */

export const ICON_CROSS = [
  '..kkkk..',
  '..krrk..',
  'kkkrrkkk',
  'krrrrrrk',
  'krrrrrrk',
  'kkkrrkkk',
  '..krrk..',
  '..kkkk..',
];

export const ICON_SHIELD = [
  'kkkkkkkkk',
  'kllllmmmk',
  'klwlllmmk',
  'kllllmmmk',
  'kllllmmmk',
  '.klllmmk.',
  '.kmllmmk.',
  '..kmmmk..',
  '...kmk...',
  '....k....',
];

export const ICON_SHELL = [
  '.kkk.kkk.',
  'krrrkrrrk',
  'krrrkrrrk',
  'kRRRkRRRk',
  'kRRRkRRRk',
  'kyyykyyyk',
  'kYYYkYYYk',
  '.kkk.kkk.',
];

export const ICON_BULLET = [
  '..kk..',
  '.kyyk.',
  '.kyyk.',
  'kkyykk',
  'kyYYyk',
  'kyYYyk',
  'kYYYYk',
  'kkkkkk',
];

export const ICON_KEY = [
  '.kkkk....',
  'kyyyyk...',
  'ky..ykkkk',
  'kyyyykYYk',
  '.kkkkkkYk',
  '.......kk',
];

export const WEAPON_ICONS: Record<string, string[]> = {
  revolver: [
    '........kk....k..',
    '.kkkkkkkkkkkkkk..',
    '.kllllllkllllmk..',
    '.kmmmmmmkmdmdmkk.',
    '.kkkkkkkkmdmdmbk.',
    '.......kkkkkkkBk.',
    '........k..k.kbBk',
    '.........kkkkkbBk',
    '.............kbBk',
    '.............kkkk',
  ],
  pistol: [
    '................',
    '.kkkkkkkkkkkkk..',
    '.klllllllllllmk.',
    '.kmmmmmmmmmmmdk.',
    '.kkkkkkkkkkkkk..',
    '.....kdmmk......',
    '.....kdmdk......',
    '.....kbBbk......',
    '....kbBbbk......',
    '....kkkkkk......',
  ],
  shotgun: [
    '......................',
    '.......kkkkkkkkkkkkkkk',
    '.......klllllllllllllk',
    '.......kmmmmmmmmmmmmmk',
    'kkkkkkkkkkkkkkkkkkkkkk',
    'kBBBBbbkdmmdkbBBBbkkk.',
    'kBBbbbbkkkkkkbbbbbk...',
    '.kbbbbbkddkkkkkkkk....',
    '..kkkkkkkkk...........',
    '......................',
  ],
  smg: [
    '.....................',
    '....kkkkkkkkkkkkk....',
    '....kllllllllllmkkkk.',
    'kkkkkmmmmmmmmmmmdddk.',
    'kBBkkkkkkkkkkkkkkkkk.',
    'kBBbkddmmddk..kddk...',
    '.kkkkkkkkkk...kddk...',
    '.........kdk..kddk...',
    '.........kdk..kkkk...',
    '..........kk.........',
  ],
  rifle: [
    '.........................',
    '..........kk.kkkkkkkkkk..',
    '.........kllkklllllllmmk.',
    'kkkkkkkkkkkkkkkkmmmmmmddk',
    'kBBBBbbkkddddddkkkkkkkkk.',
    'kBBBbbbkkmmmmmmkddk......',
    '.kbbbbbkkkkkkkkkdddk.....',
    '..kkkkkkk.......kkkk.....',
    '.........................',
  ],
  grenade: [
    '...kkk...',
    '..kmmmk..',
    '..kdddk..',
    '.kGGGGGk.',
    'kGggGGGGk',
    'kGgGGGGGk',
    'kGGGGGGGk',
    '.kGGGGGk.',
    '..kkkkk..',
  ],
  melee: [
    '..............kk',
    '.............kwk',
    '............kwlk',
    '...........kwlk.',
    '..........kwlk..',
    '.........kwlk...',
    '........kwlk....',
    '..kk...kmlk.....',
    '.kbbkkkkdk......',
    'kbBbbkkk........',
    '.kbbk...........',
    '..kk............',
  ],
  medkit: [
    '..kkkkkk..',
    '.k......k.',
    'kkkkkkkkkk',
    'kwwwwwwwwk',
    'kwwwrrwwwk',
    'kwwrrrrwwk',
    'kwwwrrwwwk',
    'kwwwwwwwwk',
    'kkkkkkkkkk',
  ],
  generic: [
    '..........',
    '.kkkkkkkk.',
    'kllllllllk',
    'kmmmmmmmmk',
    '.kkkkkkkk.',
  ],
};

export function weaponIconKey(name: string, slot: number): string {
  const n = name.toLowerCase();
  if (/revolver/.test(n)) return 'revolver';
  if (/pistol|handgun|9mm|glock/.test(n)) return 'pistol';
  if (/shotgun|pump|sawed/.test(n)) return 'shotgun';
  if (/smg|uzi|machine|submachine|mp5|tommy/.test(n)) return 'smg';
  if (/rifle|carbine|assault|ak|m4|sniper|launcher/.test(n)) return 'rifle';
  if (/grenade|bomb|molotov|frag/.test(n)) return 'grenade';
  if (/knife|bat|axe|melee|crowbar|fist|machete|wrench/.test(n)) return 'melee';
  if (/med|heal|first/.test(n)) return 'medkit';
  return ['pistol', 'shotgun', 'smg', 'rifle', 'grenade', 'melee'][slot - 1] ?? 'generic';
}
