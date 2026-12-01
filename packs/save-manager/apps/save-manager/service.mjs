// Save Manager's library (docs/save-manager.md): the player's virtual folders, and the names and
// folders they gave the game's saves, in one JSON file. The saves themselves stay in the game's
// save folder, untouched; this file only says how they are shown. Only Save Manager's own page
// may call these functions.
//
// The library is kept in this package's data folder, or in a folder the player picks (another
// drive, a synced folder). The picker lists drives and folders only, never files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pkg, service } from 'rednode';

const LIBRARY = 'Save Manager library.json';
const SETTINGS = path.join(pkg.dataDir, 'settings.json');

function allowed() {
  const who = service.caller();
  if (who && who.id && who.id !== 'save-manager') throw new Error('Only Save Manager may use its library');
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Written beside, then renamed over: a crash mid-write never leaves half a library.
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 1), 'utf8');
  fs.renameSync(temp, file);
}

const settings = () => readJson(SETTINGS, {});
const libraryDir = () => settings().libraryDir || pkg.dataDir;
const libraryFile = () => path.join(libraryDir(), LIBRARY);

const empty = () => ({ format: 1, folders: [], saves: {} });

function load() {
  const lib = readJson(libraryFile(), null);
  if (!lib || typeof lib !== 'object') return empty();
  return {
    format: 1,
    folders: Array.isArray(lib.folders) ? lib.folders.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string') : [],
    saves: lib.saves && typeof lib.saves === 'object' ? lib.saves : {},
  };
}

function store(lib) {
  writeJson(libraryFile(), { ...lib, updated: new Date().toISOString() });
  service.emit('changed', { at: Date.now() });
  return view(lib);
}

const view = (lib) => ({ dir: libraryDir(), file: libraryFile(), folders: lib.folders, saves: lib.saves });

