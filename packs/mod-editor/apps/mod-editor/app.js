// The Mod Editor's page (ME1, docs/mod-editor.md): open a REDnode package, edit its files, save
// to run, its log beside it, and its debuggers a button away.
//
// The files are read and written by this package's own service (service.mjs), only in a
// development copy: an installed mod is copied to Documents\REDnode\Mods first (asked), and the
// copy runs instead of it. Save writes the file and restarts the mod (admin.restartTask), which
// also reloads an open page: players have hot reload off.
import { admin, service } from 'rednode';
import * as E from './vendor/editor.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const status = (text, bad = false) => {
  $('status').textContent = text;
  $('status').title = text;
  $('status').classList.toggle('bad', bad);
  if (text) console.log(`[mod-editor] ${text}`);
};
// A path as the page shows it: from the user's folder on (Documents\REDnode\Mods\...), so the
// Windows user name never shows in the status line or a picture of it. The full path stays in the
// tooltip of the line over the files, and in the log.
const shortPath = (p) => String(p ?? '').replace(/^[A-Za-z]:[\\/]Users[\\/][^\\/]+[\\/]/i, '');
const ADMIN_NOTE =
  'The Mod Editor needs the admin permission: allow it in the Mod Manager (Mod Editor, Permissions), then open it again.';
const needsAdmin = (err) => {
  if (!/admin permission/.test(err?.message ?? '')) return err?.message ?? String(err);
  // Said in the middle too, where the player looks, since without it the mod list stays empty.
  const empty = $('empty')?.firstElementChild;
  if (empty) {
    empty.textContent = ADMIN_NOTE;
    empty.classList.add('bad');
  }
  return ADMIN_NOTE;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- state ----------

let root = null; // Documents\REDnode\Mods
let files = null; // this package's service
let packages = []; // admin.packages(), without REDnode's own
let cur = null; // the open package: { id, name, dir, dev, entry, main, service, enabled, debug }
let tree = []; // its files: [{ path, size, text }]
const docs = new Map(); // open files: path -> { state, saved, readOnly }
let active = null; // the path shown

// ---------- the editor ----------

const theme = E.EditorView.theme(
  {
    '&': { color: 'var(--rn-fg)', backgroundColor: 'var(--rn-bg)', fontSize: '13px', height: '100%' },
    '.cm-scroller': { fontFamily: 'var(--rn-mono)', lineHeight: '1.5', fontVariantLigatures: 'none' },
    '.cm-content': { caretColor: 'var(--rn-accent)' },
    '.cm-gutters': { backgroundColor: 'var(--rn-panel)', color: 'var(--rn-dim)', border: 'none' },
    '.cm-activeLine': { backgroundColor: 'rgba(255, 255, 255, .035)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(255, 255, 255, .06)', color: 'var(--rn-fg)' },
    '&.cm-focused .cm-cursor': { borderLeftColor: 'var(--rn-accent)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'rgba(25, 243, 255, .22)' },
    '.cm-tooltip': { backgroundColor: 'var(--rn-panel)', border: '1px solid var(--rn-line)', color: 'var(--rn-fg)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--rn-accent)', color: 'var(--rn-on-accent)' },
    '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--rn-mono)', maxHeight: '16em' },
    '.cm-completionDetail': { color: 'var(--rn-dim)', fontStyle: 'normal', marginLeft: '1em' },
    '.cm-completionInfo': { maxWidth: '420px', padding: '6px 8px', fontFamily: 'var(--rn-sans, var(--rn-mono))', lineHeight: '1.45', whiteSpace: 'pre-wrap' },
    '.rn-hover': { maxWidth: '600px', padding: '6px 9px', fontFamily: 'var(--rn-mono)', fontSize: '12px', lineHeight: '1.45' },
    '.rn-hover .h': { fontWeight: '600', marginBottom: '3px' },
    '.rn-hover .src': { fontSize: '9px', letterSpacing: '.08em', textTransform: 'uppercase', padding: '0 4px', marginRight: '6px', border: '1px solid var(--rn-line)', color: 'var(--rn-accent)' },
    '.rn-hover .src.game': { color: 'var(--rn-accent-2, var(--rn-ok))' },
    '.rn-hover pre.sig': { margin: '3px 0', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--rn-fg)', font: 'inherit' },
    '.rn-hover .doc': { margin: '4px 0', whiteSpace: 'pre-wrap', fontFamily: 'var(--rn-sans, var(--rn-mono))', color: 'var(--rn-fg)' },
    '.rn-hover .more': { color: 'var(--rn-dim)', fontSize: '10px', marginTop: '4px' },
    '.cm-diagnostic-error': { borderLeftColor: 'var(--rn-danger)' },
    '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--rn-danger)' },
  },
  { dark: true },
);
const highlight = E.syntaxHighlighting(
  E.HighlightStyle.define([
    { tag: [E.tags.keyword, E.tags.controlKeyword, E.tags.moduleKeyword], color: '#ff6b9a' },
    { tag: [E.tags.tagName, E.tags.angleBracket], color: '#19f3ff' },
    { tag: E.tags.attributeName, color: '#fcee0a' },
    { tag: [E.tags.string, E.tags.attributeValue], color: '#5dffa1' },
    { tag: [E.tags.comment, E.tags.lineComment, E.tags.blockComment], color: '#8a93a8', fontStyle: 'italic' },
    { tag: [E.tags.number, E.tags.bool, E.tags.null], color: '#ffb86b' },
    { tag: [E.tags.propertyName, E.tags.definition(E.tags.variableName)], color: '#c9cfdd' },
  ]),
);

