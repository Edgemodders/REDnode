// Save Manager's page (docs/save-manager.md): the game's saves shown like files in File Explorer,
// in the player's own virtual folders. The saves come from the game (game.saves, REDnode 0.84.0),
// with the game's own screenshot of each; the folders and names from this package's library
// (service.mjs). Save here, Load and Delete go through the game (game.save, game.load,
// game.deleteSave), which needs the saves permission.
import { game, service } from 'rednode';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const store = {
  get(k) {
    try {
      return localStorage.getItem(`save-manager:${k}`);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`save-manager:${k}`, String(v));
    } catch {
      // no storage: nothing kept
    }
  },
};

const ALL = '*all';
const UNFILED = '*unfiled';
const ROOT = '*root';

let lib = null; // the service
let library = { folders: [], saves: {}, dir: '', file: '' };
let saves = []; // the game's saves, newest first
let state = { world: false, mainMenu: false };
let here = store.get('here') || ALL; // the view: ALL, UNFILED, ROOT or a folder id
let view = store.get('view') || 'icons';
let sortKey = store.get('sort') || 'date';
let sortDir = Number(store.get('dir')) || -1;
const open = new Set(JSON.parse(store.get('open') || '[]'));
const history = [];
let selected = new Set(); // "s:<save>" and "f:<folder id>"
let lastClicked = null;
let busy = false;

// ---------- small things ----------

function status(text, kind = '') {
  $('msg').textContent = text;
  $('msg').title = text;
  $('msg').className = `msg ${kind}`;
}
const fail = (err) => status(err?.message ?? String(err), 'bad');

