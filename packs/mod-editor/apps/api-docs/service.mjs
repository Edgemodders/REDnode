// API Docs (ME2, docs/mod-editor.md): searches the rednode package's API and the game's API, for
// the API Docs window and for the Mod Editor's F1. Any package may call these functions: they
// only read. The data and the searching are in apidata.mjs, which the Mod Editor's own service
// also imports for its completion (ME3).
import { service } from 'rednode';
import * as data from './apidata.mjs';

/**
 * @event show {{ word: string, at: number }} Look this word up: the Mod Editor's F1.
 */

/**
 * Searches the rednode API and the game API. A dotted query looks inside one name:
 * `world.sp`, `PlayerPuppet.Get`, `api.GameInstance.Get`.
 * @param {string} query What to look for: a name or part of one.
 * @param {object} [options] { source: "all" | "rednode" | "game", limit: number }
 * @returns {object} { query, hits: [{ id, source, name, kind, sig, summary }], total, game: { ready, error } }
 */
export function search(query, options = {}) {
  return data.search(query, options);
}

/**
 * One entry in full: its signatures, doc, examples, members and link, by an id from search.
 * @param {string} id An id from search: "r:world.spawn", "g:PlayerPuppet", "g:PlayerPuppet.GetName".
 * @returns {object | null} The entry, or null when there is none.
 */
export function entry(id) {
  return data.entry(id);
}

/**
 * The one entry a word names, for F1: `world.spawn`, `spawn` after `world.`, a game type or
 * function. Null when the word names nothing or several things equally.
 * @param {string} word The word, with what comes before it after a dot: "world.spawn", "api.GameInstance".
 * @returns {string | null} An id for entry, or null.
 */
export function lookup(word) {
  return data.lookup(word);
}

let pendingShow = null;

/**
 * Shows a word in the API Docs window: the Mod Editor's F1. The window opens itself only through
 * the caller (admin.setOpen); this tells it, or it reads it with takeShow once it opens.
 * @param {string} word The word to look up.
 * @returns {boolean} true
 */
export function show(word) {
  pendingShow = { word: String(word ?? '').slice(0, 200), at: Date.now() };
  service.emit('show', pendingShow);
  return true;
}

/**
 * The word the Mod Editor asked for in the last 15 seconds, once: for the window as it opens.
 * @returns {object | null} { word, at }, or null.
 */
export function takeShow() {
  const s = pendingShow;
  pendingShow = null;
  return s && Date.now() - s.at < 15000 ? s : null;
}

/**
 * What API Docs has read: the rednode API's version and size, and the game API's state.
 * @returns {object} { rednode: { version, entries, top }, game: { version, ready, error, types, functions, file } }
 */
export function info() {
  return data.info();
}

/**
 * Reads the game API now rather than at the first search (it takes a second or two).
 * @returns {object} The same as info.
 */
export function prepare() {
  return data.prepare();
}
