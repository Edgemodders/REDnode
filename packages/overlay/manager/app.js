// The Mod Manager: every installed package in one table, with search, filters,
// sorting and paging; bulk actions; and the selected package's details. The
// launcher lists only packages pinned to it; this lists them all.
// Uses window.rednode.apps, which the host gives only to the launcher and here.
'use strict';

const $ = (id) => document.getElementById(id);
// Under the admin permission (the Admin Tools pack and other admin packages).
const ADMIN_WARNING =
  'Allow this only for a package you trust: it can end or restart any of your mods, and switch on AI tools you switched off.';
// #22: what one of a package's "calls" needs now, by the host's state for it.
const CALL_STATES = {
  allowed: () => 'A tool that needs your OK: it is refused until you allow it here.',
  on: () => 'Open to every mod now (the Tools Manager). Allowing it here keeps it working if that changes.',
  off: (c) => `Switched off for every mod in the Tools Manager: ${c.providerName} refuses it even when allowed here.`,
  open: () => 'Not a tool: any mod may call it, so it needs no OK.',
  'not-ready': (c) => `${c.providerName} is not running, so whether it needs your OK shows once it starts.`,
  'unknown-function': (c) => `${c.providerName} offers no function "${c.fn}".`,
  missing: (c, target) => `Nothing installed answers ${target}.`,
  unresolved: (c, target) => `Several packages provide "${target}": choose which one answers in its Provides section.`,
};
let PAGE = 14; // rows a page: as many as the table shows without scrolling, measured as the window's size changes

const STATUS = {
  starting: 'STARTING',
  running: 'RUNNING',
  stopped: 'OFF',
  crashed: 'CRASHED',
  'not-responding': 'NOT RESPONDING',
};
const KINDS = [
  ['all', 'All'],
  ['app', 'Apps'],
  ['mod', 'Mods'],
  ['hud', 'HUD'],
];
const STATES = [
  ['all', 'Any'],
  ['on', 'On'],
  ['off', 'Off'],
  ['errors', 'Errors'],
  ['new', 'New'],
];

let items = []; // from the host
const view = { search: '', kind: 'all', state: 'all', sort: 'name', desc: false, page: 0 };
const selected = new Set(); // ids ticked for bulk actions
let current = null; // the id shown in the details
const freshThisVisit = new Set(); // new when the Mod Manager listed them; the badge stays until it closes

