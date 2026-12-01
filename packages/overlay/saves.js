// Saves and loading (#57 step 1, 57b; docs/game-tests.md): the game's list of saves with their
// details, and loading one. Used by the package's game.saves() and game.load() and by the MCP
// tools game_saves and game_load.
//
// What the Saves spike found (2026-11-26, game 2.5):
// - The game's system requests handler, reached through a fresh inkMenuScenario, answers
//   RequestSavesForLoad with every save's name in OnSavesForLoadReady, without the load menu
//   open. REDnode's REDnodeSavesListener script sends that as the game event "saves.list". A
//   save's place in the list is the index LoadSavedGame takes.
// - The details come only as the game's menu asks for them, so they are read from each save
//   folder's metadata.9.json (941 files parse in about 70 ms).
// - LoadSavedGame(index) loads from a game, modded saves included. LoadLastCheckpoint(true) is the
//   game's quick load in a game.
// - Outside a game, LoadSavedGame loaded the world behind a loading screen that never ended (57b's
//   runs, 2026-12-01: from the main menu, and from the opening "press Space" screen before it).
//   So there a load goes through the main menu's own controller as its Load menu does
//   (REDnodeTitleMenu in REDnodeSaves.reds, 0.83.4), and is refused when the main menu is not
//   open. "The last save" there is the newest, index 0, as the game's Continue loads.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const NOT_AT_MAIN_MENU =
  'The game is not at its main menu: on the opening screen, press Space to reach the main menu, then load (or load from inside a game)';

const TYPES = {
  AutoSave: 'auto',
  ManualSave: 'manual',
  QuickSave: 'quick',
  PointOfNoReturnSave: 'point of no return',
  EndGameSave: 'end game',
};