const ext = (p) => (/\.([a-z0-9]+)$/i.exec(p)?.[1] ?? '').toLowerCase();

// Errors as you type: JavaScript through acorn (a module for .mjs, a module or else a script
// for .js), JSON through JSON.parse. The first error shows under the log's head too.
function lintFor(path) {
  const kind = ext(path);
  if (!['js', 'mjs', 'cjs', 'json'].includes(kind)) return [];
  return [
    E.linter(
      (view) => {
        const doc = view.state.doc;
        const text = doc.toString();
        let problem = null;
        if (kind === 'json') {
          try {
            JSON.parse(text);
          } catch (err) {
            const at = Number(/position (\d+)/.exec(err.message)?.[1] ?? 0);
            problem = { pos: Math.min(at, doc.length), message: err.message.replace(/^JSON\.parse: /, '') };
          }
        } else {
          const tries = kind === 'mjs' ? ['module'] : kind === 'cjs' ? ['script'] : ['module', 'script'];
          for (const sourceType of tries) {
            try {
              E.parseScript(text, { ecmaVersion: 'latest', sourceType, allowHashBang: true });
              problem = null;
              break;
            } catch (err) {
              problem = problem ?? { pos: Math.min(err.pos ?? 0, doc.length), message: String(err.message).replace(/\s*\(\d+:\d+\)$/, '') };
            }
          }
        }
        if (path === active) {
          $('error').textContent = problem ? `${path} line ${doc.lineAt(problem.pos).number}: ${problem.message}` : '';
          $('error').title = $('error').textContent;
        }
        if (!problem) return [];
        return [{ from: problem.pos, to: Math.min(problem.pos + 1, doc.length), severity: 'error', message: problem.message }];
      },
      { delay: 350 },
    ),
    E.lintGutter(),
  ];
}

function languageFor(path) {
  switch (ext(path)) {
    case 'js':
    case 'mjs':
    case 'cjs':
    case 'json':
      return E.javascript();
    case 'ts':
      return E.javascript({ typescript: true });
    case 'html':
    case 'htm':
      return E.html({ autoCloseTags: true });
    case 'css':
      return E.css();
    default:
      return [];
  }
}

// ---------- completion and hover help (ME3) ----------
//
// From API Docs' data, through this package's service (complete, hover): the rednode package's
// names after a dot (world.sp, game.player.), the game's after api. (api.GetPlayer,
// api.GameInstance.), the package's own names as a word starts, and in rednode-app.json its
// fields and their values. Hover on a name shows its signature and doc; F1 opens API Docs.

const isManifest = (p) => /(^|\/)rednode-app\.json$/i.test(p);
const isScript = (p) => ['js', 'mjs', 'cjs', 'ts'].includes(ext(p));
const isPage = (p) => ['html', 'htm'].includes(ext(p));