function cleanError(err) {
  return String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
async function act(name, fn) {
  try {
    await fn();
  } catch (err) {
    RednodeUI.notify(cleanError(err), { type: 'error', title: name });
  }
  refresh();
}
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
function button(label, onClick, variant = 'ghost') {
  const b = document.createElement('rn-button');
  b.textContent = label;
  if (variant) b.setAttribute('variant', variant);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}
// A control an assistant's window_input may use only in a test session with the box named (0.106.0):
// "mods" (Change mods and settings), "code" (Run code), or "player" for the player's alone.
function guard(el, need) {
  el.setAttribute('data-rn-guard', need);
  return el;
}

function toggle(label, checked, onChange, disabled = false) {
  const t = document.createElement('rn-toggle');
  t.setAttribute('label', label);
  if (checked) t.setAttribute('checked', '');
  if (disabled) t.setAttribute('disabled', '');
  t.addEventListener('change', (e) => onChange(e.detail.checked));
  return t;
}

// ---------- what a package is ----------

const kindOf = (i) => (i.kind === 'hud' ? 'hud' : i.mod && !i.app ? 'mod' : 'app');
const kindLabel = (i) => (i.app && i.mod ? 'App + mod' : i.mod ? 'Node mod' : i.kind === 'hud' ? 'HUD widget' : 'App');
function statusOf(i) {
  if (i.placeholder) return 'none';
  if (i.mod) return i.mod.status;
  return i.open ? 'open' : 'off';
}
const statusLabel = (i) => (i.placeholder ? 'NOT INSTALLED' : i.mod ? STATUS[i.mod.status] ?? i.mod.status.toUpperCase() : i.open ? 'OPEN' : 'OFF');
// REDagent: Get REDagent while it is missing (its own "not installed" row, and the rows of
// packages that ask it), or where it runs from, with Update and Remove for REDnode's own copy.
const isAgentName = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, '') === 'redagent';
const kb = (bytes) => Math.max(1, Math.round(bytes / 1024));
function agentBlock(i) {
  const a = i.agent;
  const parts = [];
  const getButton = (label) => guard(button(label, () => act('REDagent', () => window.rednode.apps.getAgent()), null), 'mods');
  if (a.job && !a.job.error) {
    parts.push(el('div', 'perm', a.job.step));
    return parts;
  }
  if (a.job?.error) parts.push(el('div', 'perm err', `Could not get REDagent: ${a.job.error}`));
  if (!a.installed) {
    const what = a.latest ? `REDagent ${a.latest.version} (${kb(a.latest.size)} KB)` : 'the newest REDagent';
    parts.push(el('div', 'perm err', 'REDagent is not installed.'));
    parts.push(
      el(
        'div',
        'perm dim',
        `Get REDagent downloads ${what} from GitHub into REDnode's own folder, outside the game. At its first start REDagent offers to fetch Anthropic's Agent SDK (about 140 MB), and it needs your own Anthropic API key.`,
      ),
    );
    parts.push(el('div', 'row', undefined));
    parts.at(-1).append(getButton(a.job?.error ? 'Try again' : 'Get REDagent'));
    return parts;
  }
  parts.push(el('div', 'perm dim', `REDagent ${a.version ?? ''} from ${a.own ? "REDnode's own folder" : a.dir}`));
  if (a.hidden) parts.push(el('div', 'perm dim', "The copy REDnode installed waits behind this one; this one wins."));
  const row = el('div', 'row');
  if (a.update) {
    row.append(el('span', 'dim', `REDagent ${a.update} is out.`));
    row.append(getButton(`Update REDagent to ${a.update}`));
  }
  if (a.own && i.id === 'redagent') {
    row.append(guard(button('Remove', () => act('REDagent', () => window.rednode.apps.removeAgent()), 'ghost'), 'mods'));
  }
  if (row.childNodes.length) parts.push(row);
  return parts;
}
// REDbridge (W3): where it is, or a button that gets it, with the download's progress.
// Shown under the package's "requires" when it names REDbridge, else under its bridge permission.
const isBridgeName = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, '') === 'redbridge';
const mb = (bytes) => Math.round(bytes / 1048576);
function bridgeBlock(i) {
  const b = i.bridge;
  const parts = [];
  const getButton = (label) => guard(button(label, () => act('REDbridge', () => window.rednode.apps.getBridge()), null), 'mods');
  if (b.job && !b.job.error) {
    parts.push(el('div', 'perm', b.job.step));
    if (b.job.total) {
      const bar = document.createElement('rn-progress');
      bar.setAttribute('max', String(b.job.total));
      bar.setAttribute('value', String(b.job.received ?? 0));
      bar.setAttribute('label', `${mb(b.job.received ?? 0)} of ${mb(b.job.total)} MB`);
      parts.push(bar);
    }
    return parts;
  }
  if (b.job?.error) parts.push(el('div', 'perm err', `Could not get REDbridge: ${b.job.error}`));
  if (!b.found) {
    const what = b.latest ? `REDbridge ${b.latest.version} (${mb(b.latest.size)} MB)` : 'the newest REDbridge (about 60 MB)';
    parts.push(el('div', 'perm err', 'REDbridge is not installed.'));
    parts.push(el('div', 'perm dim', `Get REDbridge downloads ${what} from GitHub, and the .NET 10 runtime if it is missing. For this Windows user only; no admin rights.`));
    parts.push(el('div', 'row', undefined));
    parts.at(-1).append(getButton(b.job?.error ? 'Try again' : 'Get REDbridge'));
    return parts;
  }
  parts.push(el('div', 'perm dim', `REDbridge ${b.version ?? ''} from ${b.source}${b.running ? ', running' : ''}`));
  if (b.next) parts.push(el('div', 'perm dim', `REDbridge ${b.next.version} from ${b.next.source} is ready: it takes over once the running one finishes its calls.`));
  if (!b.dotnet) {
    parts.push(el('div', 'perm err', 'It needs the .NET 10 runtime, which this PC does not have.'));
    parts.push(el('div', 'perm dim', 'Get REDbridge installs it for this Windows user, with the installer from Microsoft; no admin rights.'));
    parts.push(el('div', 'row', undefined));
    parts.at(-1).append(getButton(b.job?.error ? 'Try again' : 'Get REDbridge'));
  } else if (b.update) {
    const row = el('div', 'row');
    row.append(el('span', 'dim', `REDbridge ${b.update} is out.`));
    row.append(getButton(`Update REDbridge to ${b.update}`));
    parts.push(row);
  }
  return parts;
}

// What a package's "requires" asks for and the game does not have.
const missingOf = (i) => (i.requires ?? []).filter((r) => !r.ok);
const wantsText = (r) => `${r.name}${r.wants && r.wants !== '*' ? ` ${r.wants}` : ''}`;
// Spaces (O11): shown only once the player has made a second one.
let spaceState = { names: ['Main'], current: 'Main' };
const manySpaces = () => spaceState.names.length > 1;
const spaceLabel = (i) => (i.tool || i.space === '*' ? 'All' : i.space === 'mixed' ? 'Mixed' : i.space ?? '-');

const hasError = (i) =>
  missingOf(i).length > 0 || (!!i.mod && (i.mod.status === 'crashed' || i.mod.status === 'not-responding' || !!i.mod.error));
const processOf = (i) => (!i.mod ? '' : i.mod.shared && i.mod.canShare ? 'shared' : 'own');

const COLUMNS = [
  { key: 'select', label: '', nosort: true },
  { key: 'launcher', label: 'L', title: 'Pinned to the launcher' },
  { key: 'hud', label: 'H', title: 'Pinned to the HUD: stays on screen during gameplay' },
  { key: 'name', label: 'Name' },
  { key: 'kind', label: 'Kind' },
  { key: 'status', label: 'Status' },
  { key: 'space', label: 'Space', title: 'The space its windows show in', spaces: true },
  { key: 'memory', label: 'Mem' },
  { key: 'version', label: 'Version' },
  { key: 'author', label: 'Author' },
];
const SORT = {
  launcher: (i) => (i.inLauncher ? 0 : 1),
  hud: (i) => (i.onHud ? 0 : 1),
  name: (i) => i.name.toLowerCase(),
  kind: (i) => kindLabel(i),
  status: (i) => statusLabel(i),
  space: (i) => spaceLabel(i),
  memory: (i) => -(i.mod?.memoryMB ?? 0),
  process: (i) => processOf(i),
  version: (i) => i.version ?? '',
  author: (i) => (i.author ?? '').toLowerCase(),
};