const fileUrl = (p) => `file:///${String(p).replace(/\\/g, '/').split('/').map((s, i) => (i === 0 ? s : encodeURIComponent(s))).join('/')}`;
const sizeText = (n) => (n == null ? '' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const timeText = (t) => {
  if (!t) return '';
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? t : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};
const playText = (s) => (s ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min` : '');
const TYPE_WORDS = { manual: 'Manual save', auto: 'Autosave', quick: 'Quick save', pointOfNoReturn: 'Point of no return', endGame: 'End game', unknown: 'Save' };

const folderById = (id) => library.folders.find((f) => f.id === id) ?? null;
const folderOfSave = (name) => (library.saves[name]?.folder && folderById(library.saves[name].folder) ? library.saves[name].folder : null);
const titleOf = (s) => library.saves[s.name]?.title || s.location || s.name;
const childFolders = (parent) =>
  library.folders.filter((f) => (f.parent ?? null) === parent).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
const savesIn = (id) => saves.filter((s) => folderOfSave(s.name) === id);
const placeName = (id) => (id === ALL ? 'All saves' : id === UNFILED ? 'Unfiled' : id === ROOT ? 'Folders' : folderById(id)?.name ?? 'Folders');

// What the content shows here: folders, then saves.
function itemsHere() {
  let folders = [];
  let list = [];
  if (here === ALL) list = saves;
  else if (here === UNFILED) list = saves.filter((s) => !folderOfSave(s.name));
  else if (here === ROOT) folders = childFolders(null);
  else {
    folders = childFolders(here);
    list = savesIn(here);
  }
  const q = $('search').value.trim().toLowerCase();
  if (q) {
    folders = folders.filter((f) => f.name.toLowerCase().includes(q));
    list = list.filter((s) => [titleOf(s), s.name, s.location, s.quest].some((x) => String(x ?? '').toLowerCase().includes(q)));
  }
  return { folders, list: sortSaves(list) };
}

const SORTS = {
  name: (s) => titleOf(s).toLowerCase(),
  date: (s) => s.time ?? '',
  location: (s) => (s.location ?? '').toLowerCase(),
  quest: (s) => (s.quest ?? '').toLowerCase(),
  level: (s) => s.level ?? 0,
  play: (s) => s.playTime ?? 0,
  type: (s) => s.type ?? '',
  size: (s) => s.size ?? 0,
  game: (s) => s.name,
};
function sortSaves(list) {
  const key = SORTS[sortKey] ?? SORTS.date;
  return [...list].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return (x < y ? -1 : x > y ? 1 : 0) * sortDir || (b.time ?? '').localeCompare(a.time ?? '');
  });
}

// ---------- icons ----------

const NS = 'http://www.w3.org/2000/svg';
function svg(path, size, color) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('width', size);
  s.setAttribute('height', size);
  s.setAttribute('viewBox', '0 0 24 24');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', path);
  p.setAttribute('fill', color);
  s.append(p);
  return s;
}
const FOLDER = 'M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z';
const DISK = 'M4 3h13l4 4v14H3V3zm3 2v5h9V5zm5 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';
const LIST = 'M3 5h18v3H3zm0 5.5h18v3H3zM3 16h18v3H3z';
const folderIcon = (size) => svg(FOLDER, size, 'var(--rn-accent)');

// ---------- the tree ----------

function treeRow(id, label, depth, icon, count, hasKids) {
  const row = el('div', `t${here === id ? ' on' : ''}`);
  row.style.paddingLeft = `${8 + depth * 14}px`;
  const tw = el('span', 'tw', hasKids ? (open.has(id) ? '▾' : '▸') : '');
  if (hasKids) {
    tw.addEventListener('click', (e) => {
      e.stopPropagation();
      if (open.has(id)) open.delete(id);
      else open.add(id);
      store.set('open', JSON.stringify([...open]));
      renderTree();
    });
  }
  row.append(tw, icon, el('span', null, label));
  if (count != null) row.append(el('span', 'n', String(count)));
  row.addEventListener('click', () => go(id));
  if (id !== ALL) dropTarget(row, id === UNFILED || id === ROOT ? null : id);
  return row;
}

function renderTree() {
  const t = $('tree');
  t.textContent = '';
  t.append(treeRow(ALL, 'All saves', 0, svg(DISK, 16, 'var(--rn-fg)'), saves.length, false));
  t.append(treeRow(UNFILED, 'Unfiled', 0, svg(LIST, 16, 'var(--rn-dim)'), saves.filter((s) => !folderOfSave(s.name)).length, false));
  t.append(el('div', 'sep'));
  t.append(treeRow(ROOT, 'Folders', 0, folderIcon(16), null, false));
  const add = (parent, depth) => {
    for (const f of childFolders(parent)) {
      const kids = childFolders(f.id).length > 0;
      t.append(treeRow(f.id, f.name, depth, folderIcon(16), savesIn(f.id).length, kids));
      if (kids && open.has(f.id)) add(f.id, depth + 1);
    }
  };
  add(null, 1);
}

// ---------- the content ----------

const keyOf = (item) => (item.kind === 'folder' ? `f:${item.id}` : `s:${item.name}`);

function selectClick(e, key, order) {
  if (e.shiftKey && lastClicked && order.includes(lastClicked)) {
    const a = order.indexOf(lastClicked);
    const b = order.indexOf(key);
    if (!e.ctrlKey) selected.clear();
    for (const k of order.slice(Math.min(a, b), Math.max(a, b) + 1)) selected.add(k);
  } else if (e.ctrlKey) {
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    lastClicked = key;
  } else {
    selected = new Set([key]);
    lastClicked = key;
  }
  markSelection();
  updateButtons();
}

function markSelection() {
  for (const n of $('content').querySelectorAll('[data-key]')) n.classList.toggle('sel', selected.has(n.dataset.key));
}

function openItem(key) {
  if (key.startsWith('f:')) go(key.slice(2));
  else loadSave(key.slice(2));
}

function itemEvents(node, key, order) {
  node.dataset.key = key;
  node.addEventListener('click', (e) => {
    e.stopPropagation();
    if (justDragged) return;
    selectClick(e, key, order);
  });
  node.addEventListener('dblclick', () => openItem(key));
  node.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { key, x: e.clientX, y: e.clientY, started: false };
  });
  if (key.startsWith('f:')) dropTarget(node, key.slice(2));
}

function renderIcons(box, folders, list, order) {
  const grid = el('div', 'grid');
  for (const f of folders) {
    const tile = el('div', 'tile');
    const pic = el('div', 'pic folder');
    pic.append(folderIcon(96));
    const n = childFolders(f.id).length + savesIn(f.id).length;
    tile.append(pic, el('div', 'name', f.name), el('div', 'sub', `${n} item${n === 1 ? '' : 's'}`));
    itemEvents(tile, `f:${f.id}`, order);
    grid.append(tile);
  }
  for (const s of list) {
    const tile = el('div', 'tile');
    const pic = el('div', 'pic');
    if (s.screenshot) {
      const img = el('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      img.src = fileUrl(s.screenshot);
      img.addEventListener('error', () => pic.replaceChildren(el('span', 'none', 'no picture')));
      pic.append(img);
    } else pic.append(el('span', 'none', 'no picture'));
    tile.title = [titleOf(s), s.quest, `${TYPE_WORDS[s.type] ?? 'Save'} · ${s.name}`].filter(Boolean).join('\n');
    tile.append(pic, el('div', 'name', titleOf(s)), el('div', 'sub', timeText(s.time)));
    itemEvents(tile, `s:${s.name}`, order);
    grid.append(tile);
  }
  box.append(grid);
}

const COLUMNS = [
  ['name', 'Name'],
  ['date', 'Date'],
  ['location', 'Location'],
  ['quest', 'Quest'],
  ['level', 'Level'],
  ['play', 'Play time'],
  ['type', 'Type'],
  ['size', 'Size'],
  ['game', 'Game name'],
];

function renderDetails(box, folders, list, order) {
  const table = el('table', 'details');
  const head = el('tr');
  for (const [key, label] of COLUMNS) {
    const th = el('th', sortKey === key ? 'sorted' : '', `${label}${sortKey === key ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}`);
    th.addEventListener('click', () => {
      if (sortKey === key) sortDir = -sortDir;
      else {
        sortKey = key;
        sortDir = key === 'date' || key === 'size' || key === 'level' || key === 'play' ? -1 : 1;
      }
      store.set('sort', sortKey);
      store.set('dir', sortDir);
      render();
    });
    head.append(th);
  }
  table.append(head);
  for (const f of folders) {
    const tr = el('tr', 'row');
    const name = el('td');
    const ic = el('span', 'ic');
    ic.append(folderIcon(16));
    name.append(ic, f.name);
    tr.append(name, el('td'), el('td'), el('td'), el('td', 'num'), el('td', 'num'), el('td', null, 'Folder'), el('td', 'num'), el('td'));
    itemEvents(tr, `f:${f.id}`, order);
    table.append(tr);
  }
  for (const s of list) {
    const tr = el('tr', 'row');
    const name = el('td');
    if (s.screenshot) {
      const img = el('img', 'thumb');
      img.loading = 'lazy';
      img.src = fileUrl(s.screenshot);
      name.append(img);
    }
    name.append(titleOf(s));
    tr.append(
      name,
      el('td', null, timeText(s.time)),
      el('td', null, s.location ?? ''),
      el('td', null, s.quest ?? ''),
      el('td', 'num', s.level ? String(s.level) : ''),
      el('td', 'num', playText(s.playTime)),
      el('td', null, TYPE_WORDS[s.type] ?? 'Save'),
      el('td', 'num', sizeText(s.size)),
      el('td', null, s.name),
    );
    tr.title = s.quest ?? '';
    itemEvents(tr, `s:${s.name}`, order);
    table.append(tr);
  }
  box.append(table);
}

function render() {
  const box = $('content');
  const scroll = box.scrollTop;
  box.textContent = '';
  const { folders, list } = itemsHere();
  const order = [...folders.map((f) => `f:${f.id}`), ...list.map((s) => `s:${s.name}`)];
  // Selections of items no longer here go.
  selected = new Set([...selected].filter((k) => order.includes(k)));
  if (!order.length) {
    const msg =
      here === ROOT
        ? 'No folders yet. Press New folder to make one, then drag saves into it.'
        : here === ALL
          ? 'No saves found. Load a game, or check that the game is running.'
          : $('search').value
            ? 'Nothing here matches the search.'
            : 'This folder is empty. Drag saves here, or press Save here in a game.';
    box.append(el('div', null, msg));
    box.lastChild.id = 'empty';
  } else if (view === 'details') renderDetails(box, folders, list, order);
  else renderIcons(box, folders, list, order);
  box.scrollTop = scroll;
  markSelection();
  renderCrumbs();
  renderTree();
  $('count').textContent = `${order.length} item${order.length === 1 ? '' : 's'}${selected.size ? `, ${selected.size} selected` : ''}`;
  updateButtons();
}

function renderCrumbs() {
  const c = $('crumbs');
  c.textContent = '';
  const chain = [];
  if (here === ALL || here === UNFILED) chain.push(here);
  else {
    for (let id = here === ROOT ? null : here, guard = 0; id && guard < 50; id = folderById(id)?.parent ?? null, guard += 1) chain.unshift(id);
    chain.unshift(ROOT);
  }
  chain.forEach((id, i) => {
    if (i) c.append(el('span', null, '›'));
    const s = el('span', 'c', placeName(id));
    s.addEventListener('click', () => go(id));
    c.append(s);
  });
}

function go(id, { back = false } = {}) {
  if (id !== ALL && id !== UNFILED && id !== ROOT && !folderById(id)) id = ROOT;
  if (!back && id !== here) history.push(here);
  here = id;
  store.set('here', here);
  selected.clear();
  lastClicked = null;
  $('content').scrollTop = 0;
  render();
}

// ---------- dragging into folders ----------

// The page's own dragging, with pointer events. The web's drag and drop hands a drag to Windows,
// which never sees an overlay window (it draws off screen), so a drag never started in the game.
// A press on an item and a move of 6 px start it; a label follows the pointer; the folder under
// it (a tile, a row, the tree, or the view itself for the folder shown) lights up; release drops.
let drag = null; // { key, x, y, started, keys, ghost, over }
let justDragged = false;

// A place a drag can drop on: a folder's id, "" for no folder (Unfiled), "*here" for the folder shown.
function dropTarget(node, folder) {
  node.dataset.drop = folder ?? '';
}

function dropFolder(target) {
  const d = target.dataset.drop;
  // All saves has no folder of its own: a drop there moves nothing.
  if (d === '*here') return here === ALL ? undefined : folderHere();
  return d === '' ? null : d;
}

window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (!selected.has(drag.key)) {
      selected = new Set([drag.key]);
      markSelection();
      updateButtons();
    }
    drag.keys = [...selected];
    drag.started = true;
    const n = drag.keys.length;
    const first = drag.keys[0];
    const label = first.startsWith('f:') ? folderById(first.slice(2))?.name : titleOf(saves.find((s) => s.name === first.slice(2)) ?? { name: first.slice(2) });
    drag.ghost = el('div', 'ghost', n === 1 ? label : `${n} items`);
    document.body.append(drag.ghost);
  }
  drag.ghost.style.left = `${e.clientX + 14}px`;
  drag.ghost.style.top = `${e.clientY + 10}px`;
  const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop]') ?? null;
  // Not onto itself, nor a folder into itself.
  const own = under && drag.keys.includes(`f:${under.dataset.drop}`);
  const target = own ? null : under;
  if (target !== drag.over) {
    drag.over?.classList.remove('drop');
    target?.classList.add('drop');
    drag.over = target;
  }
});

window.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.started) return;
  d.ghost.remove();
  d.over?.classList.remove('drop');
  // The click a release makes on the item it started from is not a selection.
  justDragged = true;
  setTimeout(() => {
    justDragged = false;
  }, 0);
  const folder = d.over ? dropFolder(d.over) : undefined;
  if (folder !== undefined) moveKeys(d.keys, folder);
});

window.addEventListener('pointercancel', () => {
  if (!drag) return;
  drag.ghost?.remove();
  drag.over?.classList.remove('drop');
  drag = null;
});

async function moveKeys(keys, folder) {
  try {
    const names = keys.filter((k) => k.startsWith('s:')).map((k) => k.slice(2));
    const folders = keys.filter((k) => k.startsWith('f:')).map((k) => k.slice(2)).filter((id) => id !== folder);
    if (names.length) library = await lib.fileSaves(names, folder);
    for (const id of folders) library = await lib.moveFolder(id, folder);
    status(`Moved ${keys.length} item${keys.length === 1 ? '' : 's'} to ${folder ? folderById(folder)?.name : 'Unfiled'}`, 'ok');
    render();
  } catch (err) {
    fail(err);
  }
}

// ---------- dialogs ----------

let closeDialog = null;
function dialog({ title, text, input, list, buttons, warn }) {
  return new Promise((resolve) => {
    const d = $('dialog');
    d.textContent = '';
    d.append(el('h3', null, title));
    if (text) d.append(el('div', `text${warn ? ' warn' : ''}`, text));
    let field = null;
    if (list) d.append(list);
    if (input) {
      field = document.createElement('rn-input');
      field.setAttribute('placeholder', input.placeholder ?? '');
      d.append(field);
      field.value = input.value ?? '';
      setTimeout(() => field.focus?.(), 50);
      field.addEventListener('submit', () => finish(buttons.find((b) => b.primary)?.value ?? true));
    }
    const row = el('div', 'buttons');
    for (const b of buttons) {
      const btn = document.createElement('rn-button');
      if (b.variant) btn.setAttribute('variant', b.variant);
      btn.textContent = b.label;
      btn.addEventListener('click', () => finish(b.value));
      row.append(btn);
    }
    d.append(row);
    $('modal').classList.add('on');
    function finish(value) {
      $('modal').classList.remove('on');
      closeDialog = null;
      resolve(value === false || value == null ? null : { value, text: field?.value ?? '' });
    }
    closeDialog = () => finish(null);
  });
}

// A folder picker inside a dialog: the virtual folders, for Move to.
function folderList(exclude) {
  const box = el('div', 'list');
  let chosen = { id: null };
  const item = (id, label, depth) => {
    const it = el('div', `it${id === null ? ' on' : ''}`, `${'  '.repeat(depth)}${label}`);
    it.style.paddingLeft = `${4 + depth * 14}px`;
    it.addEventListener('click', () => {
      for (const n of box.children) n.classList.remove('on');
      it.classList.add('on');
      chosen.id = id;
    });
    box.append(it);
  };
  item(null, 'Unfiled (no folder)', 0);
  const add = (parent, depth) => {
    for (const f of childFolders(parent)) {
      if (exclude.has(f.id)) continue;
      item(f.id, f.name, depth);
      add(f.id, depth + 1);
    }
  };
  add(null, 0);
  return { box, chosen };
}

// ---------- the commands ----------

const selectedSaves = () => [...selected].filter((k) => k.startsWith('s:')).map((k) => k.slice(2));
const selectedFolders = () => [...selected].filter((k) => k.startsWith('f:')).map((k) => k.slice(2));
const folderHere = () => (here === ALL || here === UNFILED || here === ROOT ? null : here);

function updateButtons() {
  const ns = selectedSaves().length;
  const nf = selectedFolders().length;
  $('saveHere').disabled = busy || !state.world;
  $('saveHere').title = state.world ? `Save the game you are in, here (${placeName(folderHere() ?? UNFILED)}), with a name of your own` : 'Save here works in a game: load a save first';
  $('newFolder').disabled = busy || here === ALL || here === UNFILED;
  $('newFolder').title = here === ALL || here === UNFILED ? 'Open Folders or a folder to make a folder there' : 'A new folder here';
  $('load').disabled = busy || ns !== 1 || nf > 0 || (!state.world && !state.mainMenu);
  $('rename').disabled = busy || ns + nf !== 1;
  $('move').disabled = busy || ns + nf === 0;
  $('unfile').disabled = busy || ns === 0 || !selectedSaves().some((n) => folderOfSave(n));
  $('delete').disabled = busy || ns + nf === 0;
  $('back').disabled = !history.length;
  $('up').disabled = here === ALL || here === UNFILED || here === ROOT;
}

async function run(what, fn) {
  if (busy) return;
  busy = true;
  updateButtons();
  try {
    await fn();
  } catch (err) {
    fail(err);
  } finally {
    busy = false;
    updateButtons();
  }
  void what;
}

async function saveHere() {
  const folder = folderHere();
  const stamp = new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const r = await dialog({
    title: 'Save the game here',
    text: `A new manual save of the game you are in, in ${folder ? `"${folderById(folder)?.name}"` : 'Unfiled'}. The name is Save Manager's own; the game keeps its own name for the save.`,
    input: { value: `Save, ${stamp}`, placeholder: 'A name for this save' },
    buttons: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Save', value: 'save', primary: true },
    ],
  });
  if (!r) return;
  await run('save', async () => {
    status('Saving…');
    const made = await game.save();
    library = await lib.addSave(made.save, r.text, folder);
    await readSaves();
    selected = new Set([`s:${made.save}`]);
    render();
    status(`Saved as "${r.text || made.save}" (${made.save}) in ${made.seconds} s`, 'ok');
  });
}