// "14:40:12, 30.11.2026" (the game's timestampString) as a local ISO time, or null. The format
// is the one seen on game 2.5 in English; another language may write it otherwise (unverified).
function timeOf(text) {
  const m = /^(\d{1,2}):(\d{2}):(\d{2}),\s*(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${m[6]}-${pad(m[5])}-${pad(m[4])}T${pad(m[1])}:${m[2]}:${m[3]}`;
}

function typeOf(name) {
  const prefix = /^([A-Za-z]+)-\d+$/.exec(name)?.[1];
  return TYPES[prefix] ?? (prefix ? prefix.toLowerCase() : 'unknown');
}

function savesDir() {
  if (process.env.REDNODE_SAVES_DIR) return process.env.REDNODE_SAVES_DIR;
  return path.join(process.env.USERPROFILE || os.homedir(), 'Saved Games', 'CD Projekt Red', 'Cyberpunk 2077');
}

// One save's details from its folder, or null when the folder has no readable metadata.
// The save's loading screen (a TweakDB id, as a string), which the title screen prepares before a
// load; null when the save's details cannot be read.
function loadingScreenOf(dir, name) {
  try {
    const folder = path.join(dir, name);
    const file = fs.readdirSync(folder).filter((f) => /^metadata\.\d+\.json$/.test(f)).sort().at(-1);
    if (!file) return null;
    const m = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
    const id = (m?.Data?.metadata ?? m?.metadata ?? m)?.initialLoadingScreenID;
    return id === undefined || id === null ? null : String(id);
  } catch {
    return null;
  }
}

function readMetadata(dir, name) {
  const folder = path.join(dir, name);
  let file;
  try {
    file = fs.readdirSync(folder).filter((f) => /^metadata\.\d+\.json$/.test(f)).sort().at(-1);
  } catch {
    return null;
  }
  if (!file) return null;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
    const d = m?.Data?.metadata ?? m?.metadata ?? m;
    let time = timeOf(d.timestampString);
    if (!time) {
      const t = fs.statSync(path.join(folder, file)).mtime;
      time = new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    }
    const p = d.playerPosition;
    return {
      time,
      locationKey: d.locationName || null,
      questKey: d.trackedQuest || null,
      questEntry: d.trackedQuestEntry || null,
      level: Number(d.level) || 0,
      streetCred: Number(d.streetCred) || 0,
      playTime: Math.round(Number(d.playTime) || 0),
      lifePath: d.lifePath || null,
      body: d.bodyGender === 'Female' ? 'wa' : d.bodyGender === 'Male' ? 'ma' : null,
      difficulty: d.difficulty || null,
      version: d.buildPatch || null,
      modded: d.isModded === true,
      pointOfNoReturn: d.isPointOfNoReturn === true,
      endGame: d.isEndGameSave === true,
      playthrough: d.playthroughID || null,
      position: p && Number.isFinite(p.X) ? { x: p.X, y: p.Y, z: p.Z } : null,
    };
  } catch {
    return null;
  }
}

function createSaves({ bridgeCall, uiState, connected, log }) {
  const listWaiters = new Set();
  const stateWaiters = new Set();
  let chain = Promise.resolve();
  const serial = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };

  // Game calls with the references they hand out let go after (rtti.new and rtti.call both).
  async function withRefs(fn) {
    const refs = [];
    const call = async (method, params) => {
      const r = await bridgeCall(method, params);
      if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
      return r;
    };
    try {
      return await fn(call);
    } finally {
      if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
    }
  }

  async function handlerOf(call) {
    const scenario = await call('rtti.new', { class: 'inkMenuScenario', props: {} });
    if (!scenario?.$ref) throw new Error("The game's menu handler is not there: wait for the main menu or a loaded game");
    const h = await call('rtti.call', { self: { $ref: scenario.$ref }, fn: 'GetSystemRequestsHandler' });
    if (!h?.$ref) throw new Error("The game's system requests handler is not there: wait for the main menu or a loaded game");
    return (fn, args = []) => call('rtti.call', { self: { $ref: h.$ref }, fn, args });
  }

  // A game event awaited by a listener's callback ("saves.saved", "saves.deleted"), or a timeout.
  const eventWaiters = new Map(); // event name -> Set<{ resolve, reject }>
  function waitFor(name, ms, what) {
    const p = new Promise((resolve, reject) => {
      const w = { resolve, reject };
      if (!eventWaiters.has(name)) eventWaiters.set(name, new Set());
      eventWaiters.get(name).add(w);
      setTimeout(() => {
        if (eventWaiters.get(name)?.delete(w)) reject(new Error(`The game did not answer ${what} within ${Math.round(ms / 1000)} s`));
      }, ms);
    });
    p.catch(() => {});
    return p;
  }

  async function listenerOf(call) {
    const listener = await call('rtti.new', { class: 'REDnodeSavesListener', props: {} });
    if (!listener?.$ref) throw new Error("REDnode's saves listener script is not loaded (REDnodeSaves.reds, REDnode 0.74.0 or later)");
    return listener;
  }

  // The list's request inside one serial step, so a delete can ask for the list and delete with
  // no other saves call between (the index is the list's).
  async function requestNames(call, on) {
    const listener = await listenerOf(call);
    const got = new Promise((resolve, reject) => {
      const w = { resolve, reject };
      listWaiters.add(w);
      setTimeout(() => {
        if (listWaiters.delete(w)) reject(new Error('The game sent no list of saves within 10 s'));
      }, 10000);
    });
    got.catch(() => {});
    await on('RegisterToCallback', ['OnSavesForLoadReady', { $ref: listener.$ref }, 'OnSavesForLoadReady']);
    try {
      await on('RequestSavesForLoad');
      return await got;
    } finally {
      await on('UnregisterFromCallback', ['OnSavesForLoadReady', { $ref: listener.$ref }, 'OnSavesForLoadReady']).catch(() => {});
    }
  }

  // The game's list of save names, in its order (a name's place is its index). A fresh listener
  // each time: a load drops the game objects REDnode holds.
  function names() {
    if (!connected()) return Promise.reject(new Error('The game is not connected'));
    return serial(() => withRefs(async (call) => requestNames(call, await handlerOf(call))));
  }

  // A save folder's own files: sav.dat's size and the game's screenshot.png (456 x 256).
  function filesOf(dir, name) {
    const folder = path.join(dir, name);
    let size = null;
    try {
      size = fs.statSync(path.join(folder, 'sav.dat')).size;
    } catch {
      // no sav.dat
    }
    const shot = path.join(folder, 'screenshot.png');
    return { size, screenshot: fs.existsSync(shot) ? shot : null };
  }

  // Location and quest names in the game's language, one bridge call for every key.
  async function words(keys) {
    const list = [...new Set(keys.filter((k) => typeof k === 'string' && k))];
    if (!list.length) return new Map();
    const texts = await bridgeCall('loc.text', { keys: list }).catch(() => null);
    return new Map(list.map((k, i) => [k, Array.isArray(texts) && typeof texts[i] === 'string' ? texts[i] : null]));
  }

  // game.saves() and MCP game_saves: { index, name, type, ...details } in the game's order.
  async function list(params = {}) {
    const all = await names();
    const dir = savesDir();
    const limit = Number.isInteger(params.limit) && params.limit > 0 ? params.limit : all.length;
    const shown = all
      .slice(0, limit)
      .map((name, index) => ({ index, name, type: typeOf(name), ...(readMetadata(dir, name) ?? { details: false }), ...filesOf(dir, name) }));
    const text = await words(shown.flatMap((s) => [s.locationKey, s.questKey]));
    for (const s of shown) {
      if ('locationKey' in s) {
        s.location = text.get(s.locationKey) ?? null;
        s.quest = text.get(s.questKey) ?? null;
      }
    }
    return { count: all.length, saves: shown };
  }

  // The host passes each change of the game's state on; a load waits on it.
  function onState(next) {
    for (const w of stateWaiters) w(next);
  }

  // Waits until the game has left the world (when it was in it) and come back to it.
  function backInWorld(startedInWorld, ms) {
    return new Promise((resolve, reject) => {
      let left = !startedInWorld;
      const w = (s) => {
        if (!s.world) left = true;
        if (left && s.world) {
          stateWaiters.delete(w);
          clearTimeout(timer);
          resolve();
        }
      };
      const timer = setTimeout(() => {
        stateWaiters.delete(w);
        reject(new Error(`V was not in the world ${Math.round(ms / 1000)} s after the load call (it may still be loading)`));
      }, ms);
      stateWaiters.add(w);
    });
  }

  // game.load() and MCP game_load: { save: name or index } or { last: true }; waits for the world
  // unless wait is false. who names the caller in the log.
  async function load(params = {}, who = 'a package') {
    if (!connected()) throw new Error('The game is not connected');
    const state = uiState();
    if (!state.mainMenu && !state.world) throw new Error('The game is loading or between screens: wait for the main menu or a loaded game');
    const ms = Math.min(Math.max(Number(params.timeout) || 120, 5), 600) * 1000;
    const startedInWorld = !!state.world;
    if (!startedInWorld) {
      // The opening "press Space" screen counts as the main menu to the game's state, but only the
      // main menu itself can load (REDnodeTitleMenu.IsOpen, from its own controller).
      const open = await bridgeCall('rtti.call', { class: 'REDnodeTitleMenu', fn: 'IsOpen', args: [] }).catch((err) => {
        throw new Error(`REDnode's main menu script did not answer (${err.message}): it needs REDnode 0.83.4's scripts`);
      });
      if (open !== true) throw new Error(NOT_AT_MAIN_MENU);
    }
    let index = null;
    let name = null;
    let how;
    if (params.last === true) {
      if (state.mainMenu) {
        const all = await names();
        if (!all.length) throw new Error('The game has no saves');
        index = 0;
        name = all[0];
        how = 'LoadSavedGame(0), the game\'s Continue';
      } else {
        how = 'LoadLastCheckpoint, the game\'s quick load';
      }
    } else if (typeof params.save === 'number' || typeof params.save === 'string') {
      const all = await names();
      if (typeof params.save === 'number') {
        if (!Number.isInteger(params.save) || params.save < 0 || params.save >= all.length) throw new Error(`No save at index ${params.save}: the game has ${all.length}`);
        index = params.save;
      } else {
        index = all.indexOf(params.save);
        if (index < 0) {
          const near = all.filter((n) => n.toLowerCase().includes(String(params.save).toLowerCase())).slice(0, 5);
          throw new Error(`No save named "${params.save}"${near.length ? `: did you mean ${near.join(', ')}?` : ''}`);
        }
      }
      name = all[index];
      how = `LoadSavedGame(${index})`;
    } else {
      throw new Error('Give save (a name such as "ManualSave-3", or an index from game.saves()) or last: true');
    }
    const arrived = params.wait === false ? null : backInWorld(startedInWorld, ms);
    arrived?.catch(() => {});
    const started = Date.now();
    // Outside a game, through the main menu, as its own Load menu does: the save's loading screen
    // prepared, then the menu's LoadSaveInGame (REDnodeSaves.reds, 0.83.4). The handler's
    // LoadSavedGame there loaded the world behind a loading screen that never ended (57b's runs).
    if (!startedInWorld) {
      const screen = loadingScreenOf(savesDir(), name) ?? '0';
      const loaded = await bridgeCall('rtti.call', { class: 'REDnodeTitleMenu', fn: 'Load', args: [index, screen] }).catch((err) => {
        throw new Error(`The main menu could not load the save (${err.message})`);
      });
      if (loaded !== true) throw new Error(NOT_AT_MAIN_MENU);
      how = `LoadSaveInGame(${index}) through the main menu, its loading screen ${screen} prepared first`;
    } else {
      await withRefs(async (call) => {
        const on = await handlerOf(call);
        if (index === null) {
          if ((await on('HasLastCheckpoint')) !== true) throw new Error('The game has no last save to load');
          await on('LoadLastCheckpoint', [true]);
        } else {
          await on('LoadSavedGame', [index]);
        }
      });
    }
    log(`Saves: ${who} loads ${name ?? 'the last save'} (${how}) from the ${startedInWorld ? 'game' : 'main menu'}`);
    const answer = { save: name, index, from: startedInWorld ? 'game' : 'main menu' };
    if (!arrived) return { ...answer, loading: true };
    await arrived;
    const seconds = +((Date.now() - started) / 1000).toFixed(1);
    log(`Saves: V is in the world ${seconds} s after the load call`);
    return { ...answer, loaded: true, seconds };
  }

  // game.save(): a manual save of the game V is in, as the game's Save menu makes one
  // (ManualSave("ManualSave-")), refused while the game locks saving or has no free slot. Answers
  // once the game says it is saved, with the new save's name from the list asked again.
  async function save(params = {}, who = 'a package') {
    if (!connected()) throw new Error('The game is not connected');
    if (!uiState().world) throw new Error('Saving needs a game: load a save first');
    const locked = await bridgeCall('rtti.call', { class: 'GameInstance', fn: 'IsSavingLocked', args: [{}, { $out: true }] }).catch(() => null);
    if (locked?.result === true) {
      const reasons = [...new Set((locked.out?.locks ?? []).map((l) => l?.reason).filter(Boolean))];
      throw new Error(`The game does not allow saving now${reasons.length ? ` (${reasons.join(', ')})` : ''}: leave combat or the scene and try again`);
    }
    const before = new Set(await names());
    const started = Date.now();
    const result = await serial(() =>
      withRefs(async (call) => {
        const on = await handlerOf(call);
        if ((await on('HasFreeSaveSlot', ['ManualSave-'])) === false) throw new Error('The game has no free manual save slot: delete a manual save first');
        const listener = await listenerOf(call);
        const saved = waitFor('saves.saved', 30000, 'the save');
        await on('RegisterToCallback', ['OnSavingComplete', { $ref: listener.$ref }, 'OnSavingComplete']);
        try {
          await on('ManualSave', ['ManualSave-']);
          return await saved;
        } finally {
          await on('UnregisterFromCallback', ['OnSavingComplete', { $ref: listener.$ref }, 'OnSavingComplete']).catch(() => {});
        }
      }),
    );
    if (!result?.success) {
      const reasons = (result?.locks ?? []).join(', ');
      throw new Error(`The game did not save${reasons ? ` (${reasons})` : ''}`);
    }
    // The new save: a name the list did not have before (the game writes it as it answers).
    let made = null;
    for (let i = 0; i < 20 && !made; i += 1) {
      const now = await names();
      made = now.find((n) => !before.has(n) && /^ManualSave-/.test(n)) ?? null;
      if (!made) await new Promise((r) => setTimeout(r, 250));
    }
    const seconds = +((Date.now() - started) / 1000).toFixed(1);
    log(`Saves: ${who} saved the game as ${made ?? 'a new manual save (not found in the list)'} in ${seconds} s`);
    if (!made) throw new Error('The game saved, but the new save was not in its list within 5 s');
    return { save: made, seconds };
  }

  // game.deleteSave(): a save deleted by the game, as its Load menu deletes one. The list is asked
  // for and the save deleted in one step, so its index is the game's current one; afterwards the
  // list is read again: the save must be gone and every other save still there.
  async function deleteSave(params = {}, who = 'a package') {
    if (!connected()) throw new Error('The game is not connected');
    const state = uiState();
    if (!state.mainMenu && !state.world) throw new Error('The game is loading or between screens: wait for the main menu or a loaded game');
    const name = typeof params.save === 'string' ? params.save : null;
    if (!name) throw new Error('Give save: the name of the save to delete, such as "ManualSave-3"');
    let before = null;
    let index = -1;
    const result = await serial(() =>
      withRefs(async (call) => {
        const on = await handlerOf(call);
        before = await requestNames(call, on);
        index = before.indexOf(name);
        if (index < 0) throw new Error(`No save named "${name}"`);
        const listener = await listenerOf(call);
        const deleted = waitFor('saves.deleted', 10000, 'the delete');
        await on('RegisterToCallback', ['OnSaveDeleted', { $ref: listener.$ref }, 'OnSaveDeleted']);
        try {
          await on('DeleteSavedGame', [index]);
          return await deleted;
        } finally {
          await on('UnregisterFromCallback', ['OnSaveDeleted', { $ref: listener.$ref }, 'OnSaveDeleted']).catch(() => {});
        }
      }),
    );
    if (!result?.result) throw new Error(`The game did not delete ${name}`);
    const after = await names();
    const missing = before.filter((n) => n !== name && !after.includes(n));
    if (missing.length) {
      log(`Saves: WARNING: deleting ${name} (index ${index}) also removed ${missing.join(', ')} from the game's list`);
      throw new Error(`The game's list lost ${missing.join(', ')} as well as ${name}: check the saves`);
    }
    if (after.includes(name)) throw new Error(`${name} is still in the game's list after the delete`);
    log(`Saves: ${who} deleted ${name} (index ${index})`);
    return { deleted: name, index };
  }

  // The plugin's game events: the listener's list, a save made, a save deleted.
  function onGameEvent(m) {
    if (m.name === 'saves.saved' || m.name === 'saves.deleted') {
      let data = null;
      try {
        data = JSON.parse(m.text);
      } catch {
        // unreadable: answered as a failure
      }
      for (const w of eventWaiters.get(m.name) ?? []) w.resolve(data);
      eventWaiters.get(m.name)?.clear();
      return;
    }
    if (m.name !== 'saves.list') return;
    let saves;
    try {
      saves = JSON.parse(m.text);
    } catch (err) {
      log(`Saves: the game's list was unreadable (${err.message})`);
      return;
    }
    for (const w of listWaiters) w.resolve(Array.isArray(saves) ? saves.map(String) : []);
    listWaiters.clear();
  }

  return { list, load, save, deleteSave, names, onGameEvent, onState, savesDir };
}

module.exports = { createSaves, timeOf, typeOf, readMetadata };