// ---------- filters ----------

function chips(container, options, key) {
  container.replaceChildren(
    ...options.map(([value, label]) => {
      const c = el('button', `chip${view[key] === value ? ' on' : ''}`, label);
      c.addEventListener('click', () => {
        view[key] = value;
        view.page = 0;
        render();
      });
      return c;
    }),
  );
}

// How strongly a package matches the search, strongest first: its name starts with it, a word
// of its name does, its name holds it, then its id, author and description. Null: no match.
function strengthOf(i, q) {
  const name = (i.name ?? '').toLowerCase();
  if (name.startsWith(q)) return 0;
  if (name.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 1;
  if (name.includes(q)) return 2;
  if ((i.id ?? '').toLowerCase().includes(q)) return 3;
  if ((i.author ?? '').toLowerCase().includes(q)) return 4;
  if ((i.description ?? '').toLowerCase().includes(q)) return 5;
  return null;
}

function matches(i) {
  const q = view.search.trim().toLowerCase();
  if (q && strengthOf(i, q) === null) return false;
  if (view.kind !== 'all' && kindOf(i) !== view.kind) return false;
  if (view.state === 'on' && !i.open) return false;
  if (view.state === 'off' && i.open) return false;
  if (view.state === 'errors' && !hasError(i)) return false;
  if (view.state === 'new' && !freshThisVisit.has(i.id)) return false;
  return true;
}

// ---------- the table ----------

// Column widths; the name takes the rest. The Space column shows only with a second space.
// The player's own widths, set by dragging a column's edge, are kept in this page's storage.
const WIDTHS = { select: 28, launcher: 30, hud: 30, kind: 88, status: 96, space: 72, memory: 58, version: 60, author: 96 };
const columns = () => COLUMNS.filter((c) => !c.spaces || manySpaces());
const STORE = 'rn-modmanager:';
function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(STORE + key)) ?? fallback;
  } catch {
    return fallback; // storage is a convenience
  }
}
function save(key, value) {
  try {
    localStorage.setItem(STORE + key, JSON.stringify(value));
  } catch {
    // storage is a convenience
  }
}
const userWidths = load('widths', {});
let colDrag = null; // a column edge being dragged: the head is not rebuilt meanwhile
let colDragEnded = 0; // the release after a drag must not sort the column
const MIN_COL = 28;
const MIN_NAME = 120;

function widthOf(key) {
  if (key === 'name') return null;
  const narrow = manySpaces() ? { kind: 78, author: 70 } : {};
  return userWidths[key] ?? narrow[key] ?? WIDTHS[key];
}

// Dragging the edge between two columns moves it: the column on the right gives or takes
// the room, or Name, which takes whatever the others leave.
function startColDrag(e, index) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const cols = columns();
  const ths = [...$('head').children];
  const widths = ths.map((th) => th.getBoundingClientRect().width);
  const nameAt = cols.findIndex((c) => c.key === 'name');
  colDrag = { x: e.clientX, left: cols[index].key, right: cols[index + 1].key, widths, nameW: widths[nameAt], index, handle: e.currentTarget };
  colDrag.handle.classList.add('on');
  document.querySelector('table').classList.add('resizing');
}
function moveColDrag(e) {
  const d = colDrag;
  if (!d) return;
  const wl = d.widths[d.index];
  const wr = d.widths[d.index + 1];
  let dx = e.clientX - d.x;
  if (d.left === 'name') dx = Math.max(MIN_NAME - d.nameW, Math.min(wr - MIN_COL, dx));
  else if (d.right === 'name') dx = Math.max(MIN_COL - wl, Math.min(d.nameW - MIN_NAME, dx));
  else dx = Math.max(MIN_COL - wl, Math.min(wr - MIN_COL, dx));
  if (d.left !== 'name') userWidths[d.left] = Math.round(wl + dx);
  if (d.right !== 'name') userWidths[d.right] = Math.round(wr - dx);
  const cols = $('cols').children;
  columns().forEach((c, i) => {
    const w = widthOf(c.key);
    if (w) cols[i].style.width = `${w}px`;
  });
  fitTable();
}
// Name keeps its smallest width: a narrow window scrolls the table sideways instead.
function fitTable() {
  const fixed = columns().reduce((sum, c) => sum + (widthOf(c.key) ?? 0), 0);
  document.querySelector('table').style.minWidth = `${fixed + MIN_NAME}px`;
}
function endColDrag() {
  if (!colDrag) return;
  colDrag.handle.classList.remove('on');
  document.querySelector('table').classList.remove('resizing');
  colDrag = null;
  colDragEnded = Date.now();
  save('widths', userWidths);
  render();
}
window.addEventListener('pointermove', moveColDrag);
window.addEventListener('pointerup', endColDrag);