async function newFolder() {
  const parent = here === ROOT ? null : folderHere();
  const r = await dialog({
    title: 'New folder',
    input: { value: 'New folder', placeholder: 'The folder\'s name' },
    buttons: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Make it', value: 'make', primary: true },
    ],
  });
  if (!r) return;
  await run('folder', async () => {
    const made = await lib.createFolder(r.text, parent);
    library = made.library;
    if (parent) open.add(parent);
    selected = new Set([`f:${made.folder.id}`]);
    render();
    status(`Made the folder "${made.folder.name}"`, 'ok');
  });
}

async function loadSave(name) {
  const s = saves.find((x) => x.name === name);
  if (!s) return;
  if (state.world) {
    const r = await dialog({
      title: 'Load this save?',
      text: `"${titleOf(s)}" (${s.name}, ${timeText(s.time)}).\n\nThe game you are in is left, and what you have not saved is lost.`,
      buttons: [
        { label: 'Cancel', value: null, variant: 'ghost' },
        { label: 'Load', value: 'load', primary: true },
      ],
    });
    if (!r) return;
  } else if (!state.mainMenu) {
    status('The game is loading or between screens: wait a moment', 'bad');
    return;
  }
  await run('load', async () => {
    status(`Loading "${titleOf(s)}"…`);
    const t0 = performance.now();
    const r = await game.load({ save: name });
    const total = ((performance.now() - t0) / 1000).toFixed(1);
    // The time from the press, and the game's own: the rest went to asking the game for its list.
    status(`Loaded "${titleOf(s)}" ${total} s after the press (the game's load ${r.seconds} s)`, 'ok');
  });
}