// JavaScript code at a place: inside a JavaScript tree (a script file, or a page's script, whose
// top node is "Script"), and not in a string or comment.
function inCode(state, pos, side) {
  let node = E.syntaxTree(state).resolveInner(pos, side);
  if (/String|Comment|Template/.test(node.name)) return false;
  for (; node; node = node.parent) if (node.name === 'Script') return true;
  return false;
}

function completionSource(path) {
  return async (ctx) => {
    if (!files) return null;
    const manifest = isManifest(path);
    let text;
    if (manifest) {
      text = ctx.state.sliceDoc(Math.max(0, ctx.pos - 4000), ctx.pos);
    } else {
      // In code: not in a string or a comment, and in a page only inside its scripts.
      if (!inCode(ctx.state, ctx.pos, -1)) return null;
      const line = ctx.state.doc.lineAt(ctx.pos);
      text = line.text.slice(0, ctx.pos - line.from);
      if (!ctx.explicit && !/[\w$.]$/.test(text)) return null;
    }
    let r = null;
    try {
      r = await files.complete({ text, file: path, explicit: ctx.explicit });
    } catch {
      return null;
    }
    if (!r || !r.options?.length || ctx.aborted) return null;
    return { from: ctx.pos - r.prefix.length, options: r.options, validFor: /^[\w$:-]*$/ };
  };
}

// The name at a place with what leads to it through dots: "world.spawn" for a pointer on spawn.
function nameAt(state, pos) {
  const line = state.doc.lineAt(pos);
  const at = pos - line.from;
  let s = at;
  let e = at;
  while (s > 0 && /[\w$.]/.test(line.text[s - 1])) s -= 1;
  while (e < line.text.length && /[\w$]/.test(line.text[e])) e += 1;
  const word = line.text.slice(s, e).replace(/^\.+|\.+$/g, '');
  if (!word || !/[A-Za-z_$]/.test(word)) return null;
  return { word, from: line.from + s, to: line.from + e };
}