function renderHead() {
  $('cols').replaceChildren(
    ...columns().map((c) => {
      const col = document.createElement('col');
      const w = widthOf(c.key);
      if (w) col.style.width = `${w}px`;
      return col;
    }),
  );
  fitTable();
  const list = columns();
  const nameAt = list.findIndex((c) => c.key === 'name');
  $('head').replaceChildren(
    ...list.map((c, index) => {
      const th = el('th', c.nosort ? 'nosort' : view.sort === c.key ? 'sorted' : '', c.label);
      if (c.title) th.title = c.title;
      if (c.key === view.sort) th.textContent += view.desc ? ' ▼' : ' ▲';
      if (index >= nameAt && index < list.length - 1) {
        const grip = el('span', 'col-resize');
        grip.title = 'Drag to resize';
        grip.addEventListener('pointerdown', (e) => startColDrag(e, index));
        grip.addEventListener('click', (e) => e.stopPropagation());
        th.append(grip);
      }
      if (c.key === 'select') {
        const all = document.createElement('input');
        all.type = 'checkbox';
        const shown = pageItems();
        all.checked = shown.length > 0 && shown.every((i) => selected.has(i.id));
        all.addEventListener('change', () => {
          for (const i of shown) all.checked ? selected.add(i.id) : selected.delete(i.id);
          render();
        });
        th.append(all);
      } else if (!c.nosort) {
        th.addEventListener('click', () => {
          if (Date.now() - colDragEnded < 300) return;
          view.desc = view.sort === c.key ? !view.desc : false;
          view.sort = c.key;
          render();
        });
      }
      return th;
    }),
  );
}

// While a search is typed, the stronger matches come first; the column's sort orders each group.
function filtered() {
  const list = items.filter(matches);
  const key = SORT[view.sort] ?? SORT.name;
  const q = view.search.trim().toLowerCase();
  const strength = new Map(q ? list.map((i) => [i.id, strengthOf(i, q)]) : []);
  list.sort((a, b) => {
    if (q && strength.get(a.id) !== strength.get(b.id)) return strength.get(a.id) - strength.get(b.id);
    const x = key(a);
    const y = key(b);
    const r = x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name);
    return view.desc ? -r : r;
  });
  return list;
}
function pageItems() {
  const list = filtered();
  view.page = Math.min(view.page, Math.max(0, Math.ceil(list.length / PAGE) - 1));
  return list.slice(view.page * PAGE, view.page * PAGE + PAGE);
}

function pinButton(i, where) {
  const on = where === 'launcher' ? i.inLauncher : i.onHud;
  const b = el('button', `pin${on ? ' on' : ''}`, where === 'launcher' ? 'L' : 'H');
  if (i.placeholder) {
    b.disabled = true;
    b.title = 'Not installed: Get REDagent in its details';
    return b;
  }
  const fixed = where === 'launcher' ? i.builtin : i.kind === 'hud';
  b.disabled = fixed;
  b.title = fixed
    ? where === 'launcher'
      ? 'Built into REDnode: always in the launcher'
      : 'A HUD widget is always on the HUD'
    : `${on ? 'Unpin from' : 'Pin to'} the ${where === 'launcher' ? 'launcher' : 'HUD'}`;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    act(i.name, () => window.rednode.apps.pin(i.id, where, !on));
  });
  return guard(b, 'mods');
}

function renderRows() {
  const shown = pageItems();
  const total = filtered().length;
  $('rows').replaceChildren(
    ...shown.map((i) => {
      const tr = el('tr', i.id === current ? 'selected' : '');
      tr.addEventListener('click', () => {
        current = i.id;
        render();
      });
      const tick = document.createElement('input');
      tick.type = 'checkbox';
      // REDagent's "not installed" row takes no bulk action.
      if (i.placeholder) {
        tr.classList.add('placeholder');
        tick.disabled = true;
      }
      tick.checked = selected.has(i.id);
      tick.addEventListener('click', (e) => e.stopPropagation());
      tick.addEventListener('change', () => {
        tick.checked ? selected.add(i.id) : selected.delete(i.id);
        render();
      });
      const name = el('td', 'name');
      name.append(el('b', '', i.name));
      if (freshThisVisit.has(i.id)) name.append(el('span', 'new', 'NEW'));
      if (i.dev) name.append(el('span', 'dev', 'DEV'));
      const missing = missingOf(i);
      if (missing.length) name.append(el('span', 'needs', 'NEEDS'));
      name.title = `${i.name} (${i.id})${i.dev ? `
Development copy, from ${i.dir}` : ''}${missing.length ? `
Needs ${missing.map(wantsText).join(', ')}` : ''}`;
      const cells = [
        [tick],
        [pinButton(i, 'launcher')],
        [pinButton(i, 'hud')],
        name,
        el('td', 'dim', kindLabel(i)),
        (() => {
          const td = el('td', `mono st-${statusOf(i)}`, statusLabel(i));
          if (i.placeholder) td.title = 'Not installed: Get REDagent in its details';
          return td;
        })(),
        ...(manySpaces() ? [el('td', 'dim', spaceLabel(i))] : []),
        el('td', 'mono dim', i.mod?.memoryMB ? `${i.mod.memoryMB} MB` : ''),
        el('td', 'mono dim', i.version ?? ''),
        el('td', 'dim', i.builtin ? 'REDnode' : i.author ?? ''),
      ];
      for (const c of cells) {
        if (Array.isArray(c)) {
          const td = el('td');
          td.append(...c);
          tr.append(td);
        } else tr.append(c);
      }
      return tr;
    }),
  );
  $('empty').hidden = shown.length > 0;
  const from = total ? view.page * PAGE + 1 : 0;
  $('range').textContent = `${from}-${view.page * PAGE + shown.length} of ${total}`;
  $('prev').toggleAttribute('disabled', view.page === 0);
  $('next').toggleAttribute('disabled', (view.page + 1) * PAGE >= total);
}

