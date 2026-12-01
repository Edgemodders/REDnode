// The Mod Editor's files (ME1, docs/mod-editor.md). Its page calls these functions through
// REDnode's mod services; REDnode itself calls edit when the player presses the Mod Manager's
// Edit (this package provides the "mod-editor" role). Nothing else may call them.
//
// A package's files are read where the package is. They are written only in a package in a
// development folder: an installed package is copied to the Mods folder first
// (Documents\REDnode\Mods, made and watched by the host as a development folder), and the copy
// wins over the installed one. A deleted file goes to the Mods folder's .trash, which REDnode
// does not scan.
import fs from 'node:fs';
import path from 'node:path';
import { service } from 'rednode';
import { TEMPLATES } from './templates.mjs';

/**
 * @event edit {{ id: string, name: string, dir: string, dev: boolean }} The Mod Manager's Edit: open this package.
 */

const MANIFEST = 'rednode-app.json';
const TEXT_MAX = 2 * 1024 * 1024; // a file the editor opens
const TREE_MAX = 2000; // files listed in a package
const SKIP = new Set(['node_modules', '.git', '.trash', '.vs', '.vscode']);
const TEXT = /\.(m?js|cjs|ts|json|html?|css|md|txt|reds|yaml|yml|xml|svg|csv)$/i;

// Only this package's own page, or REDnode (the Mod Manager's Edit), may call.
function allowed() {
  const who = service.caller();
  if (who && who.id && who.id !== 'mod-editor') throw new Error('Only the Mod Editor may use its files');
}