const hoverHelp = E.hoverTooltip(async (v, pos) => {
  if (!files || !inCode(v.state, pos, 1)) return null;
  const at = nameAt(v.state, pos);
  if (!at) return null;
  let h = null;
  try {
    h = await files.hover(at.word);
  } catch {
    return null;
  }
  if (!h) return null;
  return {
    pos: at.from,
    end: at.to,
    above: true,
    create() {
      const dom = el('div', 'rn-hover');
      const head = el('div', 'h');
      head.append(el('span', `src ${h.source}`, h.source === 'game' ? 'game' : 'rednode'), h.name);
      dom.append(head);
      for (const s of h.sigs) dom.append(el('pre', 'sig', s));
      if (h.call) dom.append(el('pre', 'sig', h.call));
      if (h.doc) dom.append(el('div', 'doc', h.doc.replace(/`([^`]+)`/g, '$1')));
      dom.append(el('div', 'more', 'F1: the full entry in API Docs'));
      return { dom };
    },
  };
}, { hoverTime: 450 });

function assistFor(path) {
  if (!isManifest(path) && !isScript(path) && !isPage(path)) return [];
  // One source per file, made once: CodeMirror matches results to sources by identity, so a new
  // function at each ask threw every result away and asked again, for ever.
  const source = completionSource(path);
  const out = [E.EditorState.languageData.of(() => [{ autocomplete: source }])];
  if (isScript(path) || isPage(path)) out.push(hoverHelp);
  return out;
}

let view = null;
function makeState(path, text, readOnly) {
  return E.EditorState.create({
    doc: text,
    extensions: [
      E.basicSetup,
      E.keymap.of([
        E.indentWithTab,
        { key: 'Mod-s', preventDefault: true, run: () => (save(), true) },
        { key: 'Mod-Shift-s', preventDefault: true, run: () => (saveAll(), true) },
        { key: 'F1', preventDefault: true, run: () => (openDocs(), true) },
      ]),
      languageFor(path),
      lintFor(path),
      assistFor(path),
      theme,
      highlight,
      E.EditorState.readOnly.of(!!readOnly),
      E.EditorView.updateListener.of((u) => {
        if (u.docChanged) markDirty();
      }),
    ],
  });
}

function ensureView() {
  if (view) return view;
  $('empty').remove();
  // The page's document, not rn-window's shadow root: CodeMirror's styles must reach it.
  view = new E.EditorView({ parent: $('editor'), root: document, state: E.EditorState.create({ doc: '' }) });
  return view;
}

// ---------- F1: the word at the cursor in API Docs (ME2) ----------

// The name under the cursor with what leads to it through dots: world.spawn, api.GameInstance.
function wordAtCursor() {
  if (!view) return '';
  const { from, to, head } = view.state.selection.main;
  const picked = view.state.sliceDoc(from, to).trim();
  if (picked && /^[\w$.]+$/.test(picked)) return picked;
  const line = view.state.doc.lineAt(head);
  const at = head - line.from;
  let s = at;
  let e = at;
  while (s > 0 && /[\w$.]/.test(line.text[s - 1])) s -= 1;
  while (e < line.text.length && /[\w$]/.test(line.text[e])) e += 1;
  return line.text.slice(s, e).replace(/^\.+|\.+$/g, '');
}

let apiDocs = null;
async function openDocs() {
  const word = wordAtCursor();
  try {
    // API Docs is in this pack; its search runs while its window is open.
    await admin.setOpen('api-docs', true);
    apiDocs ??= await service.connect('api-docs');
    if (word) await apiDocs.show(word);
    status(word ? `Looking up ${word} in API Docs` : 'API Docs is open');
  } catch (err) {
    apiDocs = null;
    status(`API Docs did not open: ${needsAdmin(err)}`, true);
  }
}
$('docs').addEventListener('click', () => openDocs());
window.addEventListener('keydown', (e) => {
  // F1 outside the editor (the file list, the log): API Docs with no word.
  if (e.key === 'F1' && !e.defaultPrevented) {
    e.preventDefault();
    openDocs();
  }
});

const isDirty = (path) => {
  const d = docs.get(path);
  if (!d) return false;
  const text = path === active && view ? view.state.doc.toString() : d.state.doc.toString();
  return text !== d.saved;
};
const dirtyPaths = () => [...docs.keys()].filter(isDirty);

function markDirty() {
  if (active && view) docs.get(active).state = view.state;
  renderTabs();
  renderFiles();
  updateButtons();
}

// ---------- the package list ----------

async function readPackages() {
  packages = (await admin.packages()).filter((p) => !p.builtin);
  if (cur) {
    const now = packages.find((p) => p.id === cur.id);
    if (now) cur = { ...cur, enabled: now.enabled, debug: now.debug, dev: now.dev, dir: now.dir };
  }
  const pick = $('pkg');
  const opts = [
    ...packages.filter((p) => p.dev).map((p) => ({ value: p.id, label: `${p.name}  ·  development copy` })),
    ...packages.filter((p) => !p.dev).map((p) => ({ value: p.id, label: `${p.name}  ·  installed` })),
  ];
  const sig = JSON.stringify(opts);
  if (pick.dataset.sig !== sig) {
    pick.options = opts;
    pick.dataset.sig = sig;
  }
  if (cur) pick.value = cur.id;
  updateButtons();
}

$('pkg').addEventListener('change', (e) => {
  const id = e.detail?.value;
  if (id && id !== cur?.id) openPackageById(id);
});

async function openPackageById(id) {
  const p = packages.find((x) => x.id === id);
  if (p) await openPackage(p);
}

// ---------- asks ----------

// One question at a time, in the bar under the toolbar. Answers true or false.
let askDone = null;
function ask(what, yes, no) {
  if (askDone) askDone(false);
  $('askWhat').textContent = what;
  $('askYes').textContent = yes;
  $('askNo').textContent = no;
  $('ask').classList.add('on');
  return new Promise((resolve) => {
    askDone = (answer) => {
      askDone = null;
      $('ask').classList.remove('on');
      resolve(answer);
    };
  });
}
$('askYes').addEventListener('click', () => askDone?.(true));
$('askNo').addEventListener('click', () => askDone?.(false));

// A name typed into the New mod box's field, reused for New file and Rename.
async function askName(what, value, yes) {
  $('newName').value = value;
  $('newName').setAttribute('placeholder', what);
  $('kinds').hidden = true;
  $('newMake').textContent = yes;
  $('newBox').classList.add('on');
  $('newName').focus?.();
  return new Promise((resolve) => {
    nameDone = (answer) => {
      nameDone = null;
      $('newBox').classList.remove('on');
      $('kinds').hidden = false;
      $('newMake').textContent = 'Make it';
      $('newName').setAttribute('placeholder', "The mod's name, such as My first mod");
      resolve(answer);
    };
  });
}
let nameDone = null;

// ---------- opening a package ----------

// copyNow: the title bar's Edit (REDnode 0.85.0) copies an installed package without asking.
async function openPackage(p, { copyNow = false } = {}) {
  if (cur && cur.id !== p.id && dirtyPaths().length) {
    const go = await ask(`${dirtyPaths().length} unsaved file(s) in ${cur.name}. Open ${p.name} and lose them?`, 'Lose them', 'Keep editing');
    if (!go) {
      $('pkg').value = cur.id;
      return;
    }
  }
  let target = p;
  if (!p.dev) {
    const copy = copyNow || await ask(
      `${p.name} is installed. Copy it to ${shortPath(root)}\\${p.id} to edit it? The copy runs instead of the installed one, which stays as it is.`,
      'Copy and edit',
      'Only read it',
    );
    if (copy) {
      try {
        status(`Copying ${p.name}...`);
        const made = await files.copyToMods(root, p.dir, p.id);
        target = await waitForPackage(p.id, made.dir);
        status(
          made.existed
            ? `Opened your copy of ${p.name}, made before, in ${shortPath(made.dir)}: it runs instead of the installed one`
            : `Copied ${p.name} to ${shortPath(made.dir)}: your copy runs now instead of the installed one; delete or switch off the copy to go back`,
        );
      } catch (err) {
        status(needsAdmin(err), true);
        return;
      }
    }
  }
  closeAll();
  cur = { ...target };
  $('pkg').value = cur.id;
  watchLog();
  await loadTree();
  const first = [cur.main, cur.entry, cur.service, 'rednode-app.json'].find((f) => f && tree.some((t) => t.path === f));
  if (first) await openFile(first);
  updateButtons();
}

// A package the host has not found yet (a copy or a new mod): asked again for up to 10 s.
async function waitForPackage(id, dir) {
  for (let i = 0; i < 40; i += 1) {
    await readPackages();
    const p = packages.find((x) => x.id === id && x.dev && (!dir || samePath(x.dir, dir)));
    if (p) return p;
    await wait(250);
  }
  throw new Error(`REDnode has not found ${id} in ${dir} yet: open it from the list in a moment`);
}
const samePath = (a, b) => String(a).replace(/[\\/]+$/, '').toLowerCase() === String(b).replace(/[\\/]+$/, '').toLowerCase();

function closeAll() {
  docs.clear();
  active = null;
  if (view) view.setState(E.EditorState.create({ doc: '' }));
  renderTabs();
}

async function loadTree() {
  const t = await files.tree(cur.dir);
  tree = t.files;
  renderFiles();
  const kind = cur.dev ? 'Development copy' : 'Installed, read only';
  const cut = t.cut ? ' (only the first 2,000 files listed)' : '';
  $('where').textContent = `${kind}: ${shortPath(cur.dir)}${cut}`;
  $('where').title = `${kind}: ${cur.dir}${cut}`; // the full path, for whoever needs it
  $('where').classList.toggle('dev', !!cur.dev);
}

function renderFiles() {
  const box = $('files');
  box.replaceChildren();
  if (!cur) return;
  let lastDir = '';
  for (const f of tree) {
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    if (dir && dir !== lastDir) {
      const depth = dir.split('/').length - 1;
      const d = el('div', 'file dir', `${dir.split('/').pop()}/`);
      d.style.paddingLeft = `${8 + depth * 12}px`;
      box.append(d);
    }
    lastDir = dir;
    const depth = f.path.split('/').length - 1;
    const row = el('div', `file${f.text ? '' : ' bin'}${f.path === active ? ' on' : ''}${isDirty(f.path) ? ' dirty' : ''}`, f.path.split('/').pop());
    row.style.paddingLeft = `${8 + depth * 12}px`;
    row.title = f.text ? f.path : `${f.path}: not a text file the editor opens`;
    if (f.text) row.addEventListener('click', () => openFile(f.path));
    box.append(row);
  }
}

async function openFile(path) {
  if (active && view) docs.get(active).state = view.state;
  let d = docs.get(path);
  if (!d) {
    try {
      const { text } = await files.read(cur.dir, path);
      d = { saved: text, state: makeState(path, text, !cur.dev) };
      docs.set(path, d);
    } catch (err) {
      status(err.message, true);
      return;
    }
  }
  active = path;
  ensureView().setState(d.state);
  $('error').textContent = '';
  renderTabs();
  renderFiles();
  updateButtons();
  view.focus();
}

function renderTabs() {
  const box = $('tabs');
  box.replaceChildren();
  for (const path of docs.keys()) {
    const tab = el('div', `tab${path === active ? ' on' : ''}${isDirty(path) ? ' dirty' : ''}`);
    tab.title = path;
    tab.append(el('span', 'name', path.split('/').pop()));
    const x = el('span', 'x', '✕');
    x.title = 'Close this file';
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      closeFile(path);
    });
    tab.append(x);
    tab.addEventListener('click', () => openFile(path));
    box.append(tab);
  }
}

async function closeFile(path) {
  if (isDirty(path) && !(await ask(`${path} has unsaved changes. Close it and lose them?`, 'Lose them', 'Keep it open'))) return;
  docs.delete(path);
  if (active === path) {
    active = null;
    const next = [...docs.keys()].pop();
    if (next) await openFile(next);
    else if (view) view.setState(E.EditorState.create({ doc: '' }));
  }
  renderTabs();
  renderFiles();
  updateButtons();
}

// ---------- save and run ----------

async function writeOne(path) {
  const d = docs.get(path);
  const text = path === active ? view.state.doc.toString() : d.state.doc.toString();
  await files.write(cur.dir, cur.dev, path, text);
  d.saved = text;
}

async function save() {
  if (!cur?.dev || !active) return;
  try {
    await writeOne(active);
    await afterSave(active);
  } catch (err) {
    status(err.message, true);
  }
}

async function saveAll() {
  if (!cur?.dev) return;
  const list = dirtyPaths();
  if (!list.length) return;
  try {
    for (const p of list) await writeOne(p);
    await afterSave(list.length === 1 ? list[0] : `${list.length} files`);
  } catch (err) {
    status(err.message, true);
  }
}

// A saved change runs: a running mod restarts and an open page reloads. A switched-off mod waits for Run.
async function afterSave(what) {
  renderTabs();
  renderFiles();
  updateButtons();
  await readPackages();
  if (!cur.enabled) {
    status(`Saved ${what}. ${cur.name} is off: press Run to start it.`);
    return;
  }
  try {
    await admin.restartTask(cur.id);
    status(`Saved ${what}: ${cur.name} restarted with the change.`);
  } catch (err) {
    status(`Saved ${what}, but the restart failed: ${err.message}`, true);
  }
}

$('save').addEventListener('click', save);
$('saveAll').addEventListener('click', saveAll);

$('run').addEventListener('click', async () => {
  if (!cur) return;
  try {
    if (dirtyPaths().length && cur.dev) for (const p of dirtyPaths()) await writeOne(p);
    if (cur.enabled) {
      await admin.restartTask(cur.id);
      status(`${cur.name} restarted.`);
    } else {
      await admin.setOpen(cur.id, true);
      status(`${cur.name} switched on.`);
    }
    await readPackages();
    renderTabs();
    renderFiles();
  } catch (err) {
    status(needsAdmin(err), true);
  }
});

$('stop').addEventListener('click', async () => {
  if (!cur) return;
  try {
    await admin.setOpen(cur.id, false);
    status(`${cur.name} switched off.`);
    await readPackages();
  } catch (err) {
    status(needsAdmin(err), true);
  }
});

// Debug: the mod restarts alone with Node's inspector, and its debugger opens in the game once
// the inspector listens. Pressed again (Debug off), it restarts as before.
$('debug').addEventListener('click', async () => {
  if (!cur) return;
  try {
    if (cur.debug) {
      await admin.setDebug(cur.id, false);
      status(`${cur.name} runs without the debugger again.`);
      await readPackages();
      return;
    }
    if (!cur.enabled) await admin.setOpen(cur.id, true);
    await admin.setDebug(cur.id, true);
    // The mod restarts in a process of its own, with Node's inspector: that can take a while.
    const began = Date.now();
    for (;;) {
      try {
        await admin.inspect(cur.id, 'mod');
        status(`${cur.name}'s debugger is open. Its window shows breakpoints, the console and the call stack.`);
        break;
      } catch (err) {
        const waited = Math.round((Date.now() - began) / 1000);
        if (waited >= 45) throw new Error(`${cur.name}'s inspector did not start within 45 s (${err.message}). Its Debug switch is on: open the debugger from the Mod Manager once it runs.`);
        status(`${cur.name} restarts with the debugger... ${waited} s`);
        await wait(500);
      }
    }
    await readPackages();
  } catch (err) {
    status(needsAdmin(err), true);
  }
});