// ---------- bulk actions ----------

function renderBulk() {
  for (const id of [...selected]) if (!items.some((i) => i.id === id)) selected.delete(id);
  $('bulk').hidden = !selected.size;
  $('bulk-count').textContent = `${selected.size} selected:`;
}

const BULK = {
  on: (i) => !i.pinned && window.rednode.apps.setOpen(i.id, true),
  off: (i) => !i.pinned && !i.manager && window.rednode.apps.setOpen(i.id, false),
  launcher: (i) => !i.builtin && window.rednode.apps.pin(i.id, 'launcher', true),
  unlauncher: (i) => !i.builtin && window.rednode.apps.pin(i.id, 'launcher', false),
  hud: (i) => i.kind !== 'hud' && window.rednode.apps.pin(i.id, 'hud', true),
  unhud: (i) => i.kind !== 'hud' && window.rednode.apps.pin(i.id, 'hud', false),
  shared: (i) => i.mod?.canShare && window.rednode.apps.setShared(i.id, true),
  own: (i) => i.mod && window.rednode.apps.setShared(i.id, false),
};
for (const b of document.querySelectorAll('[data-bulk]')) {
  b.addEventListener('click', () => {
    const what = b.dataset.bulk;
    if (what === 'clear') {
      selected.clear();
      render();
      return;
    }
    act('Mod Manager', async () => {
      for (const i of items.filter((x) => selected.has(x.id) && !x.placeholder)) await BULK[what](i);
    });
  });
}

// ---------- details ----------

function shortError(text) {
  const [message, ...stack] = text.split('\n');
  const at = stack.find((l) => /^\s*at /.test(l));
  const where = at && /([^/\\(]+:\d+):\d+\)?\s*$/.exec(at);
  return where ? `${message}\n  at ${where[1]}` : message;
}