// The Mods folder the page was given by the host: Documents\REDnode\Mods, nothing else.
function modsRoot(root) {
  const dir = path.resolve(String(root ?? ''));
  if (path.basename(dir) !== 'Mods' || path.basename(path.dirname(dir)) !== 'REDnode') {
    throw new Error(`Not the Mod Editor's Mods folder: ${dir}`);
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// A package's folder: one with a rednode-app.json.
function packageDir(dir) {
  const d = path.resolve(String(dir ?? ''));
  if (!fs.existsSync(path.join(d, MANIFEST))) throw new Error(`No REDnode package in ${d}`);
  return d;
}

// A file inside a package, by its path relative to the package: never outside it.
function fileIn(dir, file) {
  const d = packageDir(dir);
  const rel = String(file ?? '').replace(/\\/g, '/');
  if (!rel || rel.startsWith('/') || /^[a-z]:/i.test(rel)) throw new Error(`Not a file in the package: ${file}`);
  const full = path.resolve(d, rel);
  if (full !== d && !full.startsWith(d + path.sep)) throw new Error(`Not a file in the package: ${file}`);
  if (rel.split('/').some((p) => SKIP.has(p))) throw new Error(`Not a file the Mod Editor edits: ${file}`);
  return full;
}

const slug = (name) =>
  String(name)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

// ---------- the Mod Manager's Edit ----------

let pendingEdit = null;

/**
 * Opens a package in the Mod Editor: REDnode calls it when the player presses Edit in the Mod Manager,
 * or Edit in a window's title bar (REDnode 0.85.0), which sets copy: an installed package is then
 * copied to the Mods folder at once, with no question.
 * @param {object} pkg The package: { id, name, version, dir, dev, kind, copy }.
 * @returns {boolean} true
 */
export function edit(pkg) {
  allowed();
  pendingEdit = { ...pkg, at: Date.now() };
  service.emit('edit', pendingEdit);
  return true;
}

/**
 * The last Edit the page has not taken yet (it may have opened after the call), or null.
 * @returns {object|null} The package, or null.
 */
export function takeEdit() {
  allowed();
  const p = pendingEdit;
  pendingEdit = null;
  return p && Date.now() - p.at < 60000 ? p : null;
}

// ---------- files ----------

/**
 * A package's files, relative to its folder, sorted, folders first.
 * @param {string} dir The package's folder.
 * @returns {object} { dir, files: [{ path, size, text }], cut }
 */
export function tree(dir) {
  allowed();
  const root = packageDir(dir);
  const files = [];
  let cut = false;
  const walk = (rel, depth) => {
    if (depth > 8) return;
    const here = path.join(root, rel);
    const entries = fs.readdirSync(here, { withFileTypes: true }).sort((a, b) =>
      a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1,
    );
    for (const e of entries) {
      if (files.length >= TREE_MAX) {
        cut = true;
        return;
      }
      if (SKIP.has(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r, depth + 1);
      else if (e.isFile()) {
        const size = fs.statSync(path.join(root, r)).size;
        files.push({ path: r, size, text: TEXT.test(e.name) && size <= TEXT_MAX });
      }
    }
  };
  walk('', 0);
  return { dir: root, files, cut };
}

/**
 * A text file of a package.
 * @param {string} dir The package's folder.
 * @param {string} file Its path in the package, such as "mod.mjs".
 * @returns {object} { text, modified }
 */
export function read(dir, file) {
  allowed();
  const full = fileIn(dir, file);
  const st = fs.statSync(full);
  if (st.size > TEXT_MAX) throw new Error(`${file} is over 2 MB: too large to edit here`);
  const buf = fs.readFileSync(full);
  if (buf.includes(0)) throw new Error(`${file} is not a text file`);
  return { text: buf.toString('utf8'), modified: st.mtimeMs };
}

// Writing only in a development copy: never into the game's apps folder or EDGEdeck's library.
function writable(dir, dev) {
  if (!dev) throw new Error('This package is installed, not a development copy: Edit copies it to the Mods folder first');
  return packageDir(dir);
}

/**
 * Writes a text file of a development copy, made with its folders if new. Hot reload runs it.
 * @param {string} dir The package's folder.
 * @param {boolean} dev Whether it is a development copy (the page knows from admin.packages).
 * @param {string} file Its path in the package.
 * @param {string} text Its new text.
 * @returns {object} { modified }
 */
export function write(dir, dev, file, text) {
  allowed();
  writable(dir, dev);
  const full = fileIn(dir, file);
  if (typeof text !== 'string') throw new Error('write needs the text');
  if (Buffer.byteLength(text) > TEXT_MAX) throw new Error(`${file} would be over 2 MB`);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  // Written whole through a file beside it, so hot reload never reads half a file.
  const temp = `${full}.mod-editor-${process.pid}.tmp`;
  fs.writeFileSync(temp, text, 'utf8');
  fs.renameSync(temp, full);
  return { modified: fs.statSync(full).mtimeMs };
}

/**
 * Moves a file of a development copy to the Mods folder's .trash.
 * @param {string} root The Mods folder.
 * @param {string} dir The package's folder.
 * @param {boolean} dev Whether it is a development copy.
 * @param {string} file Its path in the package.
 * @returns {string} Where it went.
 */
export function trash(root, dir, dev, file) {
  allowed();
  writable(dir, dev);
  const full = fileIn(dir, file);
  if (path.basename(full) === MANIFEST && path.dirname(full) === packageDir(dir)) throw new Error('The package needs its rednode-app.json');
  const bin = path.join(modsRoot(root), '.trash');
  fs.mkdirSync(bin, { recursive: true });
  const to = path.join(bin, `${path.basename(packageDir(dir))}-${Date.now()}-${path.basename(full)}`);
  fs.renameSync(full, to);
  return to;
}

/**
 * Renames or moves a file inside a development copy.
 * @param {string} dir The package's folder.
 * @param {boolean} dev Whether it is a development copy.
 * @param {string} from Its path now.
 * @param {string} to Its new path.
 * @returns {boolean} true
 */
export function rename(dir, dev, from, to) {
  allowed();
  writable(dir, dev);
  const a = fileIn(dir, from);
  const b = fileIn(dir, to);
  if (fs.existsSync(b)) throw new Error(`${to} is there already`);
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
  return true;
}

// ---------- packages ----------

/**
 * The New mod templates: { key: { label, about } }.
 * @returns {object} The templates.
 */
export function templates() {
  allowed();
  return Object.fromEntries(Object.entries(TEMPLATES).map(([k, t]) => [k, { label: t.label, about: t.about }]));
}

/**
 * Makes a new mod from a template in the Mods folder.
 * @param {string} root The Mods folder.
 * @param {string} template A template's key, such as "mod".
 * @param {string} name The mod's name.
 * @param {string[]} [taken] Package ids already installed, which the new id must not be.
 * @returns {object} { id, name, dir, files }
 */
export function create(root, template, name, taken = []) {
  allowed();
  const t = TEMPLATES[template];
  if (!t) throw new Error(`No template "${template}"`);
  const label = String(name ?? '').trim();
  if (!label) throw new Error('Give the mod a name');
  const base = slug(label) || 'my-mod';
  const dirs = modsRoot(root);
  let id = base;
  for (let n = 2; taken.includes(id) || fs.existsSync(path.join(dirs, id)); n += 1) id = `${base}-${n}`;
  const dir = path.join(dirs, id);
  const files = t.files(id, label);
  // Written into a folder beside it, then moved in whole, so the host never finds half a package.
  const temp = path.join(dirs, `.new-${id}-${Date.now()}`);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(temp, file)), { recursive: true });
    fs.writeFileSync(path.join(temp, file), text, 'utf8');
  }
  fs.renameSync(temp, dir);
  return { id, name: label, dir, files: Object.keys(files) };
}