$('inspect').addEventListener('click', async () => {
  if (!cur) return;
  try {
    await admin.inspect(cur.id, 'page');
    status(`DevTools for ${cur.name}'s window are open.`);
  } catch (err) {
    status(needsAdmin(err), true);
  }
});

function updateButtons() {
  const has = !!cur;
  const dev = !!cur?.dev;
  const node = !!(cur?.main || cur?.service);
  const set = (id, on) => (on ? $(id).removeAttribute('disabled') : $(id).setAttribute('disabled', ''));
  set('save', dev && active && isDirty(active));
  set('saveAll', dev && dirtyPaths().length > 0);
  set('run', has);
  set('stop', has && cur.enabled);
  set('debug', has && node);
  $('debug').textContent = cur?.debug ? 'Debug off' : 'Debug';
  set('inspect', has && !!cur.entry && cur.enabled);
  set('newFile', dev);
  set('renameFile', dev && !!active);
  set('trashFile', dev && !!active);
  $('state').textContent = !cur ? '' : cur.debug ? 'DEBUG' : cur.enabled ? 'RUNNING' : 'OFF';
}

// ---------- files: new, rename, delete ----------

$('newFile').addEventListener('click', async () => {
  const name = await askName('A path in the mod, such as lib/helpers.mjs', '', 'Make the file');
  if (!name) return;
  try {
    if (tree.some((t) => t.path === name)) throw new Error(`${name} is there already`);
    await files.write(cur.dir, cur.dev, name, '');
    await loadTree();
    await openFile(name.replace(/\\/g, '/'));
    status(`Made ${name}`);
  } catch (err) {
    status(err.message, true);
  }
});