function renderDetails() {
  const box = $('details');
  const i = items.find((x) => x.id === current);
  if (!i) {
    box.replaceChildren(el('div', 'dim', 'Select a package to see its details.'));
    return;
  }
  const parts = [];
  parts.push(el('h2', '', i.name));
  if (i.placeholder) {
    // REDagent, not installed: what it is, and Get REDagent.
    parts.push(el('div', 'meta', ['App', i.version && `v${i.version} on GitHub`, i.author, 'not installed'].filter(Boolean).join(' · ')));
    if (i.description) parts.push(el('div', 'desc', i.description));
    parts.push(el('div', 'section', 'Install'));
    parts.push(...agentBlock(i));
    box.replaceChildren(...parts);
    return;
  }
  parts.push(el('div', 'meta', [kindLabel(i), i.version && `v${i.version}`, i.builtin ? 'built into REDnode' : i.author, i.id].filter(Boolean).join(' · ')));
  if (i.description) parts.push(el('div', 'desc', i.description));
  // REDagent's own row: where it runs from, Update and Remove for REDnode's copy.
  if (i.id === 'redagent' && i.agent) parts.push(...agentBlock(i));
  // Where it runs from: a development folder (#16), and any copy it hides.
  if (i.dev) parts.push(el('div', 'perm dim', `Development copy, from ${i.dir}`));
  for (const dir of i.hiddenCopies ?? []) parts.push(el('div', 'perm dim', `Hidden while this copy runs: ${dir}`));
  // Edit: an installed editor (one that provides "mod-editor", such as Mod Editor for REDnode) opens it.
  if (i.editWith) {
    const row = el('div', 'row');
    const b = button('Edit', () => act(i.name, () => window.rednode.apps.edit(i.id)));
    b.title = `Open ${i.name} in ${i.editWith}`;
    row.append(b, el('span', 'dim', `in ${i.editWith}`));
    parts.push(row);
  }

  parts.push(el('div', 'section', 'Switches'));
  if (!i.manager) parts.push(toggle(i.app ? 'Open' : 'Running', i.open, (on) => act(i.name, () => window.rednode.apps.setOpen(i.id, on))));
  parts.push(
    toggle('Pin to launcher', i.inLauncher, (on) => act(i.name, () => window.rednode.apps.pin(i.id, 'launcher', on)), i.builtin),
  );
  parts.push(
    toggle('Pin to HUD', i.onHud, (on) => act(i.name, () => window.rednode.apps.pin(i.id, 'hud', on)), i.kind === 'hud'),
  );
  if (manySpaces() && !i.builtin) {
    // The whole package to a space, or to every space; a window's own title bar can still choose.
    // A tool window (the front permission) shows in every space, so its buttons are off.
    const row = el('div', 'row spaces-row');
    row.append(el('span', 'dim', 'Space'));
    for (const [value, label] of [...spaceState.names.map((n) => [n, n]), ['*', 'All']]) {
      const b = button(label, () => act(i.name, () => window.rednode.apps.spaces('move', i.id, value)), (i.tool ? value === '*' : i.space === value) ? null : 'ghost');
      if (i.tool) b.setAttribute('disabled', '');
      row.append(b);
    }
    parts.push(row);
    if (i.tool) parts.push(el('p', 'dim', 'A tool window: it stays above other windows (the front permission) and shows in every space.'));
  }
  if (i.canKey && (i.app || i.mod)) {
    // Its key: shows only this app with the cursor, and hides it again (the title bar's Key binding).
    const row = el('div', 'row');
    row.append(el('span', 'dim', 'Key'));
    row.append(el('span', 'mono', i.appKey ?? 'none'));
    row.append(button(i.appKey ? 'Change' : 'Set a key', () => act(i.name, () => window.rednode.apps.appKey(i.id, 'ask'))));
    if (i.appKey) row.append(button('Remove', () => act(i.name, () => window.rednode.apps.appKey(i.id, 'clear')), 'ghost'));
    parts.push(row);
  }
  if (i.hotkeys?.length) {
    // Its own keys (#77, ui.hotkey): heard while the player plays with the overlay closed.
    parts.push(el('p', 'dim', `Keys ${i.name} listens for while you play (the overlay closed):`));
    for (const k of i.hotkeys) {
      const row = el('div', 'row');
      row.append(el('span', 'dim', k.name));
      row.append(el('span', 'mono', k.key ?? 'none'));
      row.append(button(k.key ? 'Change' : 'Set a key', () => act(i.name, () => window.rednode.apps.hotkey(i.id, k.hotkey, 'ask'))));
      if (k.key) row.append(button('Remove', () => act(i.name, () => window.rednode.apps.hotkey(i.id, k.hotkey, 'clear')), 'ghost'));
      if (k.mine && k.hasDefault) row.append(button('Default', () => act(i.name, () => window.rednode.apps.hotkey(i.id, k.hotkey, 'default')), 'ghost'));
      parts.push(row);
      const said = [k.problem, ...(k.key ? k.notes : []), k.keep ? 'The game does not get this key.' : null].filter(Boolean);
      if (said.length) parts.push(el('p', 'dim', said.join(' ')));
    }
  }
  if (i.mod) {
    parts.push(
      // A mod being debugged runs alone, so the switch waits until Debug is off.
      toggle('Shared process', i.mod.shared && i.mod.canShare, (on) => act(i.name, () => window.rednode.apps.setShared(i.id, on)), !i.mod.canShare || i.mod.debug),
    );
    const row = el('div', 'row');
    row.append(el('span', `mono st-${i.mod.status}`, `${statusLabel(i)} · ${processOf(i)} process${i.mod.memoryMB ? ` · ${i.mod.memoryMB} MB` : ''}`));
    if (i.open) row.append(button('Restart', () => act(i.name, () => window.rednode.apps.restart(i.id))));
    parts.push(row);
    // Node's inspector: the mod restarts alone, with an address VS Code or REDcode can attach to.
    parts.push(guard(toggle('Debug (Node inspector)', i.mod.debug, (on) => act(i.name, () => window.rednode.apps.setDebug(i.id, on))), 'code'));
    if (i.mod.debug && i.mod.inspector) {
      const addr = guard(el('div', 'row'), 'code');
      addr.append(el('span', 'mono dim', i.mod.inspector));
      addr.append(button('Copy', () => act(i.name, () => window.rednode.apps.copyInspector(i.id))));
      parts.push(addr);
      const open = guard(el('div', 'row'), 'code');
      open.append(el('span', 'dim', 'Node debugger'));
      open.append(button('In the game', () => act(i.name, () => window.rednode.apps.inspectMod(i.id, 'overlay'))));
      open.append(button('On the desktop', () => act(i.name, () => window.rednode.apps.inspectMod(i.id, 'desktop'))));
      parts.push(open);
    } else if (i.mod.debug) {
      parts.push(el('div', 'dim', i.open ? 'Waiting for the inspector...' : 'The inspector starts when the mod runs.'));
    }
  }
  if (i.hasWindow) {
    // Chromium's DevTools for its window's page: in the game, or on the desktop (Alt+Tab).
    const row = guard(el('div', 'row'), 'code');
    row.append(el('span', 'dim', 'Window debugger'));
    row.append(button('In the game', () => act(i.name, () => window.rednode.apps.inspect(i.id, 'overlay'))));
    row.append(button('On the desktop', () => act(i.name, () => window.rednode.apps.inspect(i.id, 'desktop'))));
    parts.push(row);
  }
  for (const win of i.closedWindows ?? []) {
    const row = el('div', 'row');
    row.append(el('span', 'dim', i.closedWindows.length > 1 ? `Window "${win}" closed` : 'Window closed'));
    row.append(button('Show', () => act(i.name, () => window.rednode.apps.showWindow(i.id, win))));
    parts.push(row);
  }

  if (i.requires?.length) {
    // The package's "requires", checked against the game folder.
    parts.push(el('div', 'section', 'Requires'));
    for (const r of i.requires) {
      const line = el('div', `req ${r.ok ? 'ok' : 'missing'}`);
      line.append(el('span', 'mark', r.ok ? '✓' : '✕'));
      line.append(el('span', '', wantsText(r)));
      const detail = r.ok ? (r.found ? `${r.found} installed` : r.note || 'installed') : r.note;
      line.append(el('span', 'dim', ` · ${detail}`));
      parts.push(line);
      if (isBridgeName(r.name) && i.bridge) parts.push(...bridgeBlock(i));
      if (isAgentName(r.name) && i.agent && !i.agent.installed) parts.push(...agentBlock(i));
    }
  }
  if (i.service) {
    // Its service (SV1, SV2): the functions other packages may call, as its JSDoc describes them.
    parts.push(el('div', 'section', 'Service'));
    if (!i.service.ready) parts.push(el('div', 'dim', i.open ? 'Starting...' : 'Offered while it runs'));
    for (const f of i.service.functions) {
      const line = el('div', 'fn');
      const sig = f.params.map((p) => (p.optional ? `[${p.name}]` : p.name)).join(', ');
      line.append(el('span', 'fname', `${f.name}(${sig})`));
      if (f.tool) line.append(el('span', 'badge', f.readonly ? 'TOOL · READS' : 'TOOL'));
      if (f.deprecated) line.append(el('span', 'badge old', 'OLD'));
      if (f.description) line.append(el('div', 'dim', f.description));
      else if (!f.checked) line.append(el('div', 'dim', 'No JSDoc: calls are not checked'));
      line.title = f.params.map((p) => `${p.name}: ${p.type}${p.description ? ` - ${p.description}` : ''}`).join('\n') + (f.returns ? `\nreturns ${f.returns}` : '');
      parts.push(line);
    }
    if (i.service.events?.length) parts.push(el('div', 'dim', `Events: ${i.service.events.join(', ')}`));
  }
  if (i.roles?.length) {
    // Its roles (#20): other packages reach it with use("<role>"). With more than one
    // provider of a role, the player picks the one that answers.
    parts.push(el('div', 'section', 'Provides'));
    for (const r of i.roles) {
      const row = el('div', 'row');
      row.append(el('span', 'mono', r.role));
      if (!r.others.length) row.append(el('span', 'dim', 'answers use() calls for it'));
      else if (r.answers) row.append(el('span', 'badge', 'IN USE'));
      // Who answers agent.ask hears every mod's question: the player's choice alone (0.106.0).
      else row.append(guard(button('Use this one', () => act(i.name, () => window.rednode.apps.role(r.role, i.id))), r.role === 'agent' ? 'player' : 'mods'));
      parts.push(row);
      if (r.others.length) {
        const note = r.answers ? `Answers it; also provided by ${r.others.join(', ')}` : `Also provided by ${r.others.join(', ')}`;
        parts.push(el('div', 'dim', r.answers || r.chosen ? note : `${note}. Choose which one answers.`));
      }
    }
  }
  // #22: the other packages' tools it calls (its manifest's "calls"), each allowed or not by the player.
  if (i.calls?.length) {
    parts.push(el('div', 'section', 'Calls'));
    for (const c of i.calls) {
      const target = c.name.slice(0, c.name.lastIndexOf('.'));
      parts.push(el('div', 'perm', `Calls ${c.providerName ?? target}'s ${c.fn}${c.providerName && c.provider !== target ? ` (as ${c.name})` : ''}`));
      parts.push(el('div', c.state === 'off' ? 'perm warn' : 'dim', CALL_STATES[c.state]?.(c, target) ?? c.state));
      parts.push(guard(toggle('Allowed', c.granted, (on) => act(i.name, () => window.rednode.apps.grant(i.id, `call:${c.name}`, on))), 'mods'));
    }
  }
  const bridgeInRequires = (i.requires ?? []).some((r) => isBridgeName(r.name));
  const agentInRequires = (i.requires ?? []).some((r) => isAgentName(r.name));
  if (i.permissions?.length) {
    parts.push(el('div', 'section', 'Permissions'));
    for (const p of i.permissions) {
      parts.push(el('div', 'perm', `Asks for ${p.what}`));
      if (p.name === 'admin') parts.push(el('div', 'perm warn', ADMIN_WARNING));
      // REDbridge is not part of REDnode: where it was found, or a button that gets it.
      if (p.name === 'bridge' && i.bridge && !bridgeInRequires) parts.push(...bridgeBlock(i));
      // The agent permission asks REDagent: Get REDagent while it is missing.
      if (p.name === 'agent' && i.agent && !i.agent.installed && !agentInRequires) parts.push(...agentBlock(i));
      parts.push(guard(toggle('Allowed', p.granted, (on) => act(i.name, () => window.rednode.apps.grant(i.id, p.name, on))), p.need ?? 'player'));
    }
  }
  if (i.mod?.error) {
    parts.push(el('div', 'section', 'Last error'));
    parts.push(el('div', 'err', shortError(i.mod.error)));
  }
  if (i.mod?.log?.length) {
    parts.push(el('div', 'section', 'Last lines'));
    parts.push(el('div', 'log', i.mod.log.join('\n')));
  }
  box.replaceChildren(...parts);
}

