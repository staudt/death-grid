// Row-major sheet layout. The first entry supplies the default fallback and category for each row.
export const favelaSheets = {
  walls: [
    ['brick_red', 'brick', 'window_lit', 'meter'],
    ['concrete', 'plaster', 'door', 'window'],
    ['concrete', 'concrete', 'ochre', 'tin'],
  ],
  floors: [
    ['sidewalk', 'cement', 'wet'],
    ['asphalt', 'drain', 'patio'],
  ],
  home: [
    ['concrete', 'cream', 'curtains', 'pictures'],
    ['concrete', 'turquoise', 'books', 'fan'],
    ['tile_white', 'kitchen', 'sink', 'stove'],
  ],
  surfaces: [
    ['floor_tile', 'boards', 'star_tile', 'red_cement'],
    ['floor_tile', 'ceramic', 'mosaic', 'terrazzo'],
    ['ceiling', 'ceiling', 'ceiling_lamp', 'rafters'],
  ],
  shops: [
    ['tile_white', 'bath', 'basin', 'shower'],
    ['wood_crate', 'groceries', 'cooler', 'crates'],
    ['concrete', 'block', 'tools', 'breakers'],
  ],
  street: [
    ['concrete', 'coral', 'flowers', 'laundry'],
    ['concrete', 'blue', 'lamp', 'ac'],
    ['door_metal', 'shutter', 'wood_door', 'gate'],
  ],
} as const;