$('renameFile').addEventListener('click', async () => {
  const from = active;
  const to = await askName(`The new path of ${from}`, from, 'Rename');
  if (!to || to === from) return;
  try {
    if (isDirty(from)) await writeOne(from);
    await files.rename(cur.dir, cur.dev, from, to);
    const d = docs.get(from);
    docs.delete(from);
    const path = to.replace(/\\/g, '/');
    docs.set(path, { saved: d.saved, state: makeState(path, (from === active ? view.state : d.state).doc.toString(), false) });
    active = null;
    await loadTree();
    await openFile(path);
    status(`Renamed ${from} to ${path}`);
  } catch (err) {
    status(err.message, true);
  }
});

$('trashFile').addEventListener('click', async () => {
  const path = active;
  if (!(await ask(`Move ${path} to the Mods folder's .trash? It can be taken back from there.`, 'Move it', 'Keep it'))) return;
  try {
    const to = await files.trash(root, cur.dir, cur.dev, path);
    docs.delete(path);
    active = null;
    await loadTree();
    const next = [...docs.keys()].pop();
    if (next) await openFile(next);
    else if (view) view.setState(E.EditorState.create({ doc: '' }));
    renderTabs();
    updateButtons();
    status(`Moved ${path} to ${to}`);
  } catch (err) {
    status(err.message, true);
  }
});