// ---------- refresh ----------

function render() {
  chips($('kinds'), KINDS, 'kind');
  chips($('states'), STATES, 'state');
  if (!colDrag) renderHead();
  renderRows();
  renderBulk();
  renderDetails();
  const on = items.filter((i) => i.open).length;
  const errors = items.filter(hasError).length;
  $('summary').textContent = `${items.length} PACKAGES · ${on} ON${errors ? ` · ${errors} WITH ERRORS` : ''}`;
}

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    items = await window.rednode.apps.list();
    spaceState = (await window.rednode.state()).spaces ?? spaceState;
    const fresh = items.filter((i) => i.isNew).map((i) => i.id);
    for (const id of fresh) freshThisVisit.add(id);
    if (fresh.length) await window.rednode.apps.seen(fresh); // listed here: no longer "new" in the launcher
    if (current && !items.some((i) => i.id === current)) current = null;
    render();
    measurePage(); // the rows' real height is known now
  } catch (err) {
    RednodeUI.notify(cleanError(err), { type: 'error', title: 'Mod Manager' });
  } finally {
    refreshing = false;
  }
}

// Read from the field itself: the native input event also bubbles out of rn-input, without a detail.
$('search').addEventListener('input', () => {
  view.search = $('search').value ?? '';
  view.page = 0;
  render();
});
$('prev').addEventListener('click', () => {
  view.page = Math.max(0, view.page - 1);
  render();
});
$('next').addEventListener('click', () => {
  view.page += 1;
  render();
});