async function rename() {
  const [f] = selectedFolders();
  const [s] = selectedSaves();
  if (f) {
    const folder = folderById(f);
    const r = await dialog({
      title: 'Rename the folder',
      input: { value: folder?.name ?? '' },
      buttons: [
        { label: 'Cancel', value: null, variant: 'ghost' },
        { label: 'Rename', value: 'ok', primary: true },
      ],
    });
    if (!r) return;
    await run('rename', async () => {
      library = await lib.renameFolder(f, r.text);
      render();
    });
  } else if (s) {
    const save = saves.find((x) => x.name === s);
    const r = await dialog({
      title: 'Rename the save',
      text: `Its name in Save Manager. The game's own name, ${s}, and the save are not changed. Leave it empty to show the game's name again.`,
      input: { value: library.saves[s]?.title ?? (save ? titleOf(save) : '') },
      buttons: [
        { label: 'Cancel', value: null, variant: 'ghost' },
        { label: 'Rename', value: 'ok', primary: true },
      ],
    });
    if (!r) return;
    await run('rename', async () => {
      library = await lib.renameSave(s, r.text);
      render();
    });
  }
}

async function moveTo() {
  const folders = selectedFolders();
  const exclude = new Set(folders);
  const { box, chosen } = folderList(exclude);
  const n = selected.size;
  const r = await dialog({
    title: `Move ${n} item${n === 1 ? '' : 's'} to`,
    list: box,
    buttons: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Move', value: 'move', primary: true },
    ],
  });
  if (!r) return;
  await run('move', () => moveKeys([...selected], chosen.id));
}