// ---------- New mod ----------

let kind = 'mod';
async function showNewMod() {
  try {
    const list = await files.templates();
    const box = $('kinds');
    box.replaceChildren();
    for (const [key, t] of Object.entries(list)) {
      const k = el('div', `kind${key === kind ? ' on' : ''}`);
      k.append(el('b', '', t.label), document.createTextNode(t.about));
      k.addEventListener('click', () => {
        kind = key;
        for (const other of box.children) other.classList.toggle('on', other === k);
      });
      box.append(k);
    }
    $('newBox').classList.add('on');
    $('newName').focus?.();
  } catch (err) {
    status(needsAdmin(err), true);
  }
}
$('newMod').addEventListener('click', () => {
  if (nameDone) nameDone(null);
  showNewMod();
});

async function makeMod() {
  if (nameDone) {
    nameDone(String($('newName').value ?? '').trim() || null);
    return;
  }
  const name = String($('newName').value ?? '').trim();
  try {
    const made = await files.create(root, kind, name, packages.map((p) => p.id));
    $('newName').value = '';
    $('newBox').classList.remove('on');
    status(`Made ${made.name} in ${shortPath(made.dir)}...`);
    const p = await waitForPackage(made.id, made.dir);
    if (!p.enabled) await admin.setOpen(made.id, true);
    await readPackages();
    await openPackage(packages.find((x) => x.id === made.id) ?? p);
    status(`Made ${made.name} in ${shortPath(made.dir)}. It runs now: edit it, then Save to see the change.`);
  } catch (err) {
    status(needsAdmin(err), true);
  }
}
$('newMake').addEventListener('click', makeMod);
$('newName').addEventListener('submit', makeMod);
$('newCancel').addEventListener('click', () => {
  if (nameDone) nameDone(null);
  else $('newBox').classList.remove('on');
});