// Rows a page follow the table's height, which follows the window's.
function measurePage() {
  const wrap = document.querySelector('.table-wrap');
  const head = $('head').getBoundingClientRect().height || 26;
  const row = $('rows').firstElementChild?.getBoundingClientRect().height || 31;
  const rows = Math.max(3, Math.floor((wrap.clientHeight - head) / row));
  if (rows !== PAGE) {
    // Keep the first row shown on the new page.
    const first = view.page * PAGE;
    PAGE = rows;
    view.page = Math.floor(first / PAGE);
    if (items.length) render();
  }
}
// On the next frame: measuring changes the rows, and a change inside the observer's own
// callback logs a "ResizeObserver loop" error on every resize.
new ResizeObserver(() => requestAnimationFrame(measurePage)).observe(document.querySelector('.table-wrap'));

// The details drawer: shut to the right or open, kept for the next visit.
function showDetails(open) {
  $('details-tab').closest('.main').classList.toggle('shut', !open);
  $('details-tab').textContent = open ? '›' : '‹';
  $('details-tab').title = open ? 'Hide the details' : 'Show the details';
  $('details-tab').setAttribute('aria-expanded', String(open));
  $('details-tab').setAttribute('aria-label', open ? 'Hide the details' : 'Show the details');
  save('details', open);
}
$('details-tab').addEventListener('click', () => showDetails($('details-tab').getAttribute('aria-expanded') !== 'true'));
showDetails(load('details', true) !== false);

// The drawer's width: its left edge is dragged, kept for the next visit; a double-click puts
// back the default. The table keeps room for its name column and a few others.
const DRAWER_DEFAULT = 300;
const DRAWER_MIN = 220;
function setDrawer(width, keep = true) {
  const main = $('drawer').closest('.main');
  const most = Math.max(DRAWER_MIN, main.getBoundingClientRect().width - 420);
  const w = Math.round(Math.max(DRAWER_MIN, Math.min(most, width)));
  main.style.setProperty('--drawer-w', `${w}px`);
  if (keep) save('drawerWidth', w);
  return w;
}
let drawerDrag = null;
$('drawer-split').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  drawerDrag = { x: e.clientX, width: $('drawer').getBoundingClientRect().width };
  $('drawer-split').classList.add('on');
  $('drawer').closest('.main').classList.add('sizing');
});
window.addEventListener('pointermove', (e) => {
  if (drawerDrag) setDrawer(drawerDrag.width + (drawerDrag.x - e.clientX), false);
});
window.addEventListener('pointerup', () => {
  if (!drawerDrag) return;
  drawerDrag = null;
  $('drawer-split').classList.remove('on');
  $('drawer').closest('.main').classList.remove('sizing');
  save('drawerWidth', Math.round($('drawer').getBoundingClientRect().width));
});
$('drawer-split').addEventListener('dblclick', () => {
  setDrawer(DRAWER_DEFAULT, false);
  try {
    localStorage.removeItem(`${STORE}drawerWidth`);
  } catch {
    // storage is a convenience
  }
});
setDrawer(load('drawerWidth', DRAWER_DEFAULT), false);
// A window made larger gives the kept width back; a smaller one narrows it for now.
new ResizeObserver(() => !drawerDrag && setDrawer(load('drawerWidth', DRAWER_DEFAULT), false)).observe($('drawer').closest('.main'));

window.rednode.on((m) => {
  if (m.event === 'apps') refresh();
});
setInterval(refresh, 2000); // memory and state stay current
refresh();
// The search box takes the keyboard, so typing at once finds a mod (0.77.0).
requestAnimationFrame(() => $('search').focus());