/**
 * Copies an installed package to the Mods folder, as a development copy that wins over it.
 * Files are copied, never linked, so the installed one (or EDGEdeck's library) is left as it is.
 * @param {string} root The Mods folder.
 * @param {string} dir The installed package's folder.
 * @param {string} id Its id.
 * @returns {object} { dir, existed }
 */
export function copyToMods(root, dir, id) {
  allowed();
  const from = packageDir(dir);
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(String(id))) throw new Error(`Not a package id: ${id}`);
  const to = path.join(modsRoot(root), id);
  if (fs.existsSync(path.join(to, MANIFEST))) return { dir: to, existed: true };
  const temp = path.join(modsRoot(root), `.copy-${id}-${Date.now()}`);
  fs.cpSync(from, temp, { recursive: true, filter: (src) => !SKIP.has(path.basename(src)) });
  fs.renameSync(temp, to);
  return { dir: to, existed: false };
}

// ---------- completion and hover help (ME3) ----------

// API Docs' data (apidata.mjs, beside this app in the same pack), loaded at the first ask. Without
// it the editor works as before, with no completion or hover help.
let apiData = null;
async function api() {
  if (!apiData) {
    apiData = import(new URL('../api-docs/apidata.mjs', import.meta.url).href).catch((err) => {
      console.warn(`Completion is off: API Docs' data was not found beside the Mod Editor (${err.message})`);
      return null;
    });
  }
  return apiData;
}

/**
 * Completions at the cursor: the rednode package's names after a dot, the game's after api.,
 * and in rednode-app.json its fields and their values.
 * @param {object} request { text: what comes before the cursor, file: the file's name, explicit: Ctrl+Space }
 * @returns {object | null} { prefix, options: [{ label, type, detail, info }] }, or null for none.
 */
export async function complete(request) {
  allowed();
  const d = await api();
  return d ? d.complete(request) : null;
}

/**
 * Help for the name under the pointer: its signature and the first part of its doc.
 * @param {string} word The name with what leads to it through dots: "world.spawn", "api.GetPlayer".
 * @returns {object | null} { id, name, kind, sigs, call, doc, source }, or null.
 */
export async function hover(word) {
  allowed();
  const d = await api();
  return d ? d.hover(word) : null;
}