// ---------- the log ----------

let stopLog = null;
const LOG_MAX = 1000;
function logLine(line) {
  const row = el('div', line.level === 'error' ? 'error' : line.level === 'warn' ? 'warn' : '');
  row.append(el('span', 't', line.time), document.createTextNode(line.text));
  const box = $('log');
  const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
  box.append(row);
  while (box.childElementCount > LOG_MAX) box.firstElementChild.remove();
  if (atEnd) box.scrollTop = box.scrollHeight;
}
async function watchLog() {
  $('log').replaceChildren();
  try {
    for (const line of await admin.log(cur.id)) logLine(line);
    if (!stopLog) {
      stopLog = await admin.onLog((line) => {
        if (cur && line.id === cur.id) logLine(line);
      });
    }
  } catch (err) {
    status(needsAdmin(err), true);
  }
}
$('clearLog').addEventListener('click', () => $('log').replaceChildren());

// The log's height, dragged, kept in this page's storage.
const LOG_KEY = 'mod-editor:logHeight';
function setLogHeight(px) {
  const h = Math.max(60, Math.min(px, $('split').clientHeight - 120));
  $('split').style.setProperty('--log', `${h}px`);
  return h;
}
try {
  const saved = Number(localStorage.getItem(LOG_KEY));
  if (saved) setLogHeight(saved);
} catch {
  // storage is a convenience
}
{
  const bar = $('splitter');
  let drag = null;
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    bar.setPointerCapture?.(e.pointerId);
    drag = { bottom: $('split').getBoundingClientRect().bottom, h: null };
    bar.classList.add('on');
  });
  bar.addEventListener('pointermove', (e) => {
    if (drag) drag.h = setLogHeight(drag.bottom - e.clientY);
  });
  const end = () => {
    if (!drag) return;
    const { h } = drag;
    drag = null;
    bar.classList.remove('on');
    try {
      if (h) localStorage.setItem(LOG_KEY, String(h));
    } catch {
      // storage is a convenience
    }
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
}

// ---------- closing with unsaved changes ----------

$('win').addEventListener('close', async (e) => {
  if (!dirtyPaths().length) return;
  e.preventDefault();
  if (await ask(`${dirtyPaths().length} unsaved file(s). Close the Mod Editor and lose them?`, 'Close and lose them', 'Keep editing')) {
    window.rednode.close();
  }
});

// ---------- start ----------

async function start() {
  try {
    files = await service.connect('mod-editor');
    root = await admin.projectsFolder('Mods');
    await readPackages();
    // The Mod Manager's Edit: now, or made before this page opened.
    files.$on('edit', async () => {
      const p = await files.takeEdit();
      if (p) await openEdit(p);
    });
    const p = await files.takeEdit();
    if (p) await openEdit(p);
    else status(`Mods you make or copy go to ${shortPath(root)}, which REDnode watches.`);
  } catch (err) {
    status(needsAdmin(err), true);
  }
  setInterval(() => readPackages().catch(() => {}), 3000);
}

async function openEdit(p) {
  await readPackages();
  const found = packages.find((x) => x.id === p.id);
  if (!found) {
    status(`${p.name} is not installed any more`, true);
    return;
  }
  // The title bar's Edit asks for the copy at once; the Mod Manager's Edit asks first.
  await openPackage(found, { copyNow: !!p.copy });
}

start();
