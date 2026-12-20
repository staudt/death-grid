import { blit, createImage, cropImage, scaleNearest, type RGBA } from './lib';

// The raised pose shows the entire top edge of the barrel and receiver.
// Read cross sections perpendicular to its diagonal, from muzzle to stock.
// Each station gives source x+y, x-y at the ridge, and the projected half width.
const stations = [
  [420, 113, 15], [443, 121, 21],
  [600, 127, 30], [660, 121, 35], [732, 87, 39], [855, 73, 47],
];

// Pixel clusters for blued steel, worn edges and a brass front bead.
const colors: Record<string, number[]> = {
  '#': [13, 10, 14], d: [36, 29, 33], m: [69, 57, 58], s: [130, 109, 98],
  h: [214, 195, 163], b: [194, 105, 34], y: [255, 194, 76], w: [255, 244, 168],
};

function pixels(rows: string[]) {
  const image = createImage(rows[0].length, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = colors[row[x]];
      if (c) image.data.set([...c, 255], (y * image.width + x) * 4);
    }
  });
  return image;
}

const iron = pixels([
  '  #########  #ww#  #########  ',
  ' #hssssssm#  #yy#  #msssssh# ',
  ' #smmmmmdm#  #yy#  #mdmmmms# ',
  ' #mdhhmddd#  #bb#  #dddmhhd# ',
  ' #mdhhdmdm#  #dd#  #mdmdhhd# ',
  ' #mdddddmd#  #dd#  #dmddddd# ',
  ' #mddddddd####dd####ddddddd# ',
  ' #mdddddddmssssssssmddddddd# ',
  ' #ddddddddddddddddddddddddd# ',
  '  #dd####################dd# ',
  '   #dmmmmmmmmmmmmmmmmmmmmd#  ',
  '    ##ssssssssssssssssss##   ',
  '      ##################     ',
]);

const profile = pixels([
  '   ####          ',
  '  #hsm#    ##### ',
  '  #mdm#   #sssm# ',
  '  #ddd#####mhdd# ',
  ' #mdmsssm#ddddd# ',
  '  ##dddddmddddd# ',
  '    ###dddddddd# ',
  '       ###dddm## ',
  '          #ddd#  ',
  '           #dd#  ',
  '            ###  ',
]);

// Seat the low rear notch on the receiver in the side views too.
export function addRearSight(image: RGBA) {
  const x = Math.round(image.width * 0.64);
  let y = 0;
  while (y < image.height && !image.data[(y * image.width + x) * 4 + 3]) y++;
  if (y >= 5 && y < image.height) blit(image, profile, x - 9, y - 5);
}

export function shotgunSights(raised: RGBA, hand: RGBA, fire: RGBA) {
  const barrel = createImage(144, 128);
  const grip = cropImage(hand, { x: 0, y: 89, w: 86, h: 99 });
  blit(barrel, scaleNearest(grip, 1.18), -27, 21);
  let segment = 0;
  for (let y = 0; y < barrel.height; y++) {
    const sum = 420 + y * 3.4;
    while (sum > stations[segment + 1][0]) segment++;
    const a = stations[segment];
    const b = stations[segment + 1];
    const t = (sum - a[0]) / (b[0] - a[0]);
    const ridge = a[1] + t * (b[1] - a[1]);
    const width = Math.round(a[2] + t * (b[2] - a[2]));
    for (let x = 0; x < width; x++) {
      const d = ridge - x * 2.6;
      const sx = Math.round((sum + d) / 2);
      const sy = Math.round((sum - d) / 2);
      const i = (sy * raised.width + sx) * 4;
      for (const side of [-1, 1]) {
        const j = (y * barrel.width + 72 + (side < 0 ? -x - 1 : x)) * 4;
        const shade = (side < 0 ? 1 : 0.85) * (1 - 0.65 * (x / width) ** 3);
        for (let c = 0; c < 3; c++) barrel.data[j + c] = raised.data[i + c] * shade;
        barrel.data[j + 3] = 255;
      }
    }
  }

  // Both ears and the front bead meet the top row at the aiming anchor.
  const ads = createImage(144, 138);
  blit(ads, barrel, 0, 10);
  blit(ads, iron, 57, 0);

  // Keep the bright flare in the original firing frame behind the barrel.
  const flash = cropImage(fire, { x: 0, y: 0, w: 36, h: 56 });
  const lit = createImage(144, ads.height + 40);
  blit(lit, flash, 72 - flash.width, 6);
  for (let y = 0; y < flash.height; y++) {
    for (let x = 0; x < flash.width; x++) {
      const i = (y * flash.width + x) * 4;
      lit.data.set(flash.data.subarray(i, i + 4), ((y + 6) * lit.width + 72 + flash.width - 1 - x) * 4);
    }
  }
  blit(lit, ads, 0, 40);
  return { ads, lit };
}