const cleanName = (name, what) => {
  const n = String(name ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  if (!n) throw new Error(`Give the ${what} a name`);
  return n;
};

const folderOf = (lib, id) => (id == null ? null : lib.folders.find((f) => f.id === id) ?? null);

// A folder's id and every folder inside it, at any depth.
function subtree(lib, id) {
  const out = [id];
  for (let i = 0; i < out.length; i += 1) for (const f of lib.folders) if (f.parent === out[i]) out.push(f.id);
  return out;
}

/**
 * @event changed {{ at: number }} The library changed.
 */

/**
 * The library: its folders, and each save's folder and name. A save the library does not list
 * is unfiled and shown under its game name.
 * @returns {object} { dir, file, folders: [{ id, name, parent }], saves: { [save]: { folder, title } } }
 */
export function library() {
  allowed();
  return view(load());
}

/**
 * Makes a folder.
 * @param {string} name Its name.
 * @param {string | null} [parent] The folder it goes in, or null for the top.
 * @returns {object} { folder, library }
 */
export function createFolder(name, parent = null) {
  allowed();
  const lib = load();
  if (parent != null && !folderOf(lib, parent)) throw new Error('That folder is gone');
  const folder = { id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: cleanName(name, 'folder'), parent: parent ?? null };
  lib.folders.push(folder);
  return { folder, library: store(lib) };
}

/**
 * Renames a folder.
 * @param {string} id The folder.
 * @param {string} name Its new name.
 * @returns {object} The library.
 */
export function renameFolder(id, name) {
  allowed();
  const lib = load();
  const f = folderOf(lib, id);
  if (!f) throw new Error('That folder is gone');
  f.name = cleanName(name, 'folder');
  return store(lib);
}

/**
 * Moves a folder into another, or to the top.
 * @param {string} id The folder.
 * @param {string | null} [parent] Where it goes, or null for the top.
 * @returns {object} The library.
 */
export function moveFolder(id, parent = null) {
  allowed();
  const lib = load();
  const f = folderOf(lib, id);
  if (!f) throw new Error('That folder is gone');
  if (parent != null && (!folderOf(lib, parent) || subtree(lib, id).includes(parent))) throw new Error('A folder cannot go inside itself');
  f.parent = parent ?? null;
  return store(lib);
}

/**
 * Deletes folders and every folder inside them. Their saves are not deleted: they become unfiled.
 * @param {string[]} ids The folders.
 * @returns {object} { folders: how many went, unfiled: how many saves, library }
 */
export function deleteFolders(ids) {
  allowed();
  const lib = load();
  const gone = new Set((Array.isArray(ids) ? ids : [ids]).flatMap((id) => (folderOf(lib, id) ? subtree(lib, id) : [])));
  lib.folders = lib.folders.filter((f) => !gone.has(f.id));
  let unfiled = 0;
  for (const s of Object.values(lib.saves)) {
    if (s && gone.has(s.folder)) {
      s.folder = null;
      unfiled += 1;
    }
  }
  return { folders: gone.size, unfiled, library: store(lib) };
}

/**
 * Puts saves in a folder, or takes them out of their folder (null).
 * @param {string[]} saves The saves' game names, such as "ManualSave-12".
 * @param {string | null} [folder] The folder, or null to unfile them.
 * @returns {object} The library.
 */
export function fileSaves(saves, folder = null) {
  allowed();
  const lib = load();
  if (folder != null && !folderOf(lib, folder)) throw new Error('That folder is gone');
  for (const name of Array.isArray(saves) ? saves : [saves]) {
    const key = String(name);
    lib.saves[key] = { ...(lib.saves[key] ?? {}), folder: folder ?? null };
  }
  return store(lib);
}

/**
 * Names a save in Save Manager (the game's own name and the save are not changed). An empty name
 * goes back to showing the game's.
 * @param {string} save The save's game name.
 * @param {string} [title] Its name here; empty for the game's.
 * @returns {object} The library.
 */
export function renameSave(save, title = '') {
  allowed();
  const lib = load();
  const key = String(save);
  const t = String(title ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  lib.saves[key] = { ...(lib.saves[key] ?? { folder: null }), title: t || undefined };
  return store(lib);
}

/**
 * A save made by Save Manager: its name and folder, in one write.
 * @param {string} save The new save's game name.
 * @param {string} title Its name here.
 * @param {string | null} [folder] Its folder, or null for Unfiled.
 * @returns {object} The library.
 */
export function addSave(save, title, folder = null) {
  allowed();
  const lib = load();
  const t = String(title ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  lib.saves[String(save)] = { folder: folder != null && folderOf(lib, folder) ? folder : null, title: t || undefined };
  return store(lib);
}

/**
 * Forgets saves the game no longer has (after a delete, or deleted in the game).
 * @param {string[]} saves Their game names.
 * @returns {object} The library.
 */
export function forget(saves) {
  allowed();
  const lib = load();
  for (const name of Array.isArray(saves) ? saves : [saves]) delete lib.saves[String(name)];
  return store(lib);
}

// ---------- where the library is kept ----------

/**
 * The drives there are, for the library location picker.
 * @returns {string[]} Such as ["C:\\", "D:\\"].
 */
export function drives() {
  allowed();
  const out = [];
  for (let c = 65; c <= 90; c += 1) {
    const d = `${String.fromCharCode(c)}:\\`;
    try {
      fs.accessSync(d);
      out.push(d);
    } catch {
      // no such drive
    }
  }
  return out;
}

/**
 * The picker's shortcuts: the player's Documents and home folders, and Save Manager's own data
 * folder (the default place).
 * @returns {object} { documents, home, default }
 */
export function places() {
  allowed();
  const home = os.homedir();
  const documents = path.join(home, 'Documents');
  return { documents: fs.existsSync(documents) ? documents : home, home, default: pkg.dataDir };
}

/**
 * Makes a folder inside another, for the picker's New folder.
 * @param {string} parent The folder it goes in.
 * @param {string} name Its name.
 * @returns {string} The new folder's full path.
 */
export function makeFolder(parent, name) {
  allowed();
  const n = String(name ?? '').trim();
  if (!n || /[<>:"/\\|?*\x00-\x1f]/.test(n) || /^\.+$/.test(n)) throw new Error('A folder name cannot have < > : " / \\ | ? * in it');
  const dir = path.join(path.resolve(String(parent ?? '')), n);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * The folders inside a folder, for the picker: names only, never files.
 * @param {string} dir A folder, such as "D:\\Backups".
 * @returns {object} { dir, parent, folders: string[], library: whether a library file is there }
 */
export function folders(dir) {
  allowed();
  const d = path.resolve(String(dir ?? ''));
  let names = [];
  try {
    names = fs
      .readdirSync(d, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('$') && !e.name.startsWith('.') && e.name !== 'System Volume Information')
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  } catch (err) {
    throw new Error(`That folder cannot be read (${err.code ?? err.message})`);
  }
  const parent = path.dirname(d);
  return { dir: d, parent: parent === d ? null : parent, folders: names, library: fs.existsSync(path.join(d, LIBRARY)) };
}

/**
 * Keeps the library in another folder. "copy" writes the current library there (a library
 * already there is kept as a .bak); "use" switches to the library already there. null for dir
 * goes back to Save Manager's own data folder.
 * @param {string | null} [dir] The folder, or null for Save Manager's own data folder.
 * @param {string} [mode] "copy" or "use".
 * @returns {object} The library, from its new place.
 */
export function setLibraryDir(dir = null, mode = 'copy') {
  allowed();
  const current = load();
  const target = dir == null ? pkg.dataDir : path.resolve(String(dir));
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new Error(`${target} is not a folder`);
  const file = path.join(target, LIBRARY);
  if (mode === 'use') {
    if (!fs.existsSync(file)) throw new Error(`There is no Save Manager library in ${target}`);
  } else {
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    writeJson(file, { ...current, updated: new Date().toISOString() });
  }
  writeJson(SETTINGS, { ...settings(), libraryDir: dir == null ? null : target });
  service.emit('changed', { at: Date.now() });
  return view(load());
}
