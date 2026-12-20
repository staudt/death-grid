import { bitmapURL } from './pixel';

const DIGITS: Record<string, string[]> = {
  '0': ['.#####.', '#######', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  '1': ['...##..', '..###..', '.####..', '#####..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '.######', '.######'],
  '2': ['.#####.', '#######', '##...##', '.....##', '.....##', '....##.', '...##..', '..##...', '.##....', '##.....', '##.....', '#######', '#######'],
  '3': ['.#####.', '#######', '##...##', '.....##', '.....##', '....##.', '..####.', '....###', '.....##', '.....##', '##...##', '#######', '.#####.'],
  '4': ['....###', '...####', '...####', '..##.##', '..##.##', '.##..##', '.##..##', '##...##', '#######', '#######', '.....##', '.....##', '.....##'],
  '5': ['#######', '#######', '##.....', '##.....', '##.....', '######.', '#######', '.....##', '.....##', '.....##', '##...##', '#######', '.#####.'],
  '6': ['..####.', '.######', '###..##', '##.....', '##.....', '######.', '#######', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  '7': ['#######', '#######', '.....##', '.....##', '....##.', '....##.', '...##..', '...##..', '..##...', '..##...', '.##....', '.##....', '.##....'],
  '8': ['.#####.', '#######', '##...##', '##...##', '##...##', '.#####.', '.#####.', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  '9': ['.#####.', '#######', '##...##', '##...##', '##...##', '##...##', '#######', '.######', '.....##', '.....##', '##..###', '######.', '.####..'],
  '∞': ['...........', '...........', '...........', '.###...###.', '#####.#####', '##..###..##', '##...#...##', '##..###..##', '#####.#####', '.###...###.', '...........', '...........', '...........'],
  '/': ['....##', '....##', '...##.', '...##.', '...##.', '..##..', '..##..', '..##..', '.##...', '.##...', '.##...', '##....', '##....'],
};

const PALETTE = {
  k: '#161418',
  d: '#80848e',
  m: '#afb3bc',
  l: '#d6d9d9',
  w: '#f0f0e7',
};
const SHADES = 'wwllllmmmmddd';
const HEIGHT = 16;
const glyphs = new Map<string, string>();

function glyphImage(char: string): string {
  const cached = glyphs.get(char);
  if (cached) return cached;
  const shape = DIGITS[char];
  const rows = Array.from({ length: HEIGHT }, () => Array<string>(shape[0].length + 2).fill('.'));
  for (let y = 0; y < shape.length; y++) {
    for (let x = 0; x < shape[y].length; x++) {
      if (shape[y][x] !== '#') continue;
      for (let dy = 0; dy < 4; dy++) rows[y + dy].fill('k', x, x + 3);
    }
  }
  for (let y = 0; y < shape.length; y++) {
    for (let x = 0; x < shape[y].length; x++) {
      if (shape[y][x] === '#') rows[y + 1][x + 1] = SHADES[y];
    }
  }
  const image = `url("${bitmapURL(rows.map((row) => row.join('')), PALETTE)}")`;
  glyphs.set(char, image);
  return image;
}

/** Paint the HUD number while preserving its DOM text for readers and tests. */
export function setDigits(node: HTMLElement, text: string): void {
  node.textContent = text;
  const numeric = /^(?: \/ )?[0-9\u221e]+$/.test(text);
  node.classList.toggle('dg-digits', numeric);
  if (!numeric) return;

  const images: string[] = [];
  const sizes: string[] = [];
  const positions: string[] = [];
  let width = 0;
  for (const char of text) {
    if (char === ' ') {
      width += 2;
      continue;
    }
    const glyphWidth = DIGITS[char][0].length + 2;
    images.push(glyphImage(char));
    sizes.push(`${glyphWidth / HEIGHT}em 1em`);
    positions.push(`${width / HEIGHT}em center`);
    width += glyphWidth;
  }
  node.style.setProperty('--digits-width', width / HEIGHT + 'em');
  node.style.setProperty('--digits-images', images.join(', '));
  node.style.setProperty('--digits-sizes', sizes.join(', '));
  node.style.setProperty('--digits-positions', positions.join(', '));
}
