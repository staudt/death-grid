import { pack } from '../src/content';
import { toV2, type LevelData, type LevelDataV2 } from '../src/world/levelFormat';
import { Draft } from './editorModel';
import { newRoom } from './editorWorld';

export function setupFiles(
  picker: HTMLSelectElement, drafts: Map<string, Draft>, load: () => void,
  check: (level: LevelDataV2) => string[], refresh: () => void,
) {
  const get = (id: string) => document.getElementById(id)!;
  const input = (id: string) => get(id) as HTMLInputElement;
  const dialog = get('project') as HTMLDialogElement;
  const filename = input('fileName');
  const disk = new Map(pack.levels);
  const report = (message: string) => {
    get(dialog.open ? 'fileError' : 'notice').textContent = message;
  };
  const run = (fn: () => void | Promise<void>) => async () => {
    try { await fn(); }
    catch (e) { report(e instanceof Error ? e.message : String(e)); }
  };
  function install(key: string, data: LevelData, saved: boolean) {
    if (!Array.isArray(data?.rows) || !data.rows.length || !data.rows.every((row) => typeof row === 'string' && row.length)
      || !Array.isArray(data.entities) || !Array.isArray(data.lights) || !data.name || !data.fog
      || !Array.isArray(data.ambient) || !['waves', 'explore'].includes(data.mode)) {
      throw new Error('Choose a Dead Grid v1 or v2 level file.');
    }
    const level = structuredClone(toV2(data));
    check(level); // Reject unreadable files before replacing the current document.
    if (drafts.get(key)?.changed && !confirm('Discard unsaved changes to ' + key + '?')) return;
    if (saved) disk.set(key, data);
    const draft = new Draft(level, saved);
    drafts.set(key, draft);
    const option = [...picker.options].find((o) => o.value === key);
    if (option) option.text = level.name;
    else picker.add(new Option(level.name, key));
    picker.value = key;
    dialog.close();
    load();
  }
  function name() {
    if (!filename.reportValidity()) throw new Error('Choose a valid file name.');
    return filename.value;
  }
  get('files').onclick = () => {
    filename.value = picker.value;
    get('fileError').textContent = '';
    dialog.showModal();
  };
  get('cancel').onclick = () => dialog.close();
  get('projectForm').onsubmit = (e) => {
    e.preventDefault();
    const key = name();
    if (disk.has(key) || drafts.has(key)) return report('Choose a new file name for the room.');
    const room = newRoom(input('title').value.trim() || key, input('width').valueAsNumber, input('height').valueAsNumber);
    room.mode = input('gameMode').value === 'waves' ? 'waves' : 'explore';
    install(key, room, false);
  };
  input('import').onchange = run(async () => {
    const file = input('import').files?.[0];
    if (!file) return;
    input('import').value = '';
    const stem = file.name.replace(/\.json$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'import';
    let key = stem;
    for (let i = 2; disk.has(key) || drafts.has(key); i++) key = stem + '_' + i;
    install(key, JSON.parse(await file.text()), false);
  });
  get('openFile').onclick = run(async () => {
    const key = name();
    const response = await fetch('/__levels/' + key);
    const data = await response.json();
    if (!response.ok) throw new Error(data);
    install(key, data, true);
  });
  async function save(key: string) {
    const active = picker.value;
    const draft = drafts.get(active)!;
    const level = draft.current;
    const issues = check(level);
    if (issues.length) throw new Error('Fix before saving: ' + issues[0]);
    if (key !== active && (disk.has(key) || drafts.has(key))) throw new Error('Choose an unused name.');
    const previous = disk.get(key);
    if (previous && !confirm('Replace src/content/levels/' + key + '.json with this v2 draft?')) return;
    const response = await fetch('/__levels/' + key, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level, previous }),
    });
    if (!response.ok) throw new Error(await response.json());
    disk.set(key, level);
    if (key !== active) install(key, level, true);
    else {
      if (draft.current === level) draft.markSaved();
      dialog.close();
      refresh();
    }
    report('Saved ' + key + '.json');
  }
  get('save').onclick = run(() => save(picker.value));
  get('saveAs').onclick = run(() => save(name()));
  get('test').onclick = run(() => {
    const level = drafts.get(picker.value)!.current;
    const issues = check(level);
    if (issues.length) throw new Error('Fix before playtesting: ' + issues[0]);
    const tab = window.open('about:blank', '_blank');
    if (!tab) throw new Error('Allow pop-ups for this editor to playtest.');
    tab.opener = null;
    tab.sessionStorage.setItem('editor-playtest', JSON.stringify(level));
    tab.location.replace(import.meta.env.BASE_URL + '?playtest=1');
  });
  return disk;
}