async function unfile() {
  await run('unfile', async () => {
    library = await lib.fileSaves(selectedSaves(), null);
    render();
    status('Taken out of their folder: they are in Unfiled', 'ok');
  });
}

async function remove() {
  const names = selectedSaves();
  const folders = selectedFolders();
  const lines = [];
  if (names.length) {
    lines.push(`${names.length} save${names.length === 1 ? '' : 's'} will be deleted from the game. This cannot be undone.`);
  }
  if (folders.length) {
    lines.push(`${folders.length} folder${folders.length === 1 ? '' : 's'} (and any inside) will be deleted from Save Manager. Their saves are kept, in Unfiled.`);
  }
  const list = el('div', 'list');
  for (const n of names) {
    const s = saves.find((x) => x.name === n);
    list.append(el('div', null, `${s ? titleOf(s) : n}  ·  ${n}${s?.time ? `  ·  ${timeText(s.time)}` : ''}`));
  }
  for (const f of folders) list.append(el('div', null, `Folder: ${folderById(f)?.name ?? f}`));
  const r = await dialog({
    title: names.length ? `Delete ${names.length === 1 ? 'this save' : `${names.length} saves`}?` : 'Delete the folder?',
    text: lines.join('\n\n'),
    warn: names.length > 0,
    list,
    buttons: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: names.length ? 'Delete from the game' : 'Delete', value: 'delete', variant: 'danger' },
    ],
  });
  if (!r) return;
  await run('delete', async () => {
    let done = 0;
    for (const n of names) {
      status(`Deleting ${n}…`);
      await game.deleteSave({ save: n });
      done += 1;
    }
    if (names.length) library = await lib.forget(names);
    if (folders.length) library = (await lib.deleteFolders(folders)).library;
    selected.clear();
    await readSaves();
    render();
    status(`Deleted ${[done && `${done} save${done === 1 ? '' : 's'}`, folders.length && `${folders.length} folder${folders.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ')}`, 'ok');
  });
}

// Where the library is kept: a picker of drives and folders, never files.
// Drives as buttons, Documents and the default place as shortcuts, a path to type or paste, Up,
// New folder, and the folders inside the one shown (a click opens one).
async function chooseLibrary() {
  const places = await lib.places();
  const drives = await lib.drives();
  let at = null;
  let hasLibrary = false;
  const box = el('div', 'picker');
  const jump = el('div', 'bar');
  const pathRow = el('div', 'bar');
  const field = document.createElement('rn-input');
  field.setAttribute('placeholder', 'A folder, such as D:\\Backups\\Cyberpunk');
  field.classList.add('grow');
  const upBtn = el('button', 'mini', '▲ Up');
  const newBtn = el('button', 'mini', 'New folder');
  pathRow.append(upBtn, field, newBtn);
  const newRow = el('div', 'bar');
  const newName = document.createElement('rn-input');
  newName.setAttribute('placeholder', 'The new folder\'s name');
  newName.classList.add('grow');
  const makeBtn = el('button', 'mini', 'Make it');
  newRow.append(newName, makeBtn);
  newRow.hidden = true;
  const list = el('div', 'list');
  const note = el('div', 'path');
  box.append(jump, pathRow, newRow, list, note);
  const shortcut = (label, dir, title) => {
    const b = el('button', 'mini', label);
    b.title = title ?? dir;
    b.addEventListener('click', () => show(dir));
    jump.append(b);
  };
  for (const d of drives) shortcut(d.replace(/\\$/, ''), d, `Drive ${d}`);
  shortcut('Documents', places.documents);
  shortcut('Default', places.default, `Save Manager's own data folder: ${places.default}`);
  let parent = null;
  async function show(dir) {
    note.textContent = '';
    try {
      const r = await lib.folders(dir);
      at = r.dir;
      parent = r.parent;
      hasLibrary = r.library;
      field.value = r.dir;
      upBtn.disabled = !r.parent;
      list.textContent = '';
      for (const name of r.folders) {
        const it = el('div', 'it', `📁 ${name}`);
        it.addEventListener('click', () => show(`${r.dir.replace(/[\\/]$/, '')}\\${name}`));
        list.append(it);
      }
      if (!r.folders.length) list.append(el('div', null, 'No folders inside: press New folder, or keep the library right here.'));
      note.textContent = r.library ? 'A Save Manager library is already in this folder: "Use the library there" switches to it.' : `The library would be kept in ${r.dir}`;
    } catch (err) {
      note.textContent = err.message;
    }
  }
  upBtn.addEventListener('click', () => parent && show(parent));
  field.addEventListener('submit', () => show(field.value.trim()));
  newBtn.addEventListener('click', () => {
    newRow.hidden = !newRow.hidden;
    if (!newRow.hidden) {
      newName.value = 'Save Manager';
      setTimeout(() => newName.focus?.(), 30);
    }
  });
  const make = async () => {
    if (!at || !newName.value.trim()) return;
    try {
      const dir = await lib.makeFolder(at, newName.value);
      newRow.hidden = true;
      await show(dir);
    } catch (err) {
      note.textContent = err.message;
    }
  };
  makeBtn.addEventListener('click', make);
  newName.addEventListener('submit', make);
  await show(library.dir === places.default ? places.documents : library.dir);
  const r = await dialog({
    title: 'Where the library is kept',
    text: `Save Manager keeps its folders and names in one file, now in ${library.dir}. Pick another folder for it: another drive, or a synced folder to back it up. The game's saves never move.`,
    list: box,
    buttons: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Back to the default', value: 'default', variant: 'ghost' },
      { label: 'Use the library there', value: 'use', variant: 'ghost' },
      { label: 'Keep it in this folder', value: 'copy', primary: true },
    ],
  });
  if (!r) return;
  if (r.value === 'use' && !hasLibrary) {
    status(`There is no Save Manager library in ${at}`, 'bad');
    return;
  }
  await run('library', async () => {
    library = r.value === 'default' ? await lib.setLibraryDir(null, 'copy') : await lib.setLibraryDir(at, r.value);
    render();
    status(`The library is kept in ${library.dir}`, 'ok');
  });
}

