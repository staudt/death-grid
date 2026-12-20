import { wallThickness, type BrushDef, type EdgeBrushDef, type LevelDataV2 } from '../src/world/levelFormat';

type Edit = (apply: (level: LevelDataV2) => void) => void;

export function createPalette(host: HTMLElement, current: () => LevelDataV2, edit: Edit, use: (key: string, edge: boolean) => void) {
  const group = document.createElement('select');
  const target = document.createElement('select');
  const face = document.createElement('select');
  const options = document.createElement('div');
  group.ariaLabel = 'Brush family';
  target.ariaLabel = 'Edit brush';
  face.ariaLabel = 'Brush surface';
  group.add(new Option('Cells', 'cell'));
  group.add(new Option('Edges', 'edge'));
  const row = document.createElement('div');
  row.className = 'actions';
  row.append(group, target);
  const actions = document.createElement('div');
  actions.className = 'actions';
  const add = document.createElement('button');
  add.textContent = 'New brush';
  const paint = document.createElement('button');
  paint.textContent = 'Use brush';
  actions.append(add, paint);
  const help = document.createElement('p');
  help.textContent = 'Textures update every use of this brush. Skies apply to the whole level.';
  host.append(row, face, options, actions, help);
  const edge = () => group.value === 'edge';
  const defs = (level: LevelDataV2) => edge() ? level.edgeBrushes ?? {} : level.brushes;
  function fields() {
    const def = defs(current())[target.value];
    options.replaceChildren();
    face.replaceChildren();
    paint.disabled = !def;
    if (!def) return;
    const surfaces = edge() ? ['tex'] : ['floor', 'side', 'sideUpper', 'ceil'];
    if (!edge() && def.door) surfaces.push('door');
    for (const field of surfaces) {
      const value = field === 'door' ? (def as BrushDef).door?.tex : (def as Record<string, unknown>)[field];
      face.add(new Option(field + ' / ' + (value === null ? 'sky' : value ?? 'default'), field));
    }
    if (edge()) {
      const b = def as EdgeBrushDef;
      if (!b.door && !b.breakable && !b.cutout && b.solid !== false) {
        const label = document.createElement('label');
        label.className = 'row';
        const depth = document.createElement('input');
        depth.type = 'number';
        depth.min = '0';
        depth.max = '0.5';
        depth.step = '0.01';
        depth.value = String(wallThickness(b));
        depth.onchange = () => {
          const value = depth.valueAsNumber;
          if (depth.validity.valid && Number.isFinite(value)) {
            edit((level) => { level.edgeBrushes![target.value].thickness = value; });
          }
          fields();
        };
        label.append('Thickness', depth);
        options.append(label);
      }
      for (const field of ['z0', 'z1'] as const) {
        const label = document.createElement('label');
        label.className = 'row';
        label.textContent = field === 'z0' ? 'Bottom' : 'Top';
        const input = document.createElement('input');
        input.type = 'number';
        input.step = '0.05';
        input.value = String(b[field] ?? (field === 'z0' ? 0 : 1));
        input.onchange = () => {
          const value = input.valueAsNumber;
          if (Number.isFinite(value) && (field === 'z0' ? value < (b.z1 ?? 1) : value > (b.z0 ?? 0))) {
            edit((level) => { level.edgeBrushes![target.value][field] = value; });
          }
          fields();
        };
        label.append(input);
        options.append(label);
      }
      for (const field of ['solid', 'cutout', 'blocksSight', 'reachThrough'] as const) {
        const label = document.createElement('label');
        label.className = 'row';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = b[field] ?? (field === 'solid' || (field === 'blocksSight' && !b.cutout));
        input.onchange = () => {
          edit((level) => { level.edgeBrushes![target.value][field] = input.checked; });
          fields();
        };
        label.append(input, field);
        options.append(label);
      }
    }
  }
  function update(key = target.value) {
    target.replaceChildren();
    for (const [id, b] of Object.entries(defs(current()))) {
      if (!('entity' in b && b.entity)) target.add(new Option(id, id));
    }
    if ([...target.options].some((o) => o.value === key)) target.value = key;
    fields();
  }
  group.onchange = () => update();
  target.onchange = fields;
  paint.onclick = () => use(target.value, edge());
  add.onclick = () => {
    const key = prompt(edge() ? 'New edge brush name' : 'New cell brush character');
    if (!key) return;
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(key) || (!edge() && key.length !== 1) || key in defs(current())) {
      alert('Choose an unused letter or number. Edge names can also contain hyphens and underscores.');
      return;
    }
    edit((level) => {
      if (edge()) (level.edgeBrushes ??= {})[key] = { tex: 'brick_red' };
      else level.brushes[key] = { floor: level.defaultFloor };
    });
    update(key);
  };
  return {
    update,
    texture(name: string) {
      const field = face.value;
      if (!target.value || !field) return;
      edit((level) => {
        if (edge()) level.edgeBrushes![target.value].tex = name;
        else {
          const b: BrushDef = level.brushes[target.value];
          if (field === 'door' && b.door) b.door.tex = name;
          if (field === 'floor' || field === 'side' || field === 'sideUpper' || field === 'ceil') b[field] = name;
        }
      });
      fields();
      face.value = field;
    },
  };
}