// ---------- the game's saves ----------

async function readSaves() {
  const r = await game.saves();
  saves = r.saves;
}

async function refresh() {
  await run('refresh', async () => {
    status('Reading the game\'s saves…');
    const t0 = performance.now();
    await readSaves();
    library = await lib.library();
    render();
    status(`${saves.length} saves read in ${Math.round(performance.now() - t0)} ms`);
  });
}

// ---------- wiring ----------

$('saveHere').addEventListener('click', saveHere);
$('newFolder').addEventListener('click', newFolder);
$('load').addEventListener('click', () => selectedSaves()[0] && loadSave(selectedSaves()[0]));
$('rename').addEventListener('click', rename);
$('move').addEventListener('click', moveTo);
$('unfile').addEventListener('click', unfile);
$('delete').addEventListener('click', remove);
$('refresh').addEventListener('click', refresh);
$('where').addEventListener('click', chooseLibrary);
$('back').addEventListener('click', () => history.length && go(history.pop(), { back: true }));
$('up').addEventListener('click', () => {
  if (here === ALL || here === UNFILED || here === ROOT) return;
  go(folderById(here)?.parent ?? ROOT);
});
$('search').addEventListener('input', () => render());
$('content').addEventListener('click', () => {
  if (justDragged) return;
  selected.clear();
  markSelection();
  updateButtons();
});
dropTarget($('content'), '*here');

window.addEventListener('keydown', (e) => {
  if ($('modal').classList.contains('on')) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDialog?.();
    }
    return;
  }
  const typing = e.target?.closest?.('rn-input');
  if (typing) return;
  if (e.key === 'Delete' && !$('delete').disabled) remove();
  else if (e.key === 'F2' && !$('rename').disabled) {
    e.preventDefault();
    rename();
  } else if (e.key === 'Enter' && selected.size === 1) openItem([...selected][0]);
  else if (e.key === 'Backspace') $('up').click();
  else if (e.altKey && e.key === 'ArrowLeft') $('back').click();
  else if (e.ctrlKey && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    const { folders, list } = itemsHere();
    selected = new Set([...folders.map((f) => `f:${f.id}`), ...list.map((s) => `s:${s.name}`)]);
    markSelection();
    updateButtons();
  }
});

// The tree's width.
{
  const saved = Number(store.get('tree'));
  if (saved > 140) $('main').style.setProperty('--tree', `${saved}px`);
  let drag = null;
  $('splitter').addEventListener('pointerdown', (ev) => {
    drag = { x: ev.clientX, w: $('tree').getBoundingClientRect().width };
    $('splitter').classList.add('on');
    $('splitter').setPointerCapture(ev.pointerId);
  });
  $('splitter').addEventListener('pointermove', (ev) => {
    if (!drag) return;
    $('main').style.setProperty('--tree', `${Math.max(150, Math.min(window.innerWidth - 400, drag.w + ev.clientX - drag.x))}px`);
  });
  $('splitter').addEventListener('pointerup', () => {
    if (!drag) return;
    drag = null;
    $('splitter').classList.remove('on');
    store.set('tree', Math.round($('tree').getBoundingClientRect().width));
  });
}

async function start() {
  $('viewPick').options = [
    { value: 'icons', label: 'Large icons' },
    { value: 'details', label: 'Details' },
  ];
  $('viewPick').value = view;
  $('viewPick').addEventListener('change', (e) => {
    view = e.detail?.value ?? $('viewPick').value;
    store.set('view', view);
    render();
  });
  try {
    lib = await service.connect('save-manager');
  } catch (err) {
    fail(new Error(`Save Manager's library is not running: ${err.message}`));
    return;
  }
  game.onState((s) => {
    const was = state.world;
    state = s;
    updateButtons();
    if (s.world && !was) refresh();
  });
  lib.$on('changed', async () => {
    library = await lib.library();
    render();
  });
  await refresh();
}

start();
