// REDnode overlay host and Tier 2 runtime. See docs/overlay.md and README.md.
//
// Finds packages (folders with a rednode-app.json manifest). A package can be
// an overlay app ("entry", an HTML page), a Node mod ("main", Node code), or
// both. Apps are rendered off-screen with Chromium and their frames streamed
// to the REDnode plugin in the game over a named pipe. The plugin owns window
// placement, focus and dragging; the host replays the plugin's input into the
// right page. Node mods run in mod processes (mods.js, runtime/). Apps and mods
// call the game through the same rednode package, served as rednode://sdk/.
//
// Developers:
//   npm run overlay                          # off-screen, streams to the game
//   npm run overlay -- --window              # normal desktop windows, without the game
//   npm run overlay -- --apps=demo,signal    # open exactly these apps this time
//   npm run overlay -- --hot-reload=off      # do not restart mods when their files change
//   npm run overlay -- --data-dir=<folder>   # settings and positions somewhere else, for tests
//   npm run overlay -- --mcp=on|off          # the kernel MCP server for AI agents (mcp.js)
// Players: the plugin starts the packaged host with the game:
//   REDnode-overlay.exe --apps-dir=<plugin>\apps --parent-pid=<game> --log=<file>

'use strict';

const { app, BrowserWindow, clipboard, ipcMain, nativeImage, protocol, safeStorage, utilityProcess } = require('electron');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { createMods } = require('./mods');
const { createMcp } = require('./mcp');
const { createEditor } = require('./editor');
const zlib = require('node:zlib');
const { createOAuth } = require('./oauth');
const { createServices } = require('./services');
const { createPins } = require('./pins');
const { createPinSets, readPinFile, writePinFile, pinFileOf } = require('./pinsets');
const { scanGame, checkRequires, validRange, satisfies, key: gamefilesKey } = require('./gamefiles');
const { createRedbridge, findRedbridge, compareVersions, NOT_INSTALLED } = require('./redbridge');
const bridgeInstall = require('./bridge-install');
const agentInstall = require('./agent-install');
const appKeysRules = require('./appkeys');
const { createAttached } = require('./attached');
const { createBridgeShare } = require('./bridge-share');
const { hasRemoteFrames, createRouter } = require('./frames');
const { createWindowInput, refusal: boxRefusal } = require('./window-input');
const { createLookup } = require('./gameapi-lookup');
const { createMapPins } = require('./mappins');
const { createSaves } = require('./saves');
const { soundPaksIn, hotToolsLookupMisses, archiveHashes } = require('./archive-index');
const { gameSoundWav, eventSounds, soundIndex: gameSoundIndex } = require('./game-sounds');
const crypto = require('node:crypto');

// REDNODE_OVERLAY_PIPE lets tests use a private pipe instead of the game's.
const PIPE = process.env.REDNODE_OVERLAY_PIPE || '\\\\.\\pipe\\rednode-overlay';
const FPS = 60;
const TYPE_FRAME = 1;
const TYPE_JSON = 2;
const TYPE_RECT = 4; // only the changed part of a window
const TYPE_SHARED = 5; // a GPU texture handle instead of pixels
const VERSION = require('./package.json').version;

// ---------- command line ----------

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const windowed = process.argv.includes('--window');
const chosenApps = arg('apps')?.split(',').filter(Boolean) ?? null;
const parentPid = Number(arg('parent-pid')) || null;
const logFile = arg('log') ?? null;
// Render path: 'gpu' shares Chromium's textures with the game, 'cpu' copies pixels.
// --render overrides the setting saved by the launcher.
const renderArg = arg('render');

// Where apps are found: the apps built into the host, the player's development folders,
// then the apps folder. Packaged, the plugin passes the game's apps folder; in the repo it
// is ./apps. Built-in apps may use host-only calls. The launcher is pinned: always open,
// not listed. The first copy of a package id found wins, so a development copy runs
// instead of the installed one.
const BUILTIN_ROOTS = [
  { dir: path.join(__dirname, 'launcher'), single: true, builtin: true, pinned: true },
  { dir: path.join(__dirname, 'modlog'), single: true, builtin: true },
  { dir: path.join(__dirname, 'manager'), single: true, builtin: true, manager: true },
  // The Welcome window: opened at the first start, until the player closes it once.
  { dir: path.join(__dirname, 'welcome'), single: true, builtin: true },
  // The Connect window (#19): open only while an MCP client waits for the player's answer.
  { dir: path.join(__dirname, 'connect'), single: true, builtin: true, prompt: true },
  { dir: path.join(__dirname, 'keyask'), single: true, builtin: true, prompt: true },
  // The Editor request window (#44): open only while a tool on the PC waits for the player's Allow.
  { dir: path.join(__dirname, 'editorask'), single: true, builtin: true, prompt: true },
  // The Test session window (#57 step 2): open only while an assistant asks for a test session.
  { dir: path.join(__dirname, 'testask'), single: true, builtin: true, prompt: true },
  // The Key binding window: open while the player picks a key for an app (its title bar's Key binding).
  { dir: path.join(__dirname, 'keybind'), single: true, builtin: true, prompt: true },
  // Immersive mode's mark (0.107.4): a small HUD page, open only while a package holds immersive
  // mode, with the TEST mark while an assistant's test session runs and the "F10 to leave" note.
  // A question window in kind (never listed, never hidden), so it shows over the immersive app.
  { dir: path.join(__dirname, 'immersive'), single: true, builtin: true, prompt: true },
  // World pins (#43): the hidden page that draws the pins' labels, open while any pin is dropped.
  { dir: path.join(__dirname, 'pins'), single: true, builtin: true, pins: true },
  // The Pins window (#43, WP3): every pin, Drop a pin here, Go there, the player's pin sets.
  { dir: path.join(__dirname, 'pinwindow'), single: true, builtin: true },
  // The Console (O12): a page and a Node mod. Packaged, it sits outside app.asar, in
  // resources/, so its mod's worker thread loads it as plain files.
  { dir: app.isPackaged ? path.join(process.resourcesPath, 'console') : path.join(__dirname, 'console'), single: true, builtin: true },
];
// --apps-dir may list several folders, separated by ";", for example REDnode's
// examples and another repo's packages during development.
const INSTALLED_ROOTS = (arg('apps-dir') ?? path.join(__dirname, 'apps'))
  .split(';')
  .filter(Boolean)
  .map((dir) => ({ dir }));
// REDnode's own apps folder, outside the game (%LOCALAPPDATA%\REDnode\apps), where the Mod
// Manager's Get REDagent puts REDagent. Scanned last, so a copy in the game's apps folder wins.
const OWN_ROOTS = [{ dir: agentInstall.ownAppsRoot(), own: true }];
const APP_ROOTS = [...BUILTIN_ROOTS, ...INSTALLED_ROOTS, ...OWN_ROOTS];

// ---------- development folders (#16) ----------
//
// Folders in the modder's own projects that REDnode also scans and watches, with hot
// reload, kept in settings.devFolders. A folder is a package itself (it holds
// rednode-app.json) or holds packages, as the apps folder does. They are set from the
// launcher's Settings drawer (Developer mode) and take effect at once.

function devFolders() {
  return Array.isArray(settings.devFolders) ? settings.devFolders.filter((d) => typeof d === 'string') : [];
}

function setRoots() {
  APP_ROOTS.splice(0, APP_ROOTS.length, ...BUILTIN_ROOTS, ...devFolders().map((dir) => ({ dir, dev: true })), ...INSTALLED_ROOTS, ...OWN_ROOTS);
}

// The package folders a root holds: itself when it is a package, else its subfolders.
function packageDirsOf(root) {
  if (root.single) return [root.dir];
  if (!fs.existsSync(root.dir)) return [];
  if (fs.existsSync(path.join(root.dir, 'rednode-app.json'))) return [root.dir];
  return fs.readdirSync(root.dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root.dir, d.name));
}

// Copies of a package that another copy hides: id -> [folders], for the Mod Manager.
const hiddenCopies = new Map();
const reportedHidden = new Set(); // "id|folder", so each is logged once
function noteHidden(id, dir, by) {
  if (!hiddenCopies.has(id)) hiddenCopies.set(id, []);
  if (!hiddenCopies.get(id).includes(dir)) hiddenCopies.get(id).push(dir);
  const key = `${id}|${dir}`;
  if (!reportedHidden.has(key)) {
    reportedHidden.add(key);
    log(`Skipped ${dir}: package "${id}" is already loaded from ${by}`);
  }
}

// Checks a folder the player adds: a full path to a folder that exists, not one REDnode
// already watches. Windows' Copy as path adds quotes; they are dropped.
function checkDevFolder(input) {
  const dir = path.resolve(String(input ?? '').trim().replace(/^"(.*)"$/, '$1'));
  if (!String(input ?? '').trim() || !path.isAbsolute(String(input).trim().replace(/^"(.*)"$/, '$1'))) {
    throw new Error('Give the full path of a folder, such as E:\\Modding\\MyMod');
  }
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`No folder at ${dir}`);
  const same = (a, b) => path.relative(a, b) === '' || (!path.relative(a, b).startsWith('..') && !path.isAbsolute(path.relative(a, b)));
  for (const root of [...INSTALLED_ROOTS, ...OWN_ROOTS, ...devFolders().map((d) => ({ dir: d }))]) {
    if (same(root.dir, dir)) throw new Error(`REDnode already watches ${dir}${root.dir !== dir ? ` (it is inside ${root.dir})` : ''}`);
  }
  return dir;
}

function devFolderList() {
  return devFolders().map((dir) => {
    const exists = fs.existsSync(dir);
    const packages = exists ? packageDirsOf({ dir }).filter((d) => fs.existsSync(path.join(d, 'rednode-app.json'))).length : 0;
    return { dir, exists, packages };
  });
}

// Adds or removes a folder, then looks at every folder again: the packages there start,
// and a development copy takes over from its installed copy (or hands back to it).
function changeDevFolders(op, input) {
  const list = devFolders();
  if (op === 'add') {
    const dir = checkDevFolder(input);
    settings.devFolders = [...list, dir];
    log(`Development folder added: ${dir}`);
  } else if (op === 'remove') {
    const dir = String(input ?? '');
    if (!list.includes(dir)) throw new Error(`Not a development folder: ${dir}`);
    settings.devFolders = list.filter((d) => d !== dir);
    log(`Development folder removed: ${dir}`);
  } else return devFolderList();
  writeJson('settings.json', settings);
  setRoots();
  rewatchAppRoots();
  rescanApps();
  return devFolderList();
}
// What a package may ask for in its manifest's "permissions"; the player grants each in the launcher.
const PERMISSIONS = {
  mcp: "REDnode's tools for AI agents (the kernel MCP server)",
  agent: 'questions to the AI assistant (REDagent); each answer costs you a little',
  bridge: "REDbridge, WolvenKit's engine: reads the game's archives and files, and can write files where the package asks",
  front: "staying above other packages' windows, with REDnode's own tools",
  solo: "hiding every other package's windows while it asks (solo mode)",
  // Immersive mode (0.107.4, the owner's ask after the phone in V's hand): only its own windows show,
  // REDnode's launcher and tools hidden too, until it ends. F10 always ends it.
  immersive: "showing only its own windows, with REDnode's launcher and tools hidden too, until it ends (immersive mode; F10 always ends it)",
  // N2d (#24): world.observer, for an editor's free camera. One package at a time; given back when it stops.
  stream: "making the game load the world around another point than V, such as an editor's camera: while it is on, V's own area may unload around V",
  archives: "swapping archives in the game's mod folder while the game runs (hot-loading)",
  saves: 'loading, making and deleting saves: a load leaves the game you are in (what you have not saved is lost), and a deleted save cannot be brought back',
  // The Admin Tools pack (Task Manager, Tools Manager) and other admin packages: the
  // host's tasks and tools calls (fromAdmin). The Mod Manager and launcher show a warning under it.
  admin: "managing REDnode: what every package costs, ending or restarting any package, and switching AI assistants' tools on and off",
};
// "keys:<service>" (#23, K3): one of the player's shared keys, such as "keys:anthropic", read
// with secrets.shared and asked for with secrets.askShared.
const KEYS_PERMISSION = /^keys:([a-z0-9][a-z0-9-]{0,39})$/;
const KEY_NAMES = { anthropic: 'Anthropic', gemini: 'Google Gemini', openai: 'OpenAI', elevenlabs: 'ElevenLabs', tripo: 'Tripo' };
const serviceName = (service) => KEY_NAMES[service] ?? service;
function permissionWhat(name) {
  const k = KEYS_PERMISSION.exec(name);
  return k ? `your ${serviceName(k[1])} key, shared with every EDGE tool (calls with it may cost you)` : PERMISSIONS[name];
}
const isPermission = (name) => typeof name === 'string' && (name in PERMISSIONS || KEYS_PERMISSION.test(name));
// The test session box an assistant needs to grant or withdraw a permission through window_input
// (0.106.0). What reaches the player's keys, REDnode's tools, the paid assistant or REDnode's own
// management is the player's alone in any session, since a grant outlasts the session.
function permissionNeed(name, id = null) {
  if (name === 'mcp' || name === 'agent' || name === 'admin' || KEYS_PERMISSION.test(String(name))) return 'player';
  if (name === 'bridge') return 'code';
  if (name === 'saves') return 'saves';
  // A call to another package's tools hands those tools over: as strong as the package that answers.
  if (String(name).startsWith('call:')) {
    const provider = callSummary(id, String(name).slice(5)).provider;
    return !provider || strongPackage(apps.get(provider)) ? 'player' : 'mods';
  }
  return 'mods'; // front, solo, stream, archives
}
// A package an assistant may never reach through a debugger or a granted call: part of REDnode,
// a question window, an admin package, an assistant, or a holder of the player's keys.
function strongPackage(entry) {
  if (!entry) return true;
  const m = entry.manifest;
  const perms = m.permissions ?? [];
  return !!(entry.builtin || entry.prompt || entry.pins || perms.includes('admin') || perms.includes('agent') || perms.includes('mcp') ||
    perms.some((p) => KEYS_PERMISSION.test(p)) || (m.provides ?? []).includes('agent'));
}
// A change a page asks for while an assistant's window_input runs in it: refused unless that
// call's test session boxes cover it. The page's own guards come first; this catches a control
// that was never marked.
function assistRefusal(event, need, what) {
  const w = windowFor(event.sender);
  if (!w || !w.assistInput) return;
  const why = boxRefusal(need, w.assistBoxes ?? new Set());
  if (why) {
    log(`Window input: refused ${what} in ${w.app.manifest.id}: ${why}`);
    throw new Error(`An assistant's input may not ${what}: ${why}`);
  }
}
// What a package may offer other packages in its manifest's "provides": "agent" (the host's
// own broker, REDagent), or any other role name (#20), answered by the package's service
// file and reached with use("voice") in the rednode package.
const ROLE_NAME = /^[a-z][a-z0-9-]{0,31}$/;
// A manifest's "calls" entry (#22): a package id or a role, a dot, an exported function's name.
const CALL_NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;
// The UI kit, served to every app as rednode://ui/rednode-ui.js.
const UI_DIR = app.isPackaged ? path.join(__dirname, 'ui') : path.join(__dirname, '..', 'ui', 'src');
// The rednode package (built from packages/rednode), served to apps as rednode://sdk/index.js
// and loaded by mods for `import ... from "rednode"`. Packaged, it and the mod runtime sit
// outside app.asar, in resources/, so worker threads can load them as normal files.
const SDK_DIR = app.isPackaged ? path.join(process.resourcesPath, 'sdk') : path.join(__dirname, '..', 'rednode', 'dist');
const RUNTIME_DIR = app.isPackaged ? path.join(process.resourcesPath, 'runtime') : path.join(__dirname, 'runtime');
// The page that shows windows built by Node mods.
const BUILDER_DIR = path.join(__dirname, 'builder');
// Restart a mod, or reload an app's page, when its files change. On for developers;
// for players a launcher switch, off by default. --hot-reload=on|off overrides both.
const hotReloadArg = arg('hot-reload');
// The kernel MCP server (mcp.js): on for developers; for players a launcher switch,
// off by default. --mcp=on|off overrides both.
const mcpArg = arg('mcp');
// Port 41820 belongs to the game's REDnode, the packaged host the game starts (never with
// --data-dir): Claude Code and the EDGE plugin reach it there. Any other host (run from the repo,
// or packaged but started by a test with --data-dir) uses 41821, so one left running cannot take
// the game's port (a test host left running since the evening before did, on 2026-11-04);
// --mcp-port=<n> picks another.
const MCP_PORT = Number(arg('mcp-port')) || (app.isPackaged && !arg('data-dir') ? 41820 : 41821);
// Game API types and notes for gameapi_lookup. Packaged, they sit in resources/gameapi.
const GAMEAPI_DIR = app.isPackaged ? path.join(process.resourcesPath, 'gameapi') : null;
const TYPES_FILE = GAMEAPI_DIR
  ? path.join(GAMEAPI_DIR, 'game.d.ts')
  : path.join(__dirname, '..', 'rednode', 'src', 'generated', 'game.d.ts');
const NOTES_DIR = GAMEAPI_DIR ? path.join(GAMEAPI_DIR, 'notes') : path.join(__dirname, '..', '..', 'gameapi', 'notes');

// ---------- logging ----------

function log(...args) {
  const line = `${new Date().toTimeString().slice(0, 8)} ${args.join(' ')}`; // local time, like the player's clock
  console.log(line);
  if (logFile) {
    try {
      fs.appendFileSync(logFile, `${line}\n`);
    } catch {
      // the log is best effort
    }
  }
}

// ---------- one host at a time ----------

// --data-dir keeps settings, positions and the single-instance lock in another
// folder, so a test host can run beside a player's.
if (arg('data-dir')) app.setPath('userData', path.resolve(arg('data-dir')));

if (!app.requestSingleInstanceLock()) {
  log('Another REDnode overlay host is already running. Exiting.');
  app.exit(0);
  return; // CommonJS allows a top-level return: nothing below runs
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'rednode', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
// Page pixels must match frame pixels, whatever the desktop scaling is.
app.commandLine.appendSwitch('force-device-scale-factor', '1');

// ---------- state ----------

let socket = null;
let connected = false;
let mode = 'passive';
let writable = true;
// window id -> { image, dirty } waiting for the pipe: the newest image and the
// union of every area that changed since the last send.
const pendingFrames = new Map();
let frames = 0;
let bytes = 0;

const pending = new Map(); // request id -> { resolve, reject, timer }
let nextRequestId = 1;

// What the game shows, from the plugin's ui-state events. Sent to apps and mods as
// {event: 'state'} whenever it, the link or the overlay mode changes. Until the plugin's
// first one, the main menu with no world: a mod linked while the game starts must not
// take it for a loaded save (#25).
let uiState = { menu: false, photoMode: false, scene: false, mainMenu: true, world: false, pauseMenu: false, loading: true };
let lastStateJson = '';

/** Node mods (mods.js), created when the app is ready. */
let mods = null;
let services = null; // the service router (SV1), services.js
/** The kernel MCP server (mcp.js), created when the app is ready. */
let mcp = null;
let editor = null; // the editor channel (#17), editor.js
/** The plugin's newest perf report, for the MCP perf tool. */
let lastGamePerf = null;
/** Windows built by Node mods, by key '<mod id>~<window id>': { modId, win, spec } */
const built = new Map();
let hotReload = false;
const watchers = new Map(); // package id -> fs.FSWatcher

/** Installed apps by id: { manifest, dir, builtin, pinned } */
const apps = new Map();
/** Open windows by window id: { id, app, win, dragRegions } */
const windows = new Map();
/** Frames sent per window since the last perf report. */
const windowStats = new Map();
let nextWindowId = 1;

// ---------- settings and saved positions (in the host's user data folder) ----------

const dataFile = (name) => path.join(app.getPath('userData'), name);
function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(dataFile(name), 'utf8'));
  } catch {
    return fallback;
  }
}
const writers = new Map();
function writeJson(name, value) {
  clearTimeout(writers.get(name));
  writers.set(
    name,
    setTimeout(() => {
      try {
        fs.mkdirSync(path.dirname(dataFile(name)), { recursive: true });
        fs.writeFileSync(dataFile(name), JSON.stringify(value, null, 2));
      } catch (err) {
        log(`Could not save ${name}: ${err.message}`);
      }
    }, 300),
  );
}
let positions = {};
let settings = { apps: {} }; // apps: { [id]: { open, shared } }, renderPath: 'gpu' | 'cpu', hotReload, theme

// ---------- fewer processes (under Proton) ----------
// Under Wine every Electron process costs about 600 MB, against about 80 MB on Windows
// (docs/linux.md, "The overlay's memory under Proton"). With fewer processes on, app pages
// share one renderer (Chromium's process-per-site: every app page is file://, one site),
// the network service runs inside the host, and Node mods share one mod process unless the
// player set one apart or it asks for "isolation": "process". "fewProcesses" in
// settings.json: "auto" (the default: on under Wine), "on" or "off". Chromium takes its
// switches only before the app is ready, so the setting is read here, ahead of the rest.
const FEW_PROCESSES_SETTING = readJson('settings.json', {}).fewProcesses ?? 'auto';
const fewProcesses = FEW_PROCESSES_SETTING === 'on' || (FEW_PROCESSES_SETTING !== 'off' && bridgeInstall.underWine());
if (fewProcesses) {
  app.commandLine.appendSwitch('process-per-site');
  app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
}
/** Whether a Node mod runs in the shared mod process: the player's choice, else shared with fewer processes. */
const modShared = (id) => settings.apps[id]?.shared ?? fewProcesses;
// UI kit themes the player can pick in the launcher. Every page using the kit follows it.
const THEMES = ['rednode', 'hud', 'edge'];
// Renamed on 2026-10-13: "game" is now HUD red ("hud"), "yellow" is EDGE ("edge").
const OLD_THEMES = { game: 'hud', yellow: 'edge' };
const themeName = (name) => OLD_THEMES[name] ?? name;
const theme = () => (THEMES.includes(themeName(settings.theme)) ? themeName(settings.theme) : 'rednode');
let renderPath = 'gpu';

// GPU-shared frames the game has not finished with yet: frame id -> { texture, windowId, at }.
const sharedFrames = new Map();
let nextFrameId = 1;

// ---------- app discovery ----------

const ANCHORS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
// Game states a window can hide with (manifest hideWith). The plugin reads them from the game.
// loading (0.107.0): a loading screen, from a load (V not in the world) or fast travel's.
const HIDE_WITH = ['menu', 'photo-mode', 'scene', 'main-menu', 'loading'];

// The audio files the Sound API plays (sound.play, a manifest's "sounds").
const SOUND_TYPES = new Set(['.wav', '.ogg', '.mp3', '.flac']);

function readManifest(dir) {
  const file = path.join(dir, 'rednode-app.json');
  if (!fs.existsSync(file)) return null;
  let m;
  try {
    m = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${file}: not valid JSON (${err.message})`);
  }
  const problems = [];
  if (typeof m.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(m.id)) problems.push('id must be lowercase letters, digits, - or _');
  if (m.entry === undefined && m.main === undefined && m.service === undefined) {
    problems.push('needs "entry" (an HTML page), "main" (Node code), "service" (functions for other packages) or more than one');
  }
  if (m.entry !== undefined && (typeof m.entry !== 'string' || !fs.existsSync(path.join(dir, m.entry)))) {
    problems.push(`entry "${m.entry}" not found`);
  }
  if (m.main !== undefined && (typeof m.main !== 'string' || !fs.existsSync(path.join(dir, m.main)))) {
    problems.push(`main "${m.main}" not found`);
  }
  if (m.service !== undefined) {
    if (typeof m.service !== 'string' || !fs.existsSync(path.join(dir, m.service))) problems.push(`service "${m.service}" not found`);
    else if (!/\.(mjs|js)$/i.test(m.service)) problems.push('service must be a .mjs or .js module');
  }
  if (m.entry !== undefined) {
    for (const k of ['width', 'height']) {
      if (!Number.isInteger(m[k]) || m[k] < 1 || m[k] > 4096) problems.push(`${k} must be a whole number from 1 to 4096`);
    }
  }
  if (m.resizable !== undefined && typeof m.resizable !== 'boolean') problems.push('resizable must be true or false');
  if (m.fill !== undefined && m.fill !== 'screen') problems.push('fill must be "screen"');
  if (m.fill === 'screen' && m.resizable === true) problems.push('a window that fills the screen cannot also be resizable');
  for (const k of ['minWidth', 'minHeight']) {
    if (m[k] !== undefined && (!Number.isInteger(m[k]) || m[k] < 1 || m[k] > 4096)) problems.push(`${k} must be a whole number from 1 to 4096`);
  }
  if (m.isolation !== undefined && !['process', 'any'].includes(m.isolation)) problems.push('isolation must be process or any');
  if (m.permissions !== undefined && (!Array.isArray(m.permissions) || m.permissions.some((p) => !isPermission(p)))) {
    problems.push(`permissions must be a list of ${Object.keys(PERMISSIONS).join(', ')}, or keys:<service> such as keys:anthropic`);
  }
  if (m.provides !== undefined) {
    if (!Array.isArray(m.provides) || m.provides.some((p) => typeof p !== 'string' || !ROLE_NAME.test(p))) {
      problems.push('provides must be a list of role names, such as ["voice"]: lowercase letters, digits and -');
    } else if (m.provides.some((p) => p !== 'agent') && m.service === undefined) {
      problems.push('a package that provides a role answers it with its service file: add "service"');
    }
  }
  // #22: the other packages' tools this one calls, as "<package>.<function>" or "<role>.<function>".
  if (m.calls !== undefined && (!Array.isArray(m.calls) || m.calls.some((c) => typeof c !== 'string' || !CALL_NAME.test(c)))) {
    problems.push('calls must be a list of "<package>.<function>" or "<role>.<function>", such as ["voice.speak"]');
  }
  if (m.anchor !== undefined && !ANCHORS.includes(m.anchor)) problems.push(`anchor must be one of ${ANCHORS.join(', ')}`);
  if (m.kind !== undefined && !['window', 'hud'].includes(m.kind)) problems.push('kind must be window or hud');
  if (m.hideWith !== undefined && (!Array.isArray(m.hideWith) || m.hideWith.some((h) => !HIDE_WITH.includes(h)))) {
    problems.push(`hideWith must be a list of ${HIDE_WITH.join(', ')}`);
  }
  if (m.requires !== undefined) {
    if (typeof m.requires !== 'object' || m.requires === null || Array.isArray(m.requires)) {
      problems.push('requires must be an object of names and version ranges, such as { "codeware": ">=1.16" }');
    } else {
      for (const [name, range] of Object.entries(m.requires)) {
        if (!validRange(range)) problems.push(`requires "${name}": "${range}" is not a version range (such as ">=1.16", "^1.2" or "*")`);
      }
    }
  }
  if (m.sounds !== undefined) {
    if (typeof m.sounds !== 'object' || m.sounds === null || Array.isArray(m.sounds)) {
      problems.push('sounds must be an object of names and files, such as { "alarm": "sounds/alarm.ogg" }');
    } else {
      for (const [name, s] of Object.entries(m.sounds)) {
        const f = typeof s === 'string' ? s : s?.file;
        if (typeof f !== 'string') problems.push(`sounds "${name}" needs a file`);
        else if (!SOUND_TYPES.has(path.extname(f).toLowerCase())) problems.push(`sounds "${name}": ${f} is not .wav, .ogg, .mp3 or .flac`);
        else if (!fs.existsSync(path.join(dir, f))) problems.push(`sounds "${name}": ${f} not found`);
      }
    }
  }
  if (problems.length) throw new Error(`${file}: ${problems.join('; ')}`);
  return {
    id: m.id,
    name: typeof m.name === 'string' ? m.name : m.id,
    version: typeof m.version === 'string' ? m.version : '',
    author: typeof m.author === 'string' ? m.author : '',
    description: typeof m.description === 'string' ? m.description : '',
    entry: m.entry ?? null,
    main: m.main ?? null,
    service: m.service ?? null,
    isolation: m.isolation ?? 'any',
    permissions: m.permissions ?? [],
    provides: m.provides ?? [],
    calls: [...new Set(m.calls ?? [])],
    kind: m.kind ?? 'window',
    sounds: m.sounds ?? {},
    width: m.width,
    height: m.height,
    // A resizable window gets a grip in its corner (the UI kit's rn-window); the smallest size defaults to the manifest's, at most 320 x 200.
    resizable: m.resizable === true && (m.kind ?? 'window') === 'window',
    // "fill": "screen" (#32): the page covers the whole game view at any aspect ratio, sized by the host from the plugin's
    // screen event (1080 high, as wide as the view in reference pixels), at the top-left, not draggable, no saved place.
    fill: m.fill === 'screen' ? 'screen' : null,
    minWidth: Math.min(m.minWidth ?? Math.min(m.width ?? 320, 320), m.width ?? 4096),
    minHeight: Math.min(m.minHeight ?? Math.min(m.height ?? 200, 200), m.height ?? 4096),
    anchor: m.anchor ?? 'top-left',
    x: Number(m.x) || 0,
    y: Number(m.y) || 0,
    hideWith: m.hideWith ?? [],
    requires: m.requires ?? {},
    open: m.open !== false,
    // N2 (#24): the world node registry starts with the game while this package is switched on,
    // so it knows the sectors from the first load (it otherwise starts at the first world call).
    worldNodes: m.worldNodes === true,
  };
}

/** What the Mod Manager shows of a package's service: each function, described (SV2). */
function serviceSummary(id, file) {
  const offer = services?.offer(id);
  if (!offer) return { file, ready: false, functions: [] };
  return {
    file,
    ready: true,
    functions: offer.functions.map((name) => {
      const f = offer.descriptor?.functions?.[name];
      return {
        name,
        description: f?.description ?? '',
        params: (f?.params ?? []).map((p) => ({ name: p.name, type: p.type, optional: p.optional, description: p.description })),
        returns: f?.returns?.type ?? null,
        tool: !!f?.tool,
        readonly: !!f?.readonly,
        checked: !!f?.checked,
        deprecated: f?.deprecated ?? null,
      };
    }),
    events: Object.keys(offer.descriptor?.events ?? {}),
  };
}

/** Whether a package runs a Node mod: it has a main, a service file (SV1) or both. */
const isMod = (m) => !!(m.main || m.service);

// ---------- what the game has installed (W2: "requires") ----------

// The game folder: the packaged host sits in <game>/red4ext/plugins/REDnode/host.
// Started by hand, --game=<folder> or REDNODE_GAME_DIR, else the default Steam path.
const GAME_DIR = (() => {
  const given = arg('game') ?? process.env.REDNODE_GAME_DIR;
  if (given) return given;
  if (app.isPackaged) {
    const dir = path.resolve(path.dirname(process.execPath), '..', '..', '..', '..');
    if (fs.existsSync(path.join(dir, 'red4ext'))) return dir;
  }
  const steam = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Cyberpunk 2077';
  return fs.existsSync(steam) ? steam : null;
})();

// REDbridge, shared by the packages with the "bridge" permission (kernel.bridge()).
// "bridgeTest": "clean" in settings.json (set by hand, for the W3 test) sees only the copy
// REDnode fetched and only a per-user .NET, as on a PC without VS Code.
const redbridge = createRedbridge({
  log,
  gameDir: () => GAME_DIR,
  configured: () => settings.redbridge,
  clean: () => settings.bridgeTest === 'clean',
  changed: () => notifyLauncher(),
});
// The same REDbridge for the MCP servers the host runs (#40, bridge-share.js), on a port and
// token of its own, given to each in its environment.
const bridgeShare = createBridgeShare({ call: (method, params) => redbridge.call(method, params), log });
// #63: the world's cooked map pins, read through REDbridge at the first lookup by name.
const mapPins = createMapPins({ call: (method, params) => redbridge.call(method, params), log });

// EDGEmat's MCP server (E1, attached.js), shipped in resources/edgemat: its tools for
// in-game assistants, such as REDagent, as edgemat__<tool>. "edgematTools": "all" in
// settings.json lists them to desktop assistants too (Claude Code gets EDGEmat from EDGEchat).
const EDGEMAT_DIR = (() => {
  if (app.isPackaged) return path.join(process.resourcesPath, 'edgemat');
  try {
    return path.dirname(require.resolve('@edgemodders/edgemat-mcp/package.json'));
  } catch {
    return null;
  }
})();
const edgemat = createAttached({
  id: 'edgemat',
  name: 'EDGEmat',
  script: () => EDGEMAT_DIR && path.join(EDGEMAT_DIR, app.isPackaged ? 'server.cjs' : path.join('dist', 'server.cjs')),
  env: async () => {
    const env = {};
    if (GAME_DIR) env.EDGEMAT_GAME_PATH = GAME_DIR;
    // REDnode's REDbridge, shared (#40): EDGEmat's server sends its calls to the host and
    // starts no REDbridge of its own. "edgematBridge": "own" in the settings gives it its own,
    // as before (and an EDGEmat older than 0.3.2 ignores the variables and starts its own).
    if (settings.edgematBridge !== 'own') {
      try {
        Object.assign(env, await bridgeShare.grant('EDGEmat'));
      } catch (err) {
        log(`EDGEmat tools: the shared REDbridge could not start (${err.message}); EDGEmat starts its own`);
      }
    }
    const b = redbridge.status();
    if (b.exe) env.REDBRIDGE_EXE = b.exe;
    // A per-user .NET 10 goes to EDGEmat's server and its REDbridge only, as to REDnode's own.
    const runtime = bridgeInstall.dotnet10(settings.bridgeTest === 'clean');
    if (runtime && !runtime.machine) env.DOTNET_ROOT = runtime.root;
    return env;
  },
  // Every other tool (mat_edit, mat_apply, mat_generate, mat_from_image, mat_library, mat_desk) asks first.
  reads: new Set(['mat_templates', 'mat_microblends', 'mat_colors', 'mat_describe', 'mat_find']),
  version: VERSION,
  log,
  ended: () => bridgeShare.revoke('EDGEmat'),
});

// EDGEhack's MCP server (H4.6, EDGEhack's quickhack editor), shipped in resources/edgehack when the
// build found it: its tools for in-game assistants as edgehack__hack_*. With no project, a quickhack
// an assistant makes goes on EDGEhack's Desk (%LOCALAPPDATA%\EDGEhack\desk), which EDGEhack in VS Code
// lists; hack_try reaches the game through REDnode's editor channel, after the player's Allow.
// "edgehackTools": "all" lists them to desktop assistants too (Claude Code gets EDGEhack from
// EDGEchat or EDGEhack's Connect an Assistant). In a dev run, EDGEHACK_MCP_DIR or the sibling repo.
const EDGEHACK_DIR = (() => {
  if (app.isPackaged) return path.join(process.resourcesPath, 'edgehack');
  for (const dir of [process.env.EDGEHACK_MCP_DIR, path.join(__dirname, '..', '..', '..', 'EDGEhack', 'packages', 'edgehack-mcp')]) {
    if (dir && fs.existsSync(path.join(dir, 'dist', 'server.cjs'))) return dir;
  }
  try {
    return path.dirname(require.resolve('@edgemodders/edgehack-mcp/package.json'));
  } catch {
    return null;
  }
})();
const edgehack = createAttached({
  id: 'edgehack',
  name: 'EDGEhack',
  script: () => EDGEHACK_DIR && path.join(EDGEHACK_DIR, app.isPackaged ? 'server.cjs' : path.join('dist', 'server.cjs')),
  env: async () => {
    const env = {};
    if (GAME_DIR) env.EDGEHACK_GAME_PATH = GAME_DIR;
    // A scratch Desk for checks; players have none set, so EDGEhack's own Desk is used.
    if (process.env.EDGEHACK_DESK) env.EDGEHACK_DESK = process.env.EDGEHACK_DESK;
    // REDnode's REDbridge, shared (#40), as EDGEmat's: no second REDbridge beside the game's.
    if (settings.edgehackBridge !== 'own') {
      try {
        Object.assign(env, await bridgeShare.grant('EDGEhack'));
      } catch (err) {
        log(`EDGEhack tools: the shared REDbridge could not start (${err.message}); EDGEhack starts its own`);
      }
    }
    const b = redbridge.status();
    if (b.exe) env.REDBRIDGE_EXE = b.exe;
    const runtime = bridgeInstall.dotnet10(settings.bridgeTest === 'clean');
    if (runtime && !runtime.machine) env.DOTNET_ROOT = runtime.root;
    return env;
  },
  // hack_new, hack_edit, hack_script, hack_pack and hack_try ask first.
  reads: new Set(['hack_find', 'hack_describe', 'hack_effects']),
  version: VERSION,
  log,
  ended: () => bridgeShare.revoke('EDGEhack'),
});

const ATTACHED = [edgemat, edgehack];
// Whether an assistant sees an attached server's tools: in-game ones always, desktop ones by its
// setting ("edgematTools" or "edgehackTools": "all"). Without a server, whether it sees any.
const seesAttached = (who, a) => who?.kind === 'package' || (a ? settings[`${a.id}Tools`] === 'all' : ATTACHED.some((x) => settings[`${x.id}Tools`] === 'all'));

// ---------- getting REDbridge from the Mod Manager (W3) ----------

// An update made while REDbridge ran from the old copy left that copy behind; it goes
// now, before REDbridge starts. Only REDnode's own copies, never EDGEdeck's or REDcode's.
{
  const own = findRedbridge(undefined, true);
  if (own) bridgeInstall.removeOlder(path.basename(path.dirname(own.exe)), log);
}

let bridgeJob = null; // { step, version, received, total, error } while getting it, or its failure
let bridgeLatest = null; // the newest release on GitHub, once asked this session
let bridgeAsking = null;
let bridgeNotified = 0;
let bridgePeeked = false; // asked GitHub for the newest release's size, for the button's text

/** The newest REDbridge release, asked of GitHub once a session. */
function latestBridge() {
  bridgeAsking ??= bridgeInstall.latestRelease().then(
    (rel) => {
      bridgeLatest = rel;
      log(`REDbridge: the newest release is ${rel.version} (${rel.asset})`);
      notifyLauncher();
      return rel;
    },
    (err) => {
      bridgeAsking = null; // ask again next time
      throw err;
    },
  );
  return bridgeAsking;
}

/** REDbridge's state for the Mod Manager: where it is, its .NET, the newest release, a job. */
function bridgeInfo() {
  const s = redbridge.status();
  // The Mod Manager's text names the version and size before the player presses Get.
  if (!s.found && !bridgeLatest && !bridgePeeked) {
    bridgePeeked = true;
    latestBridge().catch((err) => log(`REDbridge: could not ask GitHub for the newest release: ${err.message}`));
  }
  // Compared with the newest copy on disk, not the running one: after an update the old
  // copy runs until no call waits, and the update must not be offered again meanwhile.
  const have = s.newest?.version ?? s.version;
  const newer = bridgeLatest && s.found && have && compareVersions(bridgeLatest.version, have) > 0;
  return {
    ...s,
    latest: bridgeLatest ? { version: bridgeLatest.version, size: bridgeLatest.size } : null,
    update: newer ? bridgeLatest.version : null,
    // A newer copy is on disk and takes over once the running one finishes its calls.
    next: s.running && s.newest?.version && s.version && compareVersions(s.newest.version, s.version) > 0 ? s.newest : null,
    job: bridgeJob,
  };
}

function bridgeProgress(patch) {
  bridgeJob = { ...bridgeJob, ...patch };
  // At most four refreshes a second while downloading.
  if (Date.now() - bridgeNotified > 250 || patch.step) {
    bridgeNotified = Date.now();
    notifyLauncher();
  }
}

/**
 * Gets REDbridge for the player (the Mod Manager's button): the newest release when none
 * is found or a newer one is out, and the .NET 10 runtime for this Windows user when the
 * machine has none. One job at a time; the Mod Manager shows its steps.
 */
async function getRedbridge() {
  if (bridgeJob && !bridgeJob.error) return bridgeInfo();
  bridgeJob = { step: 'Asking GitHub for the newest REDbridge', received: 0, total: 0 };
  notifyLauncher();
  try {
    const rel = await latestBridge();
    const before = redbridge.status();
    const have = before.newest?.version ?? before.version;
    if (!before.found || (have && compareVersions(rel.version, have) > 0)) {
      bridgeProgress({ step: `Downloading REDbridge ${rel.version}`, version: rel.version, total: rel.size });
      await bridgeInstall.installRelease(rel, {
        log,
        progress: (received, total) => bridgeProgress({ received, total: total || rel.size }),
      });
    }
    if (!redbridge.status().dotnet) {
      // Under Proton REDnode gets the self-contained build, which needs none; a copy without .NET
      // there (one put in by hand) cannot be helped: .NET's installer needs PowerShell.
      if (bridgeInstall.underWine()) {
        throw new Error('The REDbridge found needs the .NET 10 runtime, which cannot be installed under Proton. Remove it from REDnode\'s bridge folder and press Get REDbridge again for the build with .NET inside.');
      }
      bridgeProgress({ step: 'Installing the .NET 10 runtime for this Windows user', received: 0, total: 0 });
      await bridgeInstall.installDotnet({ log });
    }
    // A running older copy (REDnode's, EDGEdeck's or REDcode's) stops once no call waits,
    // so the next call starts the new one.
    redbridge.useNewest();
    // Older copies of REDnode's own go, unless REDbridge runs from one; then at the next start.
    if (!redbridge.status().running) bridgeInstall.removeOlder(rel.tag, log);
    bridgeJob = null;
    installed = null; // "requires": { "redbridge": ... } is checked again
    const now = redbridge.status();
    const dotnetText = { machine: 'for the machine', user: 'for this Windows user', own: 'inside it (the self-contained build)' }[now.dotnet] ?? 'unknown';
    log(`REDbridge: ready, ${now.version} from ${now.source}, .NET 10 ${dotnetText}`);
  } catch (err) {
    bridgeJob = { error: err.message };
    log(`REDbridge: could not get it: ${err.message}`);
  }
  notifyLauncher();
  return bridgeInfo();
}

ipcMain.handle('rednode:apps:get-bridge', (event) => {
  fromLauncher(event);
  return getRedbridge();
});

// ---------- getting REDagent from the Mod Manager ----------
//
// The Mod Manager lists REDagent even when it is not installed, with Get REDagent in its
// details; packages that ask REDagent (the agent permission, or "requires": { "redagent" })
// offer the same button. REDnode puts it in its own apps folder (agent-install.js), offers
// Update and Remove for that copy only, and never touches a copy in the game's apps folder.

let agentJob = null; // { step, version, received, total } while getting it, or { error }
let agentLatest = null; // the newest release on GitHub, once asked this session
let agentAsking = null;
let agentPeeked = false;

function latestAgent() {
  agentAsking ??= agentInstall.latestRelease().then(
    (rel) => {
      agentLatest = rel;
      log(`REDagent: the newest release is ${rel.version} (${rel.asset})`);
      notifyLauncher();
      return rel;
    },
    (err) => {
      agentAsking = null;
      throw err;
    },
  );
  return agentAsking;
}

/** Whether a package's copy is REDnode's own (in %LOCALAPPDATA%\REDnode\apps). */
const isOwnCopy = (entry) => !!entry && path.resolve(path.dirname(entry.dir)).toLowerCase() === path.resolve(agentInstall.ownAppsRoot()).toLowerCase();

/** REDagent's state for the Mod Manager: installed where, the newest release, a job. */
function agentInfo() {
  const entry = apps.get('redagent');
  // The Mod Manager names the version and size before the player presses Get, and offers an update.
  if (!agentLatest && !agentPeeked) {
    agentPeeked = true;
    latestAgent().catch((err) => log(`REDagent: could not ask GitHub for the newest release: ${err.message}`));
  }
  const own = isOwnCopy(entry);
  const version = entry?.manifest.version ?? null;
  return {
    installed: !!entry,
    version,
    own,
    dir: entry?.dir ?? null,
    // REDnode's own copies hidden behind one in the game's apps folder.
    hidden: (hiddenCopies.get('redagent') ?? []).some((d) => isOwnCopy({ dir: d })),
    latest: agentLatest ? { version: agentLatest.version, size: agentLatest.size } : null,
    // Offered only for REDnode's own copy: a copy in the game folder is its installer's to update.
    update: agentLatest && (!entry || own) && version && compareVersions(agentLatest.version, version) > 0 ? agentLatest.version : null,
    job: agentJob,
  };
}

/** Gets or updates REDagent: the newest release, into REDnode's own apps folder. */
async function getRedagent() {
  if (agentJob && !agentJob.error) return agentInfo();
  const entry = apps.get('redagent');
  if (entry && !isOwnCopy(entry)) {
    agentJob = { error: `REDagent ${entry.manifest.version} is installed in ${entry.dir}; update it the way it was installed (Nexus, a mod manager or its own zip)` };
    notifyLauncher();
    return agentInfo();
  }
  agentJob = { step: 'Asking GitHub for the newest REDagent', received: 0, total: 0 };
  notifyLauncher();
  try {
    const rel = await latestAgent();
    if (entry && compareVersions(rel.version, entry.manifest.version) <= 0) {
      agentJob = null;
      notifyLauncher();
      return agentInfo();
    }
    agentJob = { step: `Downloading REDagent ${rel.version}`, version: rel.version, received: 0, total: rel.size };
    notifyLauncher();
    await agentInstall.installRelease(rel, {
      log,
      progress: (received, total) => {
        agentJob = { ...agentJob, received, total: total || rel.size };
      },
      // Its "requires" against this REDnode, before anything replaces the copy there.
      check: (manifest) => {
        const wants = manifest.requires?.rednode;
        if (wants && !satisfies(VERSION, wants)) throw new Error(`REDagent ${manifest.version} needs REDnode ${wants}; this is REDnode ${VERSION}. Update REDnode first`);
      },
    });
    agentJob = null;
    // The folder may be new: watch it, then load the package (it opens, as its manifest asks).
    rewatchAppRoots();
    rescanApps();
  } catch (err) {
    agentJob = { error: err.message };
    log(`REDagent: could not get it: ${err.message}`);
  }
  notifyLauncher();
  return agentInfo();
}

/** Removes REDnode's own copy of REDagent; its data folder (chats, the Agent SDK) stays. */
async function removeRedagent() {
  const entry = apps.get('redagent');
  if (entry && !isOwnCopy(entry)) throw new Error(`REDagent runs from ${entry.dir}, which REDnode did not install; remove it the way it was installed`);
  if (entry) {
    stopPackage('redagent');
    apps.delete('redagent');
  }
  // Its own process may hold a file for a moment after it stops.
  for (let tries = 0; ; tries++) {
    try {
      agentInstall.remove(log);
      break;
    } catch (err) {
      if (tries >= 10) throw new Error(`Could not remove REDagent's folder: ${err.message}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  agentJob = null;
  rescanApps();
  notifyLauncher();
  return agentInfo();
}

ipcMain.handle('rednode:apps:get-agent', (event) => {
  fromLauncher(event);
  return getRedagent();
});
ipcMain.handle('rednode:apps:remove-agent', (event) => {
  fromLauncher(event);
  return removeRedagent();
});

let installed = null;
let installedAt = 0;
// Scanning reads a few DLL headers; at most once every 30 seconds.
function installedNow() {
  if (!installed || Date.now() - installedAt > 30000) {
    installed = scanGame(GAME_DIR);
    installedAt = Date.now();
    // REDbridge is not in the game folder, but packages may require it (W3).
    const b = redbridge.status();
    if (b.found) installed.set('redbridge', { name: 'REDbridge', kind: 'tool', version: b.version, path: b.exe });
    // REDnode itself, for app packs that need a version of it: the host's own version,
    // which is REDnode's (one version for every part), whatever RED4ext has logged.
    installed.set('rednode', { name: 'REDnode', kind: 'red4ext', version: VERSION, path: __dirname });
  }
  return installed;
}

/** A package's requirements, checked: [{ name, wants, found, installed, ok, kind, note }]. */
function requirementsOf(id) {
  const entry = apps.get(id);
  if (!entry || !Object.keys(entry.manifest.requires ?? {}).length) return [];
  // Other REDnode packages count too (SV1), by id, with their manifest's version; a game
  // mod of the same name wins.
  const known = new Map(installedNow());
  known.leftovers = installedNow().leftovers;
  for (const [pid, a] of apps) {
    const k = gamefilesKey(pid);
    if (!known.has(k)) known.set(k, { name: a.manifest.name, kind: 'package', version: a.manifest.version || null, path: a.dir });
  }
  return checkRequires(entry.manifest.requires, known);
}

/** Whether a package asks REDagent: the agent permission, or "requires" naming REDagent. */
const needsAgent = (m) =>
  m.id !== 'redagent' &&
  (m.permissions.includes('agent') || Object.keys(m.requires ?? {}).some((name) => name.toLowerCase().replace(/[^a-z0-9]/g, '') === 'redagent'));

/** Whether a manifest's "requires" names REDbridge. */
const needsBridge = (m) => Object.keys(m.requires ?? {}).some((name) => name.toLowerCase().replace(/[^a-z0-9]/g, '') === 'redbridge');

/** What a package is missing, in words, or null. */
function missingOf(id) {
  const missing = requirementsOf(id).filter((r) => !r.ok);
  if (!missing.length) return null;
  const wants = (r) => (r.wants && r.wants !== '*' ? ` ${r.wants}` : '');
  return missing.map((r) => `${r.name}${wants(r)} (${r.note})`).join(', ');
}

function discoverApps() {
  apps.clear();
  hiddenCopies.clear();
  for (const root of APP_ROOTS) {
    for (const dir of packageDirsOf(root)) {
      try {
        const manifest = readManifest(dir);
        if (!manifest) continue;
        if (apps.has(manifest.id)) {
          noteHidden(manifest.id, dir, apps.get(manifest.id).dir);
          continue;
        }
        apps.set(manifest.id, { manifest, dir, builtin: !!root.builtin, pinned: !!root.pinned, manager: !!root.manager, prompt: !!root.prompt, pins: !!root.pins, dev: !!root.dev });
      } catch (err) {
        log(`Skipped an app: ${err.message}`);
      }
    }
  }
  log(`Found ${apps.size} app(s): ${[...apps.keys()].join(', ')}`);
}

// ---------- pins: Pin to launcher and Pin to HUD (O8) ----------
//
// Only packages pinned to the launcher are listed there; the Mod Manager lists all.
// Only windows pinned to the HUD stay on screen during gameplay (passive mode);
// the others show while the player interacts. The packages installed when O8 first
// ran keep both pins, so nothing changes for them; packages found later start
// unpinned and count as new until the Mod Manager lists them. HUD widgets are
// always on the HUD. (In the code, "pinned" means a built-in that is always open.)

function seedPins() {
  if (settings.pinsSeeded) return;
  for (const [id, entry] of apps) {
    if (entry.manager) continue; // new with O8 itself
    settings.apps[id] = { inLauncher: true, onHud: true, seen: true, ...settings.apps[id] };
  }
  settings.pinsSeeded = true;
  writeJson('settings.json', settings);
}

const isInLauncher = (entry) => entry.builtin || !!settings.apps[entry.manifest.id]?.inLauncher;
const isOnHud = (entry) => entry.pinned || entry.manifest.kind === 'hud' || !!settings.apps[entry.manifest.id]?.onHud;
const isNew = (entry) => !entry.builtin && !settings.apps[entry.manifest.id]?.seen;

// The package a window belongs to: its app, or for a mod's window, the mod.
function ownerOf(w) {
  if (w.app.built) return apps.get(built.get(w.app.built)?.modId);
  return apps.get(w.app.manifest.id);
}
function windowOnHud(w) {
  if (w.app.pinned || w.app.prompt || w.app.manifest.kind === 'hud') return true;
  const owner = ownerOf(w);
  return owner ? isOnHud(owner) : true;
}

// Open at start (0.24.2): with the launcher's switch off, the game starts with REDnode
// closed. Until the player first opens the overlay (F10), only HUD widgets show in passive
// mode; windows pinned to the HUD, the launcher tab among them, wait for that F10.
let startHold = false;
// The Welcome window shows too: it is how a new player learns about F10.
const shownInPassive = (w) => (startHold ? w.app.manifest.kind === 'hud' || w.app.manifest.id === 'welcome' || w.app.prompt : windowOnHud(w));
function endStartHold() {
  if (!startHold) return;
  startHold = false;
  for (const w of windows.values()) sendJson({ cmd: 'window.hud', window: w.id, onHud: shownInPassive(w) });
  log('Open at start: the overlay was opened, so pinned windows show again');
}

// ---------- layers and solo mode (O10) ----------
//
// The tool layer is always above packages' windows: REDnode's own windows (launcher,
// Mod log, Mod Manager, debuggers) and packages the player let stay on top with the
// "front" permission, such as the Test timer. A full-screen package cannot cover them.
// Solo mode: a package with the "solo" permission asks to have the screen; every
// other package's window is hidden, the tool layer stays, until it ends.

function windowLayer(w) {
  // A mod's window is drawn by the built-in builder page, so ask about its mod, not the page.
  if (!w.app.built && (w.app.builtin || w.app.debugger)) return 'tool';
  const owner = ownerOf(w);
  return owner && isGranted(owner.manifest.id, 'front') ? 'tool' : 'app';
}

let soloOwner = null; // the package id in solo mode, or null
let pinsHiddenBy = null; // the package that asked to hide every pin but its own while it holds solo (#75)

function soloHides(w) {
  return !!soloOwner && windowLayer(w) !== 'tool' && ownerOf(w)?.manifest.id !== soloOwner;
}

// Immersive mode (0.107.4): only its package's windows show, and REDnode's question windows
// (Test session, Key request, Editor request, Connect, Key binding) with immersive mode's own mark,
// so nothing asks the player out of sight. The launcher, the tool layer and every other package's
// windows and HUD widgets hide.
let immersiveOwner = null;
function immersiveHides(w) {
  return !!immersiveOwner && !w.app.prompt && ownerOf(w)?.manifest.id !== immersiveOwner;
}

// Hidden by immersive mode, an app's key, solo mode or the current space. Immersive mode wins, then
// an app's key (its one-app view, or the app it hid), then solo: its package's windows show in
// every space while it lasts.
function windowHidden(w) {
  if (immersiveOwner) return immersiveHides(w);
  const k = appKeyHides(w);
  if (k !== null) return k;
  return soloOwner ? soloHides(w) : spaceHides(w);
}

function applySolo() {
  applyPinsSolo();
  if (!connected) return;
  for (const w of windows.values()) sendJson({ cmd: 'window.hidden', window: w.id, hidden: windowHidden(w) });
}

// #75: the solo package may hide every other pin, other packages', assistants' and the player's
// (ui.hidePins). Plain solo leaves them, since EDGEbuilder works in solo with the pins. The wish
// may come before solo starts (a mouse take waiting for the game), and goes when that package's
// solo ends or the package stops (pinsSoloEnded, checkSolo).
function applyPinsSolo() {
  // Immersive mode shows only its package's pins, as solo with hidePins does.
  pinsHost.solo(immersiveOwner ?? (soloOwner && pinsHiddenBy === soloOwner ? soloOwner : null));
}

function pinsSoloEnded(id) {
  if (pinsHiddenBy === id) pinsHiddenBy = null;
}

/** ui.hidePins(on) from a package: true when every other pin is hidden now, false while it waits for solo. */
function hidePinsFor(id, on) {
  if (!id) throw new Error('hidePins is for packages');
  if (on) {
    if (!isGranted(id, 'solo')) {
      const entry = apps.get(id);
      throw new Error(
        entry?.manifest.permissions.includes('solo')
          ? `Allow "${entry.manifest.name}" to use solo mode in the Mod Manager first`
          : 'hidePins goes with solo mode: this package does not ask for the "solo" permission in its rednode-app.json',
      );
    }
    if (pinsHiddenBy !== id) log(`Pins: ${id} hides every other pin while it holds solo mode`);
    pinsHiddenBy = id;
  } else if (pinsHiddenBy === id) {
    pinsHiddenBy = null;
    log(`Pins: ${id} shows the other pins again`);
  }
  applyPinsSolo();
  return !!on && soloOwner === id;
}

// Solo mode of a package ended: the windows it hid come back above that package's (#65), so a
// full-screen package's page (EDGEbuilder's Edit layer) does not take the clicks meant for them.
// Its windows go to the back of the app layer, in their own order; the others keep theirs.
function soloBehind(id) {
  if (!connected) return;
  const ids = windowsOfPackage(id).filter((w) => windowLayer(w) === 'app').map((w) => w.id);
  if (ids.length) sendJson({ cmd: 'window.back', window: ids[0], windows: ids });
}

// ---------- spaces (O11) ----------
//
// Named sets of windows, like virtual desktops. The player switches the space (the
// launcher tab, or Ctrl+1 to 9 in the overlay) and only its windows show. A window
// belongs to one space or to all of them ("*"); tool windows show in every space. A
// window with no space yet joins the one the player is in when it first opens. A
// package can be put in a space as a whole (the Mod Manager); a window's own choice
// (its title bar) wins over its package's.
// settings.spaces: { names: ['Main', ...], current: 'Main', of: { windowKey | packageId: name | '*' } }

const MAIN_SPACE = 'Main';

function spaces() {
  const s = settings.spaces ?? {};
  const names = Array.isArray(s.names) && s.names.length ? s.names : [MAIN_SPACE];
  const current = names.includes(s.current) ? s.current : names[0];
  settings.spaces = { names, current, of: s.of ?? {} };
  return settings.spaces;
}

const spaceKey = (w) => w.app.manifest.id;

function spaceOf(w) {
  const s = spaces();
  const own = s.of[spaceKey(w)];
  const pkg = ownerOf(w)?.manifest.id;
  const found = own ?? (pkg ? s.of[pkg] : undefined);
  return found === '*' || s.names.includes(found) ? found : null;
}

function spaceHides(w) {
  if (windowLayer(w) === 'tool') return false;
  const s = spaces();
  const of = spaceOf(w);
  return of !== null && of !== '*' && of !== s.current;
}

// A window opening for the first time joins the space the player is in.
function placeInSpace(w) {
  if (windowLayer(w) === 'tool' || spaceOf(w) !== null) return;
  const s = spaces();
  s.of[spaceKey(w)] = s.current;
  writeJson('settings.json', settings);
}

function spacesChanged(why) {
  writeJson('settings.json', settings);
  applySolo();
  for (const w of windows.values()) toPage(w, { event: 'window-info', info: windowInfo(w) });
  notifyLauncher();
  if (why) log(`Spaces: ${why}`);
}

function checkSpaceName(name, s) {
  const n = String(name ?? '').trim();
  if (!n || n.length > 24) throw new Error('A space name is 1 to 24 characters');
  if (n === '*') throw new Error('"*" means every space');
  if (s.names.some((x) => x.toLowerCase() === n.toLowerCase())) throw new Error(`There is already a space "${n}"`);
  return n;
}

function switchSpace(name) {
  const s = spaces();
  if (!s.names.includes(name)) throw new Error(`No space "${name}"`);
  if (s.current === name) return s;
  s.current = name;
  spacesChanged(`now in ${name}`);
  return s;
}

function createSpace(name) {
  const s = spaces();
  const n = checkSpaceName(name, s);
  s.names.push(n);
  s.current = n;
  spacesChanged(`made ${n}, and switched to it`);
  return s;
}

function renameSpace(from, to) {
  const s = spaces();
  if (!s.names.includes(from)) throw new Error(`No space "${from}"`);
  const n = checkSpaceName(to, s);
  s.names = s.names.map((x) => (x === from ? n : x));
  if (s.current === from) s.current = n;
  for (const [k, v] of Object.entries(s.of)) if (v === from) s.of[k] = n;
  spacesChanged(`renamed ${from} to ${n}`);
  return s;
}

function deleteSpace(name) {
  const s = spaces();
  if (!s.names.includes(name)) throw new Error(`No space "${name}"`);
  if (s.names.length === 1) throw new Error('The last space cannot be deleted');
  s.names = s.names.filter((x) => x !== name);
  const to = s.names[0];
  for (const [k, v] of Object.entries(s.of)) if (v === name) s.of[k] = to; // its windows move, nothing is lost
  if (s.current === name) s.current = to;
  spacesChanged(`deleted ${name}; its windows moved to ${to}`);
  return s;
}

// Moves a window (its key) or a whole package (its id) to a space, or to every space ("*").
function moveToSpace(key, space) {
  const s = spaces();
  if (space !== '*' && !s.names.includes(space)) throw new Error(`No space "${space}"`);
  s.of[key] = space;
  // A package moved as a whole: its windows follow, whatever they chose before.
  if (apps.has(key)) for (const k of Object.keys(s.of)) if (k.startsWith(`${key}~`)) delete s.of[k];
  spacesChanged(`${key} to ${space === '*' ? 'every space' : space}`);
  return s;
}

// What a window's title bar needs: the spaces, its own, and whether its package is on the HUD.
// ---------- window places (#64) ----------
//
// Where each open window is on the screen, front to back, for an assistant or a package with the
// mcp permission (MCP window_places) to cut one out of game_image with the overlay. The plugin
// knows the boxes and their order (windows.places); the host adds the titles, packages, why one
// is hidden, and a page's own rn-window panels (a full-screen page draws its windows itself).

// Read in each page: its rn-window panels (page pixels), rolled up or hidden by an app's key.
// What a page draws: its rn-window panels, and any element marked data-rn-panel (the launcher's tab).
const PAGE_PANELS = `(() => [...document.querySelectorAll('rn-window, [data-rn-panel]')].map((e) => {
  const r = e.getBoundingClientRect();
  const cs = getComputedStyle(e);
  return { title: e.getAttribute('title') || e.dataset.rnPanel || '', x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height),
    rolled: e.hasAttribute('rolled'), shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 };
}))()`;

async function panelsOf(w) {
  if (w.win.isDestroyed()) return [];
  const wait = new Promise((resolve) => setTimeout(() => resolve(null), 500));
  try {
    return (await Promise.race([w.win.webContents.executeJavaScript(PAGE_PANELS, true), wait])) ?? null;
  } catch {
    return null;
  }
}

// The box round a page's shown panels, on the screen, or null when it draws none.
function drawnBox(panels, v, box) {
  const shown = panels.filter((q) => q.shown);
  if (!shown.length) return null;
  const x0 = Math.max(0, Math.min(...shown.map((q) => q.x)));
  const y0 = Math.max(0, Math.min(...shown.map((q) => q.y)));
  const x1 = Math.min(v.width, Math.max(...shown.map((q) => q.x + q.width)));
  const y1 = Math.min(v.height, Math.max(...shown.map((q) => q.y + q.height)));
  return box(v.x + x0, v.y + y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
}

function hiddenWhy(w, plugin) {
  if (plugin !== 'hidden') return plugin;
  if (appKeyHides(w)) return 'app key';
  return soloOwner && soloHides(w) ? 'solo mode' : 'space';
}

async function windowPlaces() {
  const p = await bridgeCall('windows.places', {});
  const s = p.screen;
  const box = (x, y, width, height) => ({
    x, y, width, height,
    // The same box in the game's own pixels, and as a share of the screen for a scaled picture.
    pixels: { x: Math.round(x * s.scale), y: Math.round(y * s.scale), width: Math.round(width * s.scale), height: Math.round(height * s.scale) },
    share: { x: +(x / s.width).toFixed(5), y: +(y / s.height).toFixed(5), width: +(width / s.width).toFixed(5), height: +(height / s.height).toFixed(5) },
  });
  const out = [];
  for (const v of [...p.windows].reverse()) {
    const w = windows.get(v.id);
    if (!w || w.app.pins) continue;
    const owner = ownerOf(w);
    const panels = await panelsOf(w);
    const fill = w.app.manifest.fill === 'screen';
    out.push({
      id: w.app.manifest.id,
      title: w.app.manifest.name,
      package: owner?.manifest.id ?? w.app.manifest.id,
      front: out.length, // 0 is the top window: a click lands on the first shown one whose box holds it
      layer: v.layer,
      shown: v.shown,
      ...(v.shown ? {} : { hiddenBy: hiddenWhy(w, v.notShown) }),
      focused: p.focus === v.id,
      space: spaceOf(w),
      hud: v.hud,
      ...box(v.x, v.y, v.width, v.height),
      ...(fill ? { fill: 'screen' } : {}),
      // What the page draws inside its box (a window inset by its shadow, the launcher's tab while it
      // is closed): each panel's box on the screen, and drawn, the box round the shown ones.
      ...(panels
        ? {
            panels: panels.map((q) => ({ title: q.title, shown: q.shown, rolled: q.rolled, ...box(v.x + q.x, v.y + q.y, q.width, q.height) })),
            drawn: drawnBox(panels, v, box),
          }
        : {}),
      ...(!fill && panels?.length ? { rolled: panels[0].rolled } : {}),
    });
  }
  return {
    screen: s,
    mode: p.mode,
    note: 'x, y, width, height are reference pixels (the pages\' own); pixels is the game\'s back buffer; share is a fraction of the screen, for a game_image of any width. Windows are listed front to back. A rolled-up window keeps its box, but draws only its title bar. The box of a page is the whole page: crop by drawn (the box round what it draws now, such as a window inside its shadow, or the tab of the launcher while it is closed), or by one of its panels.',
    windows: out,
  };
}

function windowInfo(w) {
  const s = spaces();
  const owner = ownerOf(w);
  return {
    spaces: { names: [...s.names], current: s.current },
    space: spaceOf(w),
    tool: windowLayer(w) === 'tool',
    onHud: windowOnHud(w),
    canPin: !!owner && !owner.pinned && owner.manifest.kind !== 'hud',
    // Its app's key (the title bar's Key binding), and whether it may have one.
    canKey: !!owner && !owner.pinned && !owner.prompt && !owner.pins && owner.manifest.kind !== 'hud',
    appKey: owner && appKeys()[owner.manifest.id] ? appKeysRules.keyName(appKeys()[owner.manifest.id]) : null,
    canReset: !!positions[spaceKey(w)],
    resizable: !!w.app.manifest.resizable,
    fill: w.app.manifest.fill,
    size: sizeOf(w),
    minSize: { width: w.app.manifest.minWidth, height: w.app.manifest.minHeight },
    // The app's version, shown dimmed beside its title unless the launcher's switch is off (0.68.2).
    version: owner?.manifest.version ?? null,
    showVersion: settings.titleVersions !== false,
    // The installed editor's name, for the title bar's Edit (0.85.0), or null.
    editWith: editWithFor(owner),
  };
}

// Tells a package's pages and its mod that its solo mode started or ended.
function tellSolo(id, on) {
  for (const w of windowsOfPackage(id)) toPage(w, { event: 'solo', on });
  if (mods?.has(id)) mods.toMod(id, { event: 'solo', on });
}

function setSolo(id, on) {
  if (on) {
    if (!isGranted(id, 'solo')) {
      const entry = apps.get(id);
      throw new Error(
        entry?.manifest.permissions.includes('solo')
          ? `Allow "${entry.manifest.name}" to use solo mode in the Mod Manager first`
          : 'This package does not ask for the "solo" permission in its rednode-app.json',
      );
    }
    if (soloOwner === id) return;
    if (soloOwner) endSolo(`${apps.get(id)?.manifest.name ?? id} took it over`);
    soloOwner = id;
    log(`Solo mode: ${id}`);
  } else {
    if (soloOwner !== id) return;
    soloOwner = null;
    log(`Solo mode of ${id} ended by the package`);
    pinsSoloEnded(id);
    soloBehind(id);
  }
  applySolo();
  tellSolo(id, on);
  notifyLauncher();
}

function endSolo(why) {
  if (!soloOwner) return;
  const id = soloOwner;
  soloOwner = null;
  log(`Solo mode of ${id} ended: ${why}`);
  pinsSoloEnded(id);
  soloBehind(id);
  applySolo();
  tellSolo(id, false);
  notifyLauncher();
}

// Solo ends when its package stops: no window left, and no mod running. TweakDB changes
// of a stopped package are undone, and its sounds stopped, at the same moments.
function checkSolo() {
  checkTweaks();
  // V out of a stopped package's workspot first; its spawns (the device) go after (checkSpawns waits).
  for (const id of [...actors.keys()]) {
    if (packageRunning(id)) continue;
    Promise.resolve(actorGone(id, 'the package stopped')).finally(() => checkSpawns());
  }
  checkSpawns();
  for (const id of [...quickhackOwners]) if (!packageRunning(id)) releaseQuickhacks(id, 'the package stopped');
  for (const id of [...nodeUsers.keys()]) if (!packageRunning(id)) worldNodesGone(id, 'the package stopped');
  if (streamHolder && !packageRunning(streamHolder)) streamGone(streamHolder, 'the package stopped');
  if (weatherHolder && !packageRunning(weatherHolder)) weatherGone(weatherHolder, 'the package stopped');
  if (mouseTake && !packageRunning(mouseTake.id)) endTake('the package stopped');
  for (const id of [...packageKeys.keys()]) if (!packageRunning(id)) packageKeysGone(id, 'the package stopped');
  if (cursorProber && !packageRunning(cursorProber)) cursorProbeGone(cursorProber);
  for (const id of [...effectsOf.keys()]) if (!packageRunning(id)) effectsGone(id, 'the package stopped');
  checkSounds();
  checkInk();
  checkPins();
  checkSurfaces();
  if (keyView && !packageRunning(keyView)) endKeyView('the app stopped');
  for (const id of [...keyPanels]) if (!packageRunning(id)) keyPanels.delete(id);
  if (pinsHiddenBy && !packageRunning(pinsHiddenBy)) pinsSoloEnded(pinsHiddenBy); // #75, before solo

  if (!soloOwner) return;
  if (!packageRunning(soloOwner)) endSolo('the package stopped');
}

// ---------- the pause menu ----------
//
// Hide in the pause menu (0.67.2, the launcher's switch, settings.hidePauseMenu, on by default):
// when the game's pause menu opens, the host puts the overlay in hidden mode, as F10 would. F10
// works as ever there, so the player can bring REDnode up in the pause menu. When the pause menu
// closes, the overlay goes back to the mode it had, unless the player changed it meanwhile.

let pauseHide = null; // { from, asked, touched } while the pause menu hid the overlay
const modeWaiters = new Set(); // overlay_mode's waits for the plugin's next 'overlay' event

function onPauseMenu(open) {
  if (open) {
    if (settings.hidePauseMenu === false || pauseHide || !connected || mode === 'hidden') return;
    pauseHide = { from: mode, asked: true, touched: false };
    log(`Pause menu: the overlay hides (was ${mode}); F10 brings it up`);
    sendJson({ cmd: 'overlay.mode', mode: 'hidden' });
    return;
  }
  if (!pauseHide) return;
  const p = pauseHide;
  pauseHide = null;
  if (p.touched || mode !== 'hidden' || !connected) {
    log('Pause menu closed: the overlay stays as the player left it');
    return;
  }
  log(`Pause menu closed: the overlay is ${p.from} again`);
  sendJson({ cmd: 'overlay.mode', mode: p.from });
}

// Hide on a click in the game (0.69.0, the launcher's switch, settings.hideOnClickAway, off by
// default): a click on empty screen in interactive mode puts the overlay in hidden mode, as F10's
// second press would, instead of passive mode, where windows pinned to the HUD stay. The plugin
// does it (windows.cpp); the host tells it at each hello and when the switch changes.
function sendClickAway() {
  // stay: in immersive mode a click on empty screen changes nothing (the owner's choice, 2026-12-31).
  if (connected) sendJson({ cmd: 'overlay.clickAway', hide: settings.hideOnClickAway === true, stay: !!immersiveOwner });
}

// Load modded saves without the mod check (0.75.0, the launcher's switch, settings.plainModdedLoad,
// off by default): game 2.5 sends a save made with mods through its mod check and the "Mod
// Verification" popup. REDnodeModdedSaves.reds makes the load menu and the title screen's Continue
// treat it as unmodded while the plugin says the switch is on; the host tells it at each hello and
// when the switch changes.
function sendPlainModdedLoad() {
  if (connected) sendJson({ cmd: 'saves.plainModded', on: settings.plainModdedLoad === true });
}

// The plugin's mode changed while the pause menu hid the overlay: the host's own hide, or the
// player's F10 (then the pause menu's close leaves the overlay as the player put it).
function pauseOnMode(next) {
  if (!pauseHide) return;
  if (pauseHide.asked && next === 'hidden') pauseHide.asked = false;
  else pauseHide.touched = true;
}

// Hidden again while the pause menu is open, on REDnode's own behalf (a Test session answer, an
// assistant's overlay_mode): the pause menu's close then gives back the mode from before it, as
// though the player had never touched it.
function hideUnderPause() {
  if (!pauseHide) return;
  pauseHide.touched = false;
  if (mode === 'hidden') return;
  pauseHide.asked = true;
  sendJson({ cmd: 'overlay.mode', mode: 'hidden' });
}

// ---------- apps' keys ----------
//
// A key the player gives an app (its title bar's Key binding, or the Mod Manager). The plugin
// watches for it in every mode and keeps it from the game (input.cpp), and says {event:'app-key'}.
// A press when the app is not on screen with the cursor shows only that app's windows (with HUD
// widgets, world pins and REDnode's prompts), turns the cursor on and gives the app the keyboard:
// its one-app view. A press when it is on screen with the cursor hides its windows and gives the
// game its input back, to hidden mode if the overlay was hidden before the view, else to passive
// mode. The key never touches the app's own state (its mod, solo mode, edit mode). Any other
// change of mode (F10, Esc, a click on empty screen) ends the one-app view and shows the app
// again: the overlay is as it was.
// An app whose page fills the screen (an editor's viewport, such as EDGEbuilder's) is not hidden
// by its key: its page stays, with the cursor, so its view keeps the mouse (a gizmo, a camera
// dragged with the right button), and the page is told { panels: true } so the UI kit hides only
// its rn-windows, the panels; the next press shows them again (0.67.1, from the App keys test).
// settings.appKeys: { packageId: { vk, mods } }, mods: 1 Ctrl, 2 Shift, 4 Alt.

let keyView = null; // the package shown by its key, or null
let keyViewFrom = null; // the mode before the one-app view began
const keyHidden = new Set(); // packages hidden by their key
const keyPanels = new Set(); // packages filling the screen whose panels their key hid
let modeByKey = null; // the mode the host asked the plugin for, until it says so
let bindAsk = null; // the Key binding window's question: { id, name, candidate }

const appKeys = () => (settings.appKeys && typeof settings.appKeys === 'object' ? settings.appKeys : {});

// true or false when an app's key decides, null when it does not.
function appKeyHides(w) {
  const id = ownerOf(w)?.manifest.id;
  if (id && keyHidden.has(id)) return true;
  if (!keyView) return null;
  if (id === keyView) return false;
  if (w.app.prompt || w.app.pins || w.app.manifest.kind === 'hud' || w.app.manifest.id === 'keybind') return false;
  return true;
}

function sendAppKeys() {
  if (!connected) return;
  // While the Key binding window listens, no app's key fires: the player may press one to take it.
  // Kinds: 0 an app's key, 1 a package's key that reaches the game too, 2 one kept from it (#77).
  const list = bindAsk ? [] : Object.values(appKeys()).filter((k) => k && k.vk).map((k) => ({ vk: k.vk, mods: k.mods, kind: 0 }));
  if (!bindAsk) for (const r of hotkeyTable()) if (r.key) list.push({ ...r.key, kind: r.keep ? 2 : 1 });
  sendJson({ cmd: 'keys.bind', vks: list.map((k) => k.vk | 0), mods: list.map((k) => (k.mods | 0) & 7), kinds: list.map((k) => k.kind) });
}

function setModeByKey(next) {
  if (!connected || mode === next) return;
  modeByKey = next;
  sendJson({ cmd: 'overlay.mode', mode: next });
}

function tellAppKey(id, shown, panels = false) {
  const message = panels ? { event: 'app-key', shown, panels: true } : { event: 'app-key', shown };
  for (const w of windowsOfPackage(id)) toPage(w, message);
  if (mods?.has(id)) mods.toMod(id, message);
}

function endKeyView(why) {
  if (!keyView && !keyHidden.size && !keyPanels.size) return;
  const shownAgain = [...keyHidden];
  const panelsAgain = [...keyPanels];
  keyView = null;
  keyViewFrom = null;
  keyHidden.clear();
  keyPanels.clear();
  for (const id of panelsAgain) tellAppKey(id, true, true);
  log(`App key: the overlay is as it was (${why})`);
  applySolo();
  for (const id of shownAgain) tellAppKey(id, true);
  notifyLauncher();
}

// An app's windows to show: opens its page, starts its mod, or shows mod windows the player closed.
function bringUpPackage(entry) {
  const id = entry.manifest.id;
  if (!isEnabled(entry)) {
    setPackageOpen(id, true);
    return;
  }
  if (entry.manifest.entry && !windowOfApp(id)) openApp(entry);
  for (const [key, c] of playerClosed) {
    if (c.modId !== id) continue;
    rememberClosed(key, false);
    mods.toMod(id, { event: 'ui', window: String(c.win), type: 'show' });
  }
}

function onAppKey(vk, keyMods) {
  const id = Object.entries(appKeys()).find(([, k]) => k && k.vk === vk && ((k.mods | 0) & 7) === keyMods)?.[0];
  if (id && apps.get(id)) appKeyAct(id);
}

// Whether a package's own view is up as its key brings it: the overlay interactive, the package not
// hidden by its key, a window of it shown, and a full-screen page's panels not set aside.
function appViewShown(id) {
  return mode === 'interactive' && !keyHidden.has(id) && !keyPanels.has(id) && windowsOfPackage(id).some((w) => !windowHidden(w));
}

/**
 * ui.toggle(on) from a package (0.107.4, the owner's wish relayed by EDGEmobile): its own view shown
 * or hidden as its app key does, so a package's own key serves (EDGEphone's ui.hotkey in "On screen"
 * mode). on: true shows it, false hides it, undefined toggles. Needs the "solo" permission, as
 * ui.takeMouse does, since the view hides other windows and takes the mouse. True when done.
 */
function toggleFor(id, on) {
  const refuse = (why) => {
    log(`Toggle: ${id} may not show or hide its view: ${why}`);
    return false;
  };
  if (!isGranted(id, 'solo')) return refuse('it needs the "solo" permission, allowed in the Mod Manager');
  if (!connected) return refuse('REDnode is not connected to the game');
  if (uiState.menu || uiState.pauseMenu || uiState.mainMenu) return refuse('a game menu is open');
  if (immersiveOwner) return refuse('a package holds immersive mode');
  const shown = appViewShown(id);
  if (on === true && shown) return true;
  if (on === false && !shown) return true;
  appKeyAct(id);
  return true;
}

// What an app's key does, for its package: show only it with the cursor, or hide it.
function appKeyAct(id) {
  const entry = apps.get(id);
  if (!entry) return;
  const shown = windowsOfPackage(id).filter((w) => !windowHidden(w));
  const fills = shown.some((w) => w.app.manifest.fill === 'screen' && !w.app.debugger);
  if (mode === 'interactive' && keyPanels.has(id) && fills) {
    // Its panels hidden, its view on screen: show the panels again. The cursor stayed.
    keyPanels.delete(id);
    log(`App key: ${id}'s panels shown`);
    tellAppKey(id, true, true);
    notifyLauncher();
    return;
  }
  keyPanels.delete(id);
  if (mode === 'interactive' && !keyHidden.has(id) && fills) {
    // A page that fills the screen: hide only its panels; its view keeps the mouse and the cursor.
    keyPanels.add(id);
    log(`App key: ${id}'s panels hidden, its view keeps the cursor`);
    tellAppKey(id, false, true);
    notifyLauncher();
    return;
  }
  if (mode === 'interactive' && !keyHidden.has(id) && shown.length) {
    // On screen with the cursor: hide it and give the game its input back.
    const back = keyView && keyViewFrom === 'hidden' ? 'hidden' : 'passive';
    keyView = null;
    keyViewFrom = null;
    keyHidden.add(id);
    log(`App key: ${id} hidden, overlay to ${back}`);
    applySolo();
    setModeByKey(back);
    tellAppKey(id, false);
  } else {
    if (!keyView) keyViewFrom = mode;
    keyHidden.delete(id);
    keyView = id;
    log(`App key: only ${id} shows, with the cursor`);
    bringUpPackage(entry);
    applySolo();
    setModeByKey('interactive');
    // Its newest window takes the keyboard (one opening now gets it when it opens).
    const top = windowsOfPackage(id).filter((w) => !w.app.debugger).pop();
    if (top && connected) sendJson({ cmd: 'window.front', window: top.id });
    tellAppKey(id, true);
  }
  notifyLauncher();
}

// ---------- effects played by packages (#76) ----------
//
// world.playEffect tells the host each effect it starts: its name and the handle of the game's
// PlayEffectDeviceOperation that owns it (a game object the plugin keeps). When the package stops (a
// crash, a restart, the Console's Stop), it cannot end them itself, and removing the empty object it
// spawned for them does not end them, so the host asks the operation for each effect and kills it.
const effectsOf = new Map(); // package id -> Map(effect name -> the operation's $ref)
function trackEffect(id, params) {
  const name = String(params?.name ?? '');
  const op = Number(params?.op);
  if (!id || !name || !Number.isInteger(op)) return false;
  if (!effectsOf.has(id)) effectsOf.set(id, new Map());
  effectsOf.get(id).set(name, op);
  return true;
}
function untrackEffect(id, name) {
  const mine = effectsOf.get(id);
  if (!mine?.delete(String(name ?? ''))) return false;
  if (!mine.size) effectsOf.delete(id);
  return true;
}
function effectsGone(id, why, { kill = true } = {}) {
  const mine = effectsOf.get(id);
  if (!mine) return;
  effectsOf.delete(id);
  for (const [name, op] of mine) {
    const release = (ref) => (ref ? bridgeCall('rtti.release', { refs: [ref] }).catch(() => {}) : null);
    if (!kill || !connected) {
      release(op);
      continue;
    }
    bridgeCall('rtti.call', { self: { $ref: op }, fn: 'GetFxInstance', args: [name] })
      .then(async (fx) => {
        if (fx?.$ref) {
          await bridgeCall('rtti.call', { self: { $ref: fx.$ref }, fn: 'Kill', args: [] }).catch(() => {});
          release(fx.$ref);
        }
      })
      .catch(() => {})
      .finally(() => release(op));
  }
  log(`Effects: ${mine.size} of ${id}'s ended (${why})`);
}

// ---------- spike S1: the game's own cursor (semi-native apps, docs/semi-native.md) ----------
//
// One package at a time asks the plugin for a copy of the game's cursor drawn where the game draws
// it ({cmd:'cursor.probe'}: on, over, scaleX, scaleY, offX, offY, alpha), and hears where the game's
// cursor is ({event:'game-cursor'} every 15 frames). Off when that package stops.
let cursorProber = null;
function cursorProbe(id, params) {
  if (!id) throw new Error('cursor.probe is for packages');
  if (cursorProber && cursorProber !== id && packageRunning(cursorProber)) throw new Error(`${cursorProber} has the cursor probe now`);
  const on = params?.on === true;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  cursorProber = on ? id : null;
  sendJson({ cmd: 'cursor.probe', on, over: params?.over === true, scaleX: num(params?.scaleX, 0.5), scaleY: num(params?.scaleY, 0.5), offX: num(params?.offX, 0), offY: num(params?.offY, 0), alpha: num(params?.alpha, 0.75) });
  return on;
}
function cursorProbeGone(id) {
  if (cursorProber !== id) return;
  cursorProber = null;
  if (connected) sendJson({ cmd: 'cursor.probe', on: false });
  log(`Game cursor: the probe is off (${id} stopped)`);
}

// ---------- packages' keys (#77) ----------
//
// ui.hotkey(id, { name, default, keep }): a key a package listens for while the overlay does not
// have the cursor (passive or hidden mode) and the game is in its world with no menu, scene, photo
// mode or main menu open. A press in interactive mode goes to the overlay as any key does. The key
// reaches the game too, unless the package asks to keep it ("keep": then it may not be a key the
// game uses). The plugin watches for them beside the apps' keys ({cmd:'keys.bind'}, kind 1 passes
// the key on, kind 2 keeps it) and says {event:'hotkey'}; the host checks the game's state and
// tells the package {event:'hotkey', hotkey, type:'down'}.
// The player sees and changes each package's keys in the Mod Manager (settings.hotkeys:
// { packageId: { hotkeyId: { vk, mods } or null for none } }; nothing saved means the default).
// A key already an app's key, or another package's, is not given: that package's key has none,
// says why, and the player picks one. A package's keys are forgotten when it stops (its next start
// asks again); the player's choices stay.

const packageKeys = new Map(); // package id -> Map(hotkey id -> { name, def: {vk, mods} | null, keep })
const savedHotkeys = () => (settings.hotkeys && typeof settings.hotkeys === 'object' ? settings.hotkeys : {});

function hotkeyWanted(pkg, hid, k) {
  const saved = savedHotkeys()[pkg];
  return saved && Object.prototype.hasOwnProperty.call(saved, hid) ? { key: saved[hid], mine: true } : { key: k.def, mine: false };
}

// Every package key with the key it has now, or none and why: apps' keys first, then packages' in
// the order they asked. `except` leaves one out (the one the Key binding window is choosing for).
function hotkeyTable(except = null) {
  const taken = Object.entries(appKeys())
    .filter(([, k]) => k?.vk)
    .map(([id, k]) => ({ id, name: apps.get(id)?.manifest.name ?? id, key: k }));
  const rows = [];
  for (const [pkg, keys] of packageKeys) {
    for (const [hid, k] of keys) {
      if (except && except.pkg === pkg && except.hotkey === hid) continue;
      const want = hotkeyWanted(pkg, hid, k);
      const label = `${apps.get(pkg)?.manifest.name ?? pkg}: ${k.name}`;
      const row = { pkg, hotkey: hid, name: k.name, label, keep: k.keep, key: null, keyName: null, problem: null, notes: [], mine: want.mine, hasDefault: !!k.def };
      if (want.key?.vk) {
        const c = appKeysRules.checkHotkey(want.key, { gameDir: GAME_DIR, others: taken, keep: k.keep });
        if (c.ok) {
          row.key = { vk: want.key.vk | 0, mods: (want.key.mods | 0) & 7 };
          row.keyName = c.name;
          row.notes = c.notes;
          taken.push({ id: `${pkg}/${hid}`, name: label, key: row.key });
        } else row.problem = c.problem.includes(c.name) ? c.problem : `${c.name}: ${c.problem}`;
      } else row.problem = want.mine ? 'The player removed its key' : 'No default key: set one';
      rows.push(row);
    }
  }
  return rows;
}

const hotkeyRowsOf = (pkg) =>
  hotkeyTable()
    .filter((r) => r.pkg === pkg)
    .map((r) => ({ hotkey: r.hotkey, name: r.name, key: r.keyName, keep: r.keep, problem: r.problem, notes: r.notes, mine: r.mine, hasDefault: r.hasDefault }));

// After any change: the plugin's list, the Mod Manager, and each package's own keys.
function hotkeysChanged() {
  sendAppKeys();
  const rows = hotkeyTable();
  for (const pkg of packageKeys.keys()) {
    const message = { event: 'hotkey', type: 'keys', keys: rows.filter((r) => r.pkg === pkg).map((r) => ({ hotkey: r.hotkey, key: r.keyName, problem: r.problem })) };
    for (const w of windowsOfPackage(pkg)) toPage(w, message);
    if (mods?.has(pkg)) mods.toMod(pkg, message);
  }
  notifyLauncher();
}

// The package's ui.hotkey: { hotkey, name, default, keep }. Answers its key now.
function setPackageHotkey(pkg, params) {
  const hid = String(params?.hotkey ?? '').trim();
  if (!pkg || !apps.has(pkg)) throw new Error('ui.hotkey is for packages');
  if (!/^[\w.-]{1,40}$/.test(hid)) throw new Error('ui.hotkey: the id is 1 to 40 letters, digits, dots, dashes or underscores');
  const name = String(params?.name ?? hid).trim().slice(0, 60) || hid;
  let def = null;
  if (params?.default != null && params.default !== '') {
    def = appKeysRules.parseKey(String(params.default));
    if (!def) throw new Error(`ui.hotkey: "${params.default}" names no key (write it as "K", "F7" or "Ctrl+Shift+K")`);
  }
  const keys = packageKeys.get(pkg) ?? new Map();
  if (!keys.has(hid) && keys.size >= 16) throw new Error('ui.hotkey: a package has at most 16 keys');
  keys.set(hid, { name, def, keep: params?.keep === true });
  packageKeys.set(pkg, keys);
  hotkeysChanged();
  const row = hotkeyTable().find((r) => r.pkg === pkg && r.hotkey === hid);
  log(`Package key: ${pkg} "${name}" ${row?.keyName ? `is ${row.keyName}` : `has no key (${row?.problem})`}`);
  return { hotkey: hid, key: row?.keyName ?? null, problem: row?.problem ?? null };
}

function removePackageHotkey(pkg, hid) {
  const keys = packageKeys.get(pkg);
  if (!keys?.delete(String(hid))) return false;
  if (!keys.size) packageKeys.delete(pkg);
  hotkeysChanged();
  return true;
}

function packageKeysGone(pkg, why) {
  if (!packageKeys.delete(pkg)) return;
  log(`Package key: ${pkg}'s keys forgotten (${why})`);
  hotkeysChanged();
}

// The player's choice for a package's key, from the Key binding window or the Mod Manager:
// a key, null for none, or undefined to go back to the package's default.
function setHotkeyChoice(pkg, hid, key) {
  const all = { ...savedHotkeys() };
  const mine = { ...(all[pkg] ?? {}) };
  if (key === undefined) delete mine[hid];
  else mine[hid] = key ? { vk: key.vk | 0, mods: (key.mods | 0) & 7 } : null;
  if (Object.keys(mine).length) all[pkg] = mine;
  else delete all[pkg];
  settings.hotkeys = all;
  writeJson('settings.json', settings);
  log(`Package key: ${pkg}/${hid} ${key === undefined ? 'back to its default' : key ? `set to ${appKeysRules.keyName(key)}` : 'has no key'}`);
  hotkeysChanged();
}

function onHotkey(vk, keyMods) {
  const row = hotkeyTable().find((r) => r.key && r.key.vk === vk && r.key.mods === keyMods);
  if (!row) return;
  const s = uiState;
  const away = mode === 'interactive' ? 'the overlay has the cursor'
    : !s.world || s.mainMenu ? 'no save is loaded'
    : s.menu || s.pauseMenu ? 'a game menu is open'
    : s.photoMode ? 'photo mode is on'
    : s.scene ? 'a scene is playing'
    : null;
  if (away) {
    log(`Package key: ${row.keyName} for ${row.pkg} not passed on (${away})`);
    return;
  }
  const message = { event: 'hotkey', hotkey: row.hotkey, type: 'down' };
  for (const w of windowsOfPackage(row.pkg)) toPage(w, message);
  if (mods?.has(row.pkg)) mods.toMod(row.pkg, message);
}

// The plugin's mode changed: one the host asked for, or the player's own (F10, Esc, a click).
function appKeysOnMode(next) {
  if (modeByKey !== null && next === modeByKey) {
    modeByKey = null;
    return;
  }
  modeByKey = null;
  endKeyView(`the overlay went ${next}`);
}

// ---------- a package takes the mouse (#73) ----------
//
// ui.takeMouse(true): a package that has just been asked to show something (EDGEfab's Shadow Box,
// opened from VS Code) puts the overlay in interactive mode with only its own windows shown (solo
// mode), its newest window in front, and Esc held for that page (Keyboard Lock), so neither clicks
// nor Esc reach the game. ui.takeMouse(false) gives it back: the mode from before the take, unless
// the player changed it since, the other windows, and Esc. It needs the solo permission.
// A take made while the game is not in front (the call came from VS Code) waits until the game
// comes to the front (the plugin's "front" event). The player wins: F10 or a click away ends the
// take where the player put it. It is given back by itself when the package stops, a save loads, a
// game menu or the pause menu opens, or another package takes the mouse. Packages hear
// { event: 'mouse', taken, why }, and game.state() says who made the last change of mode
// (overlayBy: 'package' or 'player').

let mouseTake = null; // { id, from, waiting, wasSolo, escape: window or null }
let gameFront = true; // the plugin's "front" event; an older plugin sends none
let modeBy = 'player'; // who made the overlay's last change of mode
let modeByTake = null; // the mode the host asked for for a take or a give-back, until the plugin says so

function tellMouse(id, taken, why) {
  const message = { event: 'mouse', taken, ...(why ? { why } : {}) };
  for (const w of windowsOfPackage(id)) toPage(w, message);
  if (mods?.has(id)) mods.toMod(id, message);
}

function takeModeFor(next) {
  if (!connected || mode === next) return;
  modeByTake = next;
  modeBy = 'package';
  sendJson({ cmd: 'overlay.mode', mode: next });
}

// The take itself: solo, interactive, the window in front, Esc for its page.
function applyTake() {
  const t = mouseTake;
  if (!t || !connected) return;
  t.waiting = false;
  t.from = mode;
  t.wasSolo = soloOwner === t.id;
  // Immersive mode hides more than solo, by itself (immersiveHides); its app keeps Esc only if it
  // takes it itself (the Keyboard Lock), so Esc ends immersive mode otherwise.
  if (!t.wasSolo && !t.immersive) {
    try {
      setSolo(t.id, true);
    } catch (err) {
      log(`Mouse: ${t.id}'s take without solo mode (${err.message})`);
    }
  }
  if (t.immersive) applyImmersive();
  takeModeFor('interactive');
  const top = windowsOfPackage(t.id).filter((w) => !w.app.debugger && !windowHidden(w)).pop();
  if (top) {
    sendJson({ cmd: 'window.front', window: top.id });
    if (!top.escapeLock && !t.immersive) {
      setEscapeLock(top, true);
      t.escape = top;
    }
  }
  log(`Mouse: ${t.id} has the mouse (the overlay was ${t.from})`);
  tellMouse(t.id, true);
  stateChanged();
  notifyLauncher();
}

// Ends a take. putBack: the mode from before it goes back (a give-back, not the player's own change).
function endTake(why, { putBack = true } = {}) {
  const t = mouseTake;
  if (!t) return;
  mouseTake = null;
  if (t.escape && !t.escape.win.isDestroyed()) setEscapeLock(t.escape, false);
  if (!t.waiting) {
    if (!t.wasSolo && soloOwner === t.id) setSolo(t.id, false);
    if (putBack && t.from && t.from !== 'interactive' && mode === 'interactive') takeModeFor(t.from);
  }
  log(`Mouse: ${t.id} gave the mouse back (${why})`);
  tellMouse(t.id, false, why);
  if (t.immersive && immersiveOwner === t.id) endImmersive(why);
  stateChanged();
  notifyLauncher();
}

// ---------- immersive mode (0.107.4) ----------
//
// ui.immersive(true): the package takes the mouse (as ui.takeMouse) and only its windows, faces
// and HUD widgets show, REDnode's launcher and tools hidden too, until it ends: the package's
// ui.immersive(false), F10, Esc (unless the package's page takes Esc itself), the package stopping,
// a load or a game menu (as a mouse take ends). A click on empty screen changes nothing. REDnode's
// question windows, a small TEST mark while an assistant's test session runs, and a 3 s
// "Immersive: F10 to leave" note once a game run, always show (the owner's choices, 2026-12-31).

let immersiveNoteShown = false; // the note once a game run (reset at the game's hello)

function tellImmersive(id, on, why) {
  const message = { event: 'immersive', on, ...(why ? { why } : {}) };
  for (const w of windowsOfPackage(id)) toPage(w, message);
  if (mods?.has(id)) mods.toMod(id, message);
}

// Shows immersive mode: hides the rest, opens the mark.
function applyImmersive() {
  applySolo();
  sendClickAway();
  const entry = apps.get('immersive');
  if (entry && !windowOfApp('immersive')) openApp(entry);
  const note = !immersiveNoteShown;
  immersiveNoteShown = true;
  setTimeout(() => updateImmersiveMark(note), 400); // once the mark's page is ready
}

// The mark's page: the TEST mark while an assistant's test session runs, and the note when asked.
function updateImmersiveMark(note = false) {
  const w = windowOfApp('immersive');
  if (!w) return;
  const test = [...testSessions.values()].some((s) => s.ends > Date.now());
  toPage(w, { event: 'immersive', test, ...(note ? { note: 'Immersive: F10 to leave' } : {}) });
}

function endImmersive(why) {
  if (!immersiveOwner) return;
  const id = immersiveOwner;
  immersiveOwner = null;
  log(`Immersive mode of ${id} ended (${why})`);
  closeApp('immersive');
  applySolo();
  sendClickAway();
  tellImmersive(id, false, why);
  // The mouse goes back with it, unless this came from the take's own end.
  if (mouseTake?.immersive && mouseTake.id === id) endTake(why);
  notifyLauncher();
}

/** ui.immersive(on) from a package: true when on (or waiting for the game to come to the front). */
function immersiveFor(id, on) {
  if (!on) {
    if (immersiveOwner === id) endImmersive('the package ended it');
    return true;
  }
  const refuse = (why) => {
    log(`Immersive: ${id} may not use immersive mode: ${why}`);
    if (mods?.has(id)) mods.toMod(id, { event: 'immersive', on: false, why });
    return false;
  };
  if (!isGranted(id, 'immersive')) return refuse('it needs the "immersive" permission, allowed in the Mod Manager');
  if (!connected) return refuse('REDnode is not connected to the game');
  if (uiState.menu || uiState.pauseMenu || uiState.mainMenu) return refuse('a game menu is open');
  if (immersiveOwner === id) return true;
  if (immersiveOwner) endImmersive(`${apps.get(id)?.manifest.name ?? id} took it`);
  if (mouseTake) endTake(`${apps.get(id)?.manifest.name ?? id} went immersive`, { putBack: false });
  immersiveOwner = id;
  log(`Immersive mode: ${id}`);
  mouseTake = { id, from: null, waiting: !gameFront, wasSolo: false, escape: null, immersive: true };
  if (mouseTake.waiting) {
    log(`Immersive: ${id} starts when the game comes to the front`);
    return true;
  }
  applyTake();
  tellImmersive(id, true);
  return true;
}

/** ui.takeMouse(on) from a package: true when taken (or waiting for the game to come to the front). */
function takeMouseFor(id, on) {
  if (!on) {
    if (mouseTake?.id === id) endTake('given back');
    return true;
  }
  const refuse = (why) => {
    log(`Mouse: ${id} may not take the mouse: ${why}`);
    if (mods?.has(id)) mods.toMod(id, { event: 'mouse', taken: false, why });
    return false;
  };
  if (!isGranted(id, 'solo')) return refuse('it needs the "solo" permission, allowed in the Mod Manager');
  if (!connected) return refuse('REDnode is not connected to the game');
  if (uiState.menu || uiState.pauseMenu || uiState.mainMenu) return refuse('a game menu is open');
  if (mouseTake?.id === id) return true;
  if (mouseTake) endTake(`${apps.get(id)?.manifest.name ?? id} took it`, { putBack: false });
  mouseTake = { id, from: null, waiting: !gameFront, wasSolo: false, escape: null };
  if (mouseTake.waiting) {
    log(`Mouse: ${id} takes the mouse when the game comes to the front`);
    return true;
  }
  applyTake();
  return true;
}

// The plugin's mode changed: the host's own (a take, a give-back), or the player's (F10, a click away).
function mouseOnMode(next) {
  if (modeByTake !== null && next === modeByTake) {
    modeByTake = null;
    return;
  }
  modeByTake = null;
  modeBy = 'player';
  if (mouseTake && !mouseTake.waiting && next !== 'interactive') endTake(`the player went ${next}`, { putBack: false });
}

// The game came to the front, or left it.
function onGameFront(front) {
  gameFront = front;
  if (front && mouseTake?.waiting) {
    applyTake();
    if (mouseTake?.immersive) tellImmersive(mouseTake.id, true);
  }
}

// ---------- the Key binding window ----------

function appKeyOthers(id) {
  return [
    ...Object.entries(appKeys())
      .filter(([other, k]) => other !== id && k?.vk)
      .map(([other, k]) => ({ id: other, name: apps.get(other)?.manifest.name ?? other, key: k })),
    // Packages' keys (#77) are taken too.
    ...hotkeyTable().filter((r) => r.key).map((r) => ({ id: `${r.pkg}/${r.hotkey}`, name: r.label, key: r.key })),
  ];
}

// What a key would be in the Key binding window: an app's key, or a package's (#77).
function bindAskCheck(c) {
  if (!bindAsk.hotkey) return appKeysRules.checkAppKey(c, { gameDir: GAME_DIR, others: appKeyOthers(bindAsk.id) });
  const others = [
    ...Object.entries(appKeys()).filter(([, k]) => k?.vk).map(([other, k]) => ({ id: other, name: apps.get(other)?.manifest.name ?? other, key: k })),
    ...hotkeyTable({ pkg: bindAsk.id, hotkey: bindAsk.hotkey }).filter((r) => r.key).map((r) => ({ id: `${r.pkg}/${r.hotkey}`, name: r.label, key: r.key })),
  ];
  return appKeysRules.checkHotkey(c, { gameDir: GAME_DIR, others, keep: bindAsk.keep });
}

function bindAskView() {
  if (!bindAsk) return null;
  const current = bindAsk.hotkey
    ? hotkeyTable().find((r) => r.pkg === bindAsk.id && r.hotkey === bindAsk.hotkey)?.key ?? null
    : appKeys()[bindAsk.id] ?? null;
  const c = bindAsk.candidate;
  const check = c ? bindAskCheck(c) : null;
  return {
    id: bindAsk.id,
    name: bindAsk.name,
    // A package's key: the window says what the key does, not what an app's key does.
    hotkey: bindAsk.hotkey ? { keep: bindAsk.keep } : null,
    current: current ? appKeysRules.keyName(current) : null,
    holding: bindAsk.holding ? appKeysRules.keyName({ vk: 0, mods: bindAsk.holding }).replace(/Key 0$/, '…') : null,
    candidate: check ? { name: check.name, ok: check.ok, problem: check.problem, notes: check.notes } : null,
  };
}

function showBindAsk() {
  const w = windowOfApp('keybind');
  if (w) toPage(w, { event: 'keybind', ask: bindAskView() });
}

function askAppKey(id) {
  const entry = apps.get(id);
  if (!entry || entry.pinned || entry.prompt || entry.pins) throw new Error(`No app or mod "${id}"`);
  bindAsk = { id, name: entry.manifest.name, candidate: null, holding: 0 };
  sendAppKeys();
  const ask = apps.get('keybind');
  if (ask) {
    openApp(ask);
    const w = windowOfApp('keybind');
    if (w && connected) sendJson({ cmd: 'window.front', window: w.id });
  }
  showBindAsk();
  log(`App key: asking the player for a key for ${id}`);
}

function endBindAsk() {
  bindAsk = null;
  closeApp('keybind');
  sendAppKeys();
}

// The Key binding window's Save: the key shown, if the rules allow it.
function saveBindAsk() {
  if (!bindAsk?.candidate) throw new Error('Press the key first');
  const check = bindAskCheck(bindAsk.candidate);
  if (!check.ok) throw new Error(check.problem);
  if (bindAsk.hotkey) setHotkeyChoice(bindAsk.id, bindAsk.hotkey, bindAsk.candidate);
  else setAppKey(bindAsk.id, bindAsk.candidate);
  endBindAsk();
  return true;
}

// A package's key from the Mod Manager (#77): the Key binding window asks the player for it.
function askHotkey(pkg, hid) {
  const k = packageKeys.get(pkg)?.get(hid);
  if (!k) throw new Error('That key is not asked for now: start the package first');
  bindAsk = { id: pkg, hotkey: hid, keep: k.keep, name: `${apps.get(pkg)?.manifest.name ?? pkg}: ${k.name}`, candidate: null, holding: 0 };
  sendAppKeys();
  const ask = apps.get('keybind');
  if (ask) {
    openApp(ask);
    const w = windowOfApp('keybind');
    if (w && connected) sendJson({ cmd: 'window.front', window: w.id });
  }
  showBindAsk();
  log(`Package key: asking the player for ${pkg}/${hid}`);
}

function setAppKey(id, key) {
  const next = { ...appKeys() };
  if (key) next[id] = { vk: key.vk | 0, mods: (key.mods | 0) & 7 };
  else delete next[id];
  settings.appKeys = next;
  writeJson('settings.json', settings);
  log(`App key: ${id} ${key ? `is ${appKeysRules.keyName(key)}` : 'has no key'}`);
  for (const w of windowsOfPackage(id)) toPage(w, { event: 'window-info', info: windowInfo(w) });
  notifyLauncher();
}

// A key pressed in the Key binding window (main.js's input routing): what it would be.
function bindAskInput(m) {
  const held = keyMods(m);
  const bits = (held.includes('control') ? 1 : 0) | (held.includes('shift') ? 2 : 0) | (held.includes('alt') ? 4 : 0);
  // Esc cancels (the window asks for it with the Keyboard Lock API); Enter alone keeps the key shown.
  if (m.type === 'keyDown' && !bits && m.vk === 0x1b) return endBindAsk();
  if (m.type === 'keyDown' && !bits && m.vk === 0x0d) {
    if (bindAsk.candidate) {
      try {
        saveBindAsk();
      } catch {
        // the window shows why it cannot be kept
      }
    }
    return;
  }
  if (m.type === 'keyDown' && !appKeysRules.MODIFIER_VKS.has(m.vk)) {
    bindAsk.candidate = { vk: m.vk, mods: bits };
    bindAsk.holding = 0;
  } else {
    bindAsk.holding = bits;
  }
  showBindAsk();
}

function setPin(id, where, on) {
  const entry = apps.get(id);
  if (!entry || entry.pinned) throw new Error(`No app or mod "${id}"`);
  if (where !== 'launcher' && where !== 'hud') throw new Error('A pin is "launcher" or "hud"');
  if (where === 'launcher' && entry.builtin) return; // built-ins are always in the launcher
  settings.apps[id] = { ...settings.apps[id], [where === 'launcher' ? 'inLauncher' : 'onHud']: !!on, seen: true };
  writeJson('settings.json', settings);
  if (where === 'hud') {
    for (const w of windows.values()) {
      if (ownerOf(w) === entry) sendJson({ cmd: 'window.hud', window: w.id, onHud: shownInPassive(w) });
    }
  }
  log(`${on ? 'Pinned' : 'Unpinned'} ${id} ${on ? 'to' : 'from'} the ${where === 'hud' ? 'HUD' : 'launcher'}`);
  if (where === 'hud') for (const w of windows.values()) if (ownerOf(w) === entry) toPage(w, { event: 'window-info', info: windowInfo(w) });
  notifyLauncher();
}

function markSeen(ids) {
  let changed = false;
  for (const id of ids) {
    const entry = apps.get(id);
    if (!entry || !isNew(entry)) continue;
    settings.apps[id] = { ...settings.apps[id], seen: true };
    changed = true;
  }
  if (changed) {
    writeJson('settings.json', settings);
    notifyLauncher();
  }
}

// ---------- packages added, changed or removed while the host runs ----------

// Starts a package found after startup, as if it had been there from the start.
function startPackage(entry) {
  if (hotReload && !entry.builtin) watchPackage(entry);
  if (shouldOpen(entry)) openApp(entry);
  if (isMod(entry.manifest)) mods.add(entry, { enabled: shouldOpen(entry), shared: modShared(entry.manifest.id) });
  startWorldNodesFor();
}

// "worldNodes": true (N2, #24): the registry starts as soon as the game is there and such a
// package is switched on. Once started it stays for the session (its hooks cost nothing between loads).
function startWorldNodesFor() {
  if (nodesStarted || !connected) return;
  const asker = [...apps.values()].find((a) => a.manifest.worldNodes && isEnabled(a));
  if (!asker) return;
  nodesCall(asker.manifest.id, 'nodes.start', {}).catch((err) => log(`World nodes: could not start for ${asker.manifest.id}: ${err.message}`));
}

function stopPackage(id) {
  closeApp(id);
  if (mods.has(id)) mods.remove(id);
  watchers.get(id)?.close();
  watchers.delete(id);
}

// Looks at the apps folders again: new packages start, removed ones stop, and a
// changed manifest is applied. A package written while the game runs, for example
// by REDagent, works without a restart.
const lastManifestError = new Map(); // folder -> message, so an invalid manifest is logged once
let lastEditorName; // the editor's name at the last rescan, for the title bar's Edit
function rescanApps() {
  const found = new Map(); // id -> { dir, manifest, dev }
  hiddenCopies.clear();
  for (const root of APP_ROOTS) {
    if (root.single) continue;
    for (const dir of packageDirsOf(root)) {
      try {
        const manifest = readManifest(dir);
        lastManifestError.delete(dir);
        if (!manifest) continue;
        if (apps.get(manifest.id)?.builtin) noteHidden(manifest.id, dir, apps.get(manifest.id).dir);
        else if (found.has(manifest.id)) noteHidden(manifest.id, dir, found.get(manifest.id).dir);
        else found.set(manifest.id, { dir, manifest, dev: !!root.dev });
      } catch (err) {
        if (lastManifestError.get(dir) !== err.message) log(`Skipped an app: ${err.message}`);
        lastManifestError.set(dir, err.message);
      }
    }
  }
  let changed = false;
  for (const [id, entry] of [...apps]) {
    if (entry.builtin) continue;
    const now = found.get(id);
    if (!now || now.dir !== entry.dir) {
      log(`Package removed: ${id}`);
      stopPackage(id);
      apps.delete(id);
      changed = true;
    } else if (JSON.stringify(now.manifest) !== JSON.stringify(entry.manifest)) {
      log(`Package changed: ${id}. Restarting it.`);
      stopPackage(id);
      entry.manifest = now.manifest;
      startPackage(entry);
      changed = true;
    }
  }
  for (const [id, now] of found) {
    if (apps.has(id)) continue;
    const entry = { manifest: now.manifest, dir: now.dir, builtin: false, pinned: false, dev: now.dev };
    apps.set(id, entry);
    log(`New package: ${id}${now.dev ? ` (development copy, from ${now.dir})` : ''}`);
    startPackage(entry);
    changed = true;
  }
  if (changed) {
    mcp?.configure(mcpConfig());
    notifyLauncher();
    // An editor installed or removed: title bars offer Edit, or stop offering it (0.85.0).
    const editor = editorName();
    if (editor !== lastEditorName) {
      lastEditorName = editor;
      for (const w of windows.values()) toPage(w, { event: 'window-info', info: windowInfo(w) });
    }
  }
}

// Watches each apps folder for new package folders and manifest changes.
const rootWatchers = [];
function watchAppRoots() {
  let timer = null;
  for (const root of APP_ROOTS) {
    if (root.single || !fs.existsSync(root.dir)) continue;
    try {
      const w = fs.watch(root.dir, { recursive: true }, (_type, file) => {
        const parts = String(file ?? '').split(/[\\/]/);
        // A development folder that is a package itself: only its manifest matters here.
        if (fs.existsSync(path.join(root.dir, 'rednode-app.json')) || parts[0] === 'rednode-app.json') {
          if (file && !(parts.length === 1 && parts[0] === 'rednode-app.json') && !lastManifestError.has(root.dir)) return;
          clearTimeout(timer);
          timer = setTimeout(rescanApps, 600);
          return;
        }
        // A package folder itself, its manifest, or any file of a package that was skipped
        // (its manifest named a file not written yet). Other files are hot reload's business.
        const skipped = lastManifestError.has(path.join(root.dir, parts[0]));
        if (file && !(parts.length === 1 || (parts.length === 2 && parts[1] === 'rednode-app.json') || skipped)) return;
        clearTimeout(timer);
        timer = setTimeout(rescanApps, 600);
      });
      w.on('error', () => {});
      rootWatchers.push(w);
    } catch (err) {
      log(`Cannot watch ${root.dir}: ${err.message}`);
    }
  }
}

// After the development folders changed: watch the folders as they are now.
function rewatchAppRoots() {
  for (const w of rootWatchers.splice(0)) w.close();
  watchAppRoots();
}

function shouldOpen(entry) {
  if (entry.pinned) return true;
  if (entry.prompt) {
    if (entry.manifest.id === 'keyask') return keyAsks.length > 0;
    if (entry.manifest.id === 'editorask') return editorAsks.length > 0;
    if (entry.manifest.id === 'testask') return testAsks.length > 0;
    if (entry.manifest.id === 'keybind') return !!bindAsk;
    if (entry.manifest.id === 'immersive') return !!immersiveOwner;
    return !!oauth?.pending();
  }
  if (entry.pins) return pinsHost.count() > 0;
  if (entry.builtin && entry.manifest.id === 'welcome' && !settings.welcomed) return true; // the first start
  if (chosenApps) return chosenApps.includes(entry.manifest.id);
  return settings.apps[entry.manifest.id]?.open ?? entry.manifest.open;
}

// ---------- game state for apps and mods ----------

function gameState() {
  return {
    connected,
    overlay: mode,
    overlayBy: modeBy,
    mouse: mouseTake && !mouseTake.waiting ? mouseTake.id : null,
    ...(connected ? uiState : { menu: false, photoMode: false, scene: false, mainMenu: false, world: false, pauseMenu: false, loading: false }),
  };
}

// Tells apps and mods when the state changed.
function stateChanged() {
  const state = gameState();
  const json = JSON.stringify(state);
  if (json === lastStateJson) return;
  lastStateJson = json;
  const message = { event: 'state', state };
  toAllPages(message);
  mods?.broadcast(message);
}

// ---------- messages to pages ----------

function toPage(w, message) {
  if (!w.win.isDestroyed()) w.win.webContents.send('rednode:event', message);
}
function toAllPages(message) {
  for (const w of windows.values()) toPage(w, message);
}
function windowFor(webContents) {
  for (const w of windows.values()) if (w.win.webContents === webContents) return w;
  return null;
}
function windowOfApp(appId) {
  for (const w of windows.values()) if (w.app.manifest.id === appId) return w;
  return null;
}

// window_input and window_controls (MCP, 0.101.5): clicks, moves, drags, the wheel and keys sent
// to a window's page, and the controls it shows. window-input.js has the rules.
// Which windows an assistant may click and type in (0.106.0). Outside a test session, as since
// 0.101.5: only windows of players' packages that the player has not trusted with code, a paid
// service or keys. In a test session the player allowed, the boxes they ticked in the Test session
// window open more: each REDnode window needs a box to be used at all (windowNeed), and inside it
// each control that does more carries data-rn-guard="<box>" (window-input.js checks it before each
// event, preload.js again as each event arrives). REDnode's own question windows (Test session,
// Connect, Key request, Editor request) are never used by an assistant, and "player" controls (the
// MCP server, sign-ins, Keys) are the player's alone in any session.
const WINDOW_NEEDS = {
  launcher: 'look',
  modmanager: 'look',
  modlog: 'look',
  welcome: 'look',
  pinwindow: 'look',
  console: 'code',
  taskmanager: 'look',
  toolsmanager: 'look',
  'mod-editor': 'look',
  'api-docs': 'look',
  'ui-workbench': 'look',
  'save-manager': 'look',
};
function windowInputPolicy(w) {
  const id = w.app.manifest.id;
  const owner = ownerOf(w);
  const pkg = owner?.manifest.id ?? id;
  const name = owner?.manifest.name ?? w.app.manifest.name ?? id;
  if (w.app.debugger || id.startsWith('debugger~')) {
    // A debugger has its target's calls in its console: on REDnode's own windows, an admin package,
    // an assistant or a holder of the player's keys, the player's alone.
    const target = w.app.debugTarget ? ownerOf(windows.get(w.app.debugTarget) ?? w) : apps.get(id.replace(/^debugger~node~/, ''));
    return { name: 'A debugger', need: !target || target === w.app || strongPackage(target) ? 'player' : 'code' };
  }
  if (w.app.pins) return { deny: "The World pins page is drawn in the world: use the Pins window (pinwindow) instead." };
  if ((owner?.manifest.provides ?? []).includes('agent') || pkg === 'redagent') return { name, need: 'agent' };
  if (WINDOW_NEEDS[id] || WINDOW_NEEDS[pkg]) return { name, need: WINDOW_NEEDS[id] ?? WINDOW_NEEDS[pkg] };
  if (w.app.builtin || owner?.builtin) return { name, need: 'look' };
  // A player's package the player trusted: code (admin), a paid service or keys (agent, keys:<service>).
  const perms = owner?.manifest.permissions ?? [];
  const granted = (p) => isGranted(pkg, p);
  // A player's package holding one of the player's keys has no guards of its own: the player's alone.
  if (perms.some((p) => p.startsWith('keys:') && granted(p))) return { name, need: 'player' };
  if (perms.includes('agent') && granted('agent')) return { name, need: 'agent' };
  if (perms.includes('admin') && granted('admin')) return { name, need: 'code' };
  // A grant made in a session outlasts it: a package holding one needs that permission's box.
  if (perms.includes('bridge') && granted('bridge')) return { name, need: 'code' };
  if (perms.includes('saves') && granted('saves')) return { name, need: 'saves' };
  if (perms.some((p) => (p === 'archives' || p.startsWith('call:')) && granted(p))) return { name, need: 'mods' };
  return { name };
}
// The page's own guard (preload.js): turned on with the boxes before the first event, answered by
// the page itself, and off again after the last.
let assistGuardSeq = 0;
const assistGuardAcks = new Map(); // id -> { w, done(ok) }
ipcMain.on('rednode:assist-guard-ack', (event, id) => {
  const r = assistGuardAcks.get(id);
  if (r && r.w.win.webContents === event.sender) r.done(true);
});
function assistGuard(w, boxes, on) {
  if (w.win.isDestroyed()) return Promise.resolve(false);
  const id = ++assistGuardSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      assistGuardAcks.delete(id);
      resolve(false);
    }, 2000);
    assistGuardAcks.set(id, {
      w,
      done: (ok) => {
        clearTimeout(timer);
        assistGuardAcks.delete(id);
        resolve(ok);
      },
    });
    w.win.webContents.send('rednode:assist-guard', { id, on, boxes: [...boxes] });
  });
}
// The key of the caller's running test session: its token. A session follows its assistant's
// renewed sign-in: Claude Code renews its access token (they live 24 h) and sessions are kept by
// token, so a session went silent mid-run (EDGEweb, 2026-12-31). When the caller's token holds none,
// a live session of the same sign-in client moves to it, but only if that session's own token no
// longer works: two assistants may share one sign-in registration, and a live token is another's.
function testSessionKey(ctx) {
  const token = ctx?.token;
  if (!token) return null;
  if (testSessions.has(token)) return token;
  if (!ctx.client || !oauth) return token;
  for (const [old, s] of testSessions) {
    if (s.client !== ctx.client || s.ends <= Date.now()) continue;
    if (oauth.check(old)) continue; // still a working token: another assistant's session
    testSessions.delete(old);
    testSessions.set(token, s);
    if (inputPlay?.token === old) inputPlay.token = token;
    if (pointHeldBy === old) pointHeldBy = token;
    if (testDenied.has(old)) {
      testDenied.set(token, testDenied.get(old));
      testDenied.delete(old);
    }
    log(`Test session: ${s.name}'s session carried over to its renewed sign-in`);
    return token;
  }
  return token;
}

// The boxes of the caller's running test session (window_input and window_controls), or none.
function sessionBoxes(ctx) {
  const key = testSessionKey(ctx);
  const s = key ? testSessions.get(key) : null;
  return s && s.ends > Date.now() ? new Set(s.boxes) : new Set();
}
const windowInputs = createWindowInput({ windowOfApp: (id) => windowOfApp(id), log: (t) => log(t), policy: windowInputPolicy, guard: assistGuard, route: (w, e, held) => assistRoute(w, e, held) });

// ---------- pipe ----------

function writeMessage(type, payload) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(type, 0);
  header.writeUInt32LE(payload.length, 4);
  return socket.write(Buffer.concat([header, payload]));
}

function sendJson(object) {
  if (connected) writeMessage(TYPE_JSON, Buffer.from(JSON.stringify(object), 'utf8'));
}

function unionRect(a, b) {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

// Sends the changed part of a window's image. While the pipe is busy, changes
// are merged and only the newest image is kept.
function sendFrame(windowId, image, dirty) {
  if (!connected || !windows.has(windowId)) return;
  const size = image.getSize();
  const full = { x: 0, y: 0, width: size.width, height: size.height };
  const area = dirty && dirty.width > 0 && dirty.height > 0 ? dirty : full;
  if (!writable) {
    const queued = pendingFrames.get(windowId);
    pendingFrames.set(windowId, { image, dirty: unionRect(queued?.dirty, area) });
    return;
  }
  // Clip to the image, in whole pixels.
  const x = Math.max(0, Math.floor(area.x));
  const y = Math.max(0, Math.floor(area.y));
  const width = Math.min(size.width - x, Math.ceil(area.x + area.width) - x);
  const height = Math.min(size.height - y, Math.ceil(area.y + area.height) - y);
  if (width <= 0 || height <= 0) return;
  const isFull = width === size.width && height === size.height;
  const pixels = (isFull ? image : image.crop({ x, y, width, height })).toBitmap(); // BGRA, premultiplied
  const head = Buffer.alloc(28);
  [windowId, size.width, size.height, x, y, width, height].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  writable = writeMessage(TYPE_RECT, Buffer.concat([head, pixels]));
  frames += 1;
  bytes += pixels.length;
  windowStats.get(windowId).frames += 1;
}

// A saved position, if it was saved for the manifest's size: a package whose window changed
// size (a small panel that became a full-screen page) starts at its anchor again (#8).
// Positions saved before sizes were kept have none, and are ignored once.
function savedPlace(m) {
  const saved = positions[m.id];
  return saved && saved.width === m.width && saved.height === m.height ? saved : null;
}

// A window's size now: the manifest's, or the player's for a resizable window.
function sizeOf(w) {
  const m = w.app.manifest;
  if (m.fill === 'screen') return fillSize(m);
  return w.size ?? { width: m.width, height: m.height };
}

// The game view in reference pixels (1080 high), from the plugin's screen event; null until the first.
let gameScreen = null;
// What the plugin says of the game's window (#56): { windowed, pointer: 'follows' | 'raw' }, null until it does.
let gameWindow = null;

// The size of a window that fills the screen: the game view, or the manifest's size until the plugin has told it.
// Pages are at most 4096 pixels wide, enough for 32:9 (3840).
function fillSize(m) {
  if (!gameScreen) return { width: m.width, height: m.height };
  return { width: Math.min(4096, Math.max(1, gameScreen.width)), height: Math.min(4096, Math.max(1, gameScreen.height)) };
}

// The game view changed (or the plugin connected): windows that fill the screen follow it.
function onScreen(m) {
  const width = Math.round(Number(m.width) || 0);
  const height = Math.round(Number(m.height) || 0);
  if (width < 1 || height < 1) return;
  const changed = !gameScreen || gameScreen.width !== width || gameScreen.height !== height;
  gameScreen = { width, height, backBufferWidth: Number(m.backBufferWidth) || 0, backBufferHeight: Number(m.backBufferHeight) || 0 };
  if (!changed) return;
  log(`The game view is ${gameScreen.backBufferWidth} x ${gameScreen.backBufferHeight} (${width} x ${height} reference pixels)`);
  for (const w of windows.values()) {
    if (w.app.manifest.fill !== 'screen' || w.win.isDestroyed()) continue;
    const size = fillSize(w.app.manifest);
    w.win.setContentSize(size.width, size.height);
    if (connected) openInGame(w);
    toPage(w, { event: 'window-info', info: windowInfo(w) });
  }
}

// The size a resizable window was left at, kept with its position.
function savedSize(m) {
  const s = m.resizable ? savedPlace(m)?.size : null;
  return s ? clampSize(m, s.width, s.height) : null;
}

function clampSize(m, width, height) {
  return {
    width: Math.round(Math.min(4096, Math.max(m.minWidth, Number(width) || m.width))),
    height: Math.round(Math.min(4096, Math.max(m.minHeight, Number(height) || m.height))),
  };
}

// Tells the plugin about a window. A saved position wins over the manifest's anchor.
function openInGame(w) {
  const m = w.app.manifest;
  const saved = m.fill === 'screen' ? null : savedPlace(m);
  const place = m.fill === 'screen' ? { anchor: 'top-left', x: 0, y: 0 } : saved ? { anchor: 'top-left', x: saved.x, y: saved.y } : { anchor: m.anchor, x: m.x, y: m.y };
  sendJson({
    cmd: 'window.open',
    window: w.id,
    ...place,
    ...sizeOf(w),
    kind: m.kind,
    hideWith: m.hideWith,
    draggable: m.kind !== 'hud' && m.fill !== 'screen',
    onHud: shownInPassive(w),
    layer: windowLayer(w),
    hidden: windowHidden(w),
    ...(w.app.pins ? { atlas: true } : {}),
  });
  sendJson({ cmd: 'window.drag', window: w.id, regions: w.dragRegions });
  if (w.escapeLock) sendJson({ cmd: 'keys.lock', window: w.id, escape: true });
  takeKeysOnOpen(w);
  repaint(w.win.webContents); // send a full frame now
}

// A package the player switched on from the launcher or the Mod Manager: its first window to
// open takes the keyboard, so the Mod Manager's search box is typed into at once. A new window
// never took it before 0.77.0, and keys stayed with the launcher.
const keysOnOpen = new Map(); // package id -> when it was switched on
const KEYS_ON_OPEN_MS = 10000;
function takeKeysOnOpen(w) {
  const id = w.app.manifest.id.split('~')[0];
  const at = keysOnOpen.get(id);
  if (at === undefined || w.app.debugger || w.app.manifest.kind === 'hud') return;
  keysOnOpen.delete(id);
  if (Date.now() - at > KEYS_ON_OPEN_MS || windowHidden(w)) return;
  sendJson({ cmd: 'window.front', window: w.id });
}

function connect() {
  let buffer = Buffer.alloc(0);
  socket = net.connect(PIPE);

  socket.on('connect', () => {
    connected = true;
    writable = true;
    log('Connected to the game');
    sendJson({ cmd: 'host', pid: process.pid }); // lets the plugin open our texture handles
    // What an earlier host's packages tried on game widgets, and never put back, goes back now.
    if (!inkTriers.size) bridgeCall('ink.reset', { all: true }).catch(() => {});
    startHold = settings.openAtStart === false;
    if (startHold) log('Open at start is off: only HUD widgets show until the overlay is opened (F10)');
    for (const w of windows.values()) openInGame(w);
    pinsHost.resend();
    if (surfaces.size) sendSurfaces();
    toAllPages({ event: 'link', connected: true });
    stateChanged();
  });

  socket.on('drain', () => {
    writable = true;
    for (const [id, queued] of pendingFrames) {
      pendingFrames.delete(id);
      sendFrame(id, queued.image, queued.dirty);
      if (!writable) break;
    }
  });

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 8) {
      const type = buffer.readUInt32LE(0);
      const length = buffer.readUInt32LE(4);
      if (buffer.length < 8 + length) break;
      const payload = buffer.subarray(8, 8 + length);
      buffer = buffer.subarray(8 + length);
      if (type === TYPE_JSON) onGameMessage(JSON.parse(payload.toString('utf8')));
    }
  });

  socket.on('error', () => {}); // 'close' follows
  socket.on('close', () => {
    if (connected) {
      log('Disconnected from the game');
      toAllPages({ event: 'link', connected: false });
    }
    for (const token of [...testSessions.keys()]) endTestSession(token, "the game's link dropped");
    modeBeforeTestAsk = null;
    if (mouseTake) endTake("the game's link dropped", { putBack: false });
    connected = false;
    stateChanged();
    pendingFrames.clear();
    // The plugin's sounds and volumes belong to that connection.
    soundOwners.clear();
    mixKnown = false;
    releaseSharedFrames(() => true);
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new Error('Disconnected from the game'));
      pending.delete(id);
    }
    setTimeout(connect, 2000); // the game may not be running yet
  });
}

// ---------- messages from the game ----------

const KEYS = {
  8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Control', 18: 'Alt', 27: 'Escape', 32: 'Space',
  33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 46: 'Delete',
};
function keyName(vk) {
  if (KEYS[vk]) return KEYS[vk];
  if ((vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a)) return String.fromCharCode(vk);
  if (vk >= 0x70 && vk <= 0x87) return `F${vk - 0x6f}`;
  return null;
}

let ctrlDown = false;
let shiftDown = false;
let altDown = false;
let swallowChar = false;
// Editing shortcuts for a frame in another process, run by the host. A page gets Ctrl+V and
// the rest as keys, with their modifiers, and Chromium runs the editing command unless the
// page takes the key (preventDefault), as in a browser (#33; checked in the mock game: the
// host running them as well copied and pasted twice).
const EDIT_KEYS = {
  V: (wc) => wc.paste(),
  C: (wc) => wc.copy(),
  X: (wc) => wc.cut(),
  A: (wc) => wc.selectAll(),
  Z: (wc, shift) => (shift ? wc.redo() : wc.undo()),
  Y: (wc) => wc.redo(),
};

// The held mouse buttons of a window, as sendInputEvent modifiers.
function heldButtons(w) {
  return w.held ? [...w.held].map((b) => `${b}ButtonDown`) : [];
}

// Ctrl, Shift and Alt for an input message (#33): the plugin reads them from Windows at each
// event ("mods"); an older plugin sent none, so the keys heard so far stand in.
function keyMods(m) {
  if (Array.isArray(m.mods)) return m.mods.filter((k) => k === 'control' || k === 'shift' || k === 'alt');
  return [ctrlDown && 'control', shiftDown && 'shift', altDown && 'alt'].filter(Boolean);
}

// A window's router for input into frames in another process (#31), made when it first has one.
function frameRouter(w) {
  if (w.frames) return w.frames.active() ? w.frames : null;
  if (!hasRemoteFrames(w.win.webContents)) return null;
  w.frames = createRouter(w.win.webContents, log);
  return w.frames;
}

// window_input's events (window-input.js) over a frame in another process go through the
// window's router, as the player's own do (EDGEmobile's MB9: a click on EDGEphone's screen
// stopped at the <iframe>). True when the router took the event; false when the page itself
// should get it by sendInputEvent. `held` is the call's own set of held buttons, already updated.
const VK_OF_KEY = { ...Object.fromEntries(Object.entries(KEYS).map(([vk, n]) => [n, Number(vk)])), Insert: 45 };
function vkOfKey(keyCode) {
  const k = String(keyCode ?? '');
  if (VK_OF_KEY[k]) return VK_OF_KEY[k];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(k)) return 0x6f + Number(k.slice(1));
  if (k.length === 1) {
    const c = k.toUpperCase().charCodeAt(0);
    if ((c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a)) return c;
  }
  return null;
}
async function assistRoute(w, e, held) {
  if (w.win.isDestroyed()) return false;
  const router = frameRouter(w);
  if (!router) return false;
  const mods = (e.modifiers ?? []).filter((k) => k === 'control' || k === 'shift' || k === 'alt');
  switch (e.type) {
    case 'mouseMove':
    case 'mouseDown':
    case 'mouseUp':
      return router.mouse({ type: e.type, x: e.x, y: e.y, button: e.button }, held);
    case 'mouseWheel':
      // sendInputEvent's deltaY and the plugin's delta share a sign: positive scrolls up.
      return router.mouse({ type: 'mouseWheel', x: e.x, y: e.y, delta: e.deltaY }, held);
    case 'keyDown':
    case 'keyUp': {
      if (!router.hasFocus()) return false;
      const vk = vkOfKey(e.keyCode);
      return vk === null ? false : router.key(e.type, vk, mods);
    }
    case 'char': {
      if (!router.hasFocus()) return false;
      const code = String(e.keyCode).charCodeAt(0);
      // Enter's own keyDown already carries its text into the frame, as the player's does.
      if (code < 32) return true;
      return router.char(code);
    }
    default:
      return false;
  }
}

function onInput(m) {
  const w = windows.get(m.window);
  if (!w || w.win.isDestroyed()) return;
  const router = frameRouter(w);
  if (router) router.push(m, (one) => (w.win.isDestroyed() ? null : inputTo(w, one, router)));
  else inputTo(w, m, null);
}

// One input message for a window: to the page by sendInputEvent, or through the router to a
// frame in another process under the cursor (or the frame clicked last, for keys).
// Presses of the same button close together in time and place count up, as the plugin counts
// a title bar's double-click (450 ms, 6 px), so a page hears dblclick; a release carries its
// press's count. Every press went as one click before 0.55.1, and no page heard a dblclick.
const DOUBLE_CLICK_MS = 450;
const DOUBLE_CLICK_SLOP = 6;
function clickCountOf(w, m) {
  const last = w.lastPress;
  if (m.type === 'mouseUp') return last?.button === m.button ? last.count : 1;
  const now = Date.now();
  const again = last && last.button === m.button && now - last.at <= DOUBLE_CLICK_MS && Math.abs(last.x - m.x) <= DOUBLE_CLICK_SLOP && Math.abs(last.y - m.y) <= DOUBLE_CLICK_SLOP;
  w.lastPress = { button: m.button, x: m.x, y: m.y, at: now, count: again ? last.count + 1 : 1 };
  return w.lastPress.count;
}

async function inputTo(w, m, router) {
  const wc = w.win.webContents;
  switch (m.type) {
    case 'mouseMove':
    case 'mouseLeave':
      // With the pointer locked, the raw movement is in dx, dy. Chromium drops movementX
      // and movementY from injected moves (found in testing), so the page's Pointer Lock
      // code in preload.js makes the pointermove itself.
      // The plugin sends a leave only with no button held: a safety net for a lost mouseUp.
      if (m.type === 'mouseLeave') w.held?.clear();
      if (m.dx !== undefined) toPage(w, { event: 'pointer-move', dx: m.dx, dy: m.dy });
      else if (!(router && (await router.mouse(m, w.held ?? new Set())))) wc.sendInputEvent({ type: m.type, x: m.x, y: m.y, modifiers: [...heldButtons(w), ...keyMods(m)] });
      break;
    case 'mouseDown':
    case 'mouseUp':
      // A move must say which buttons are held, or Chromium never starts a page's pointer
      // capture and a drag (a resize grip, a column edge) ends as soon as the cursor leaves
      // the element (found in testing).
      w.held ??= new Set();
      if (m.type === 'mouseDown') w.held.add(m.button);
      else w.held.delete(m.button);
      const clickCount = clickCountOf(w, m);
      if (router && (await router.mouse(m, w.held))) break;
      wc.sendInputEvent({ type: m.type, x: m.x, y: m.y, button: m.button, clickCount, modifiers: [...heldButtons(w), ...keyMods(m)] });
      break;
    case 'mouseWheel':
      if (router && (await router.mouse(m, w.held ?? new Set()))) break;
      wc.sendInputEvent({ type: 'mouseWheel', x: m.x, y: m.y, deltaX: 0, deltaY: m.delta, modifiers: keyMods(m) });
      break;
    case 'keyDown':
    case 'keyUp': {
      // The plugin sends Ctrl, Shift and Alt as keys of their own too; their state stands in
      // for a plugin that sends no "mods".
      if (m.vk === 17) ctrlDown = m.type === 'keyDown';
      if (m.vk === 16) shiftDown = m.type === 'keyDown';
      if (m.vk === 18) altDown = m.type === 'keyDown';
      const modifiers = keyMods(m);
      const ctrl = modifiers.includes('control');
      // The Key binding window hears the keys themselves, by their Windows codes, as the
      // plugin will watch for them. Esc and F10 never come here.
      if (bindAsk && w.app.manifest.id === 'keybind' && w.app.builtin) {
        bindAskInput(m);
        swallowChar = m.type === 'keyDown';
        break;
      }
      // Ctrl+1 to 9: switch to that space. The key is not passed on, nor the digit it types.
      if (ctrl && m.vk >= 0x31 && m.vk <= 0x39) {
        if (m.type === 'keyDown') {
          const name = spaces().names[m.vk - 0x31];
          if (name) switchSpace(name);
          swallowChar = true;
        }
        break;
      }
      const keyCode = keyName(m.vk);
      if (m.type === 'keyDown' && ctrl && EDIT_KEYS[keyCode] && router?.hasFocus()) {
        // A frame in another process: the host runs it, as before #33 (whether DevTools' keys
        // would run the command there is unverified).
        EDIT_KEYS[keyCode](wc, modifiers.includes('shift'));
        break;
      }
      if (router && (await router.key(m.type, m.vk, modifiers))) break;
      if (keyCode) wc.sendInputEvent({ type: m.type, keyCode, modifiers });
      break;
    }
    case 'char':
      if (swallowChar) {
        swallowChar = false; // the digit of a Ctrl+number space switch
        break;
      }
      // Control characters (Ctrl+V makes 0x16) would arrive as junk; real keys came as keyDown.
      if (m.code >= 32 && !(router && (await router.char(m.code)))) wc.sendInputEvent({ type: 'char', keyCode: String.fromCharCode(m.code) });
      break;
    default:
      break;
  }
}

function onFocus(windowId) {
  for (const w of windows.values()) {
    const focused = w.id === windowId;
    // Chromium only draws the text caret and :focus styles in a focused page.
    // focusOnWebView focuses the page without taking OS focus from the game.
    if (focused) w.win.focusOnWebView();
    else w.win.blurWebView();
    toPage(w, { event: 'focus', focused });
  }
}

function onGameMessage(m) {
  if (m.id !== undefined) {
    const p = pending.get(m.id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error));
    else p.resolve(m.result);
    return;
  }
  switch (m.event) {
    case 'input':
      onInput(m);
      return;
    case 'app-key':
      onAppKey(m.vk | 0, (m.mods | 0) & 7);
      return;
    case 'hotkey':
      onHotkey(m.vk | 0, (m.mods | 0) & 7);
      return;
    case 'game-cursor':
      if (cursorProber) {
        for (const w of windowsOfPackage(cursorProber)) toPage(w, m);
        if (mods?.has(cursorProber)) mods.toMod(cursorProber, m);
      }
      return;
    case 'capture':
      onCapture(m);
      return;
    case 'screen':
      onScreen(m);
      return;
    case 'front':
      onGameFront(!!m.front);
      return;
    case 'game-window':
      // #56: the game in a window smaller than its screen, and whether the cursor follows the Windows pointer.
      gameWindow = { windowed: m.windowed === true, pointer: m.pointer === 'follows' ? 'follows' : 'raw' };
      log(`The game is ${gameWindow.windowed ? 'in a window' : 'full screen'}; the overlay's cursor ${gameWindow.pointer === 'follows' ? 'follows the Windows pointer' : 'moves by raw mouse input'}`);
      return;
    case 'focus':
      onFocus(m.window);
      return;
    case 'moved': {
      const w = windows.get(m.window);
      if (w?.fitMoved > 0) {
        w.fitMoved--; // a question window fitted to its content: no place to keep
        return;
      }
      if (w && w.app.manifest.fill !== 'screen') {
        const { width, height } = w.app.manifest;
        const first = !positions[w.app.manifest.id];
        positions[w.app.manifest.id] = { x: m.x, y: m.y, width, height, ...(w.size ? { size: w.size } : {}) };
        writeJson('window-positions.json', positions);
        if (first) toPage(w, { event: 'window-info', info: windowInfo(w) }); // Reset position is offered now
      }
      return;
    }
    case 'perf': {
      lastGamePerf = m;
      const host = hostPerf();
      toAllPages({ event: 'perf', game: m, host });
      logPerf(m, host);
      return;
    }
    case 'frame-done':
      for (const fid of m.frames ?? []) {
        const f = sharedFrames.get(fid);
        if (f) {
          f.texture.release();
          sharedFrames.delete(fid);
        }
      }
      return;
    case 'window-refused': {
      // The game draws at most m.limit windows at once; this one will not show.
      const w = windows.get(m.window);
      log(`The game refused the window of ${w ? w.app.manifest.id : `window ${m.window}`}: ${m.limit} windows are already open. Close some apps or mod windows.`);
      return;
    }
    case 'shared-failed':
      log(`The game could not use GPU sharing (${m.error}). Switching to the CPU path.`);
      setRenderPath('cpu', false);
      return;
    case 'hello':
    case 'overlay':
      mode = m.mode;
      log(m.event === 'hello' ? `Game says hello (${m.plugin}), mode ${mode}` : `Mode ${mode}`);
      for (const w of [...modeWaiters]) w(mode);
      if (m.event === 'hello') {
        modeByKey = null;
        pauseHide = null;
        modeBeforeTestAsk = null; // a new game: the old one's mode is not this one's
        if (mouseTake) endTake('the game said hello', { putBack: false });
        if (immersiveOwner) endImmersive('the game said hello');
        immersiveNoteShown = false;
        modeByTake = null;
        modeBy = 'player';
        gameFront = true;
        endKeyView('the game said hello');
        sendAppKeys();
        sendClickAway();
        sendPlainModdedLoad();
        nodesStarted = false; // a new plugin (the game started again) has no hooks yet
        if (streamHolder) {
          log(`World streaming: around V again (${streamHolder}: the game started again)`);
          streamHolder = null;
          notifyLauncher();
        }
        startWorldNodesFor();
      } else {
        pauseOnMode(mode);
        appKeysOnMode(mode);
        mouseOnMode(mode);
      }
      if (mode === 'interactive') endStartHold();
      if (mode !== 'interactive') onFocus(0);
      // Windows not pinned to the HUD appear and disappear with the mode: give them a frame.
      if (m.event === 'overlay') for (const w of windows.values()) if (!w.win.isDestroyed()) repaint(w.win.webContents);
      toAllPages(m);
      stateChanged();
      return;
    case 'ui-state': {
      // loading: an older plugin sends none, so it follows world there.
      const next = { menu: !!m.menu, photoMode: !!m.photoMode, scene: !!m.scene, mainMenu: !!m.mainMenu, world: !!m.world, pauseMenu: !!m.pauseMenu, loading: m.loading === undefined ? !m.world : !!m.loading };
      const changed = JSON.stringify(next) !== JSON.stringify(uiState);
      onUiStateForSound(uiState, next);
      if (next.world && !uiState.world) weatherAfterLoad();
      // N2d: streaming elsewhere never outlives the world it was set in: a save load or the main
      // menu gives it back to V (N2d's first run kept it across a load, and V fell again).
      if (!next.world && uiState.world && streamHolder) streamGone(streamHolder, 'the game left the world (a load or the main menu)', { putBack: false });
      // #70: V's held restrictions and aim block went with the world they were set in (not saved).
      if (!next.world && uiState.world) actorsLeftWorld();
      // #76: a save load ends every effect itself; only the handles are let go.
      if (!next.world && uiState.world) for (const id of [...effectsOf.keys()]) effectsGone(id, 'the game left the world', { kill: false });
      // #73: a take ends when a game menu opens or a save loads. The pause menu hides the overlay
      // itself: then the take leaves the mode alone and the pause menu's close gives back the mode
      // from before the take (two changes of mode at once would race).
      let fromBeforeTake = null;
      if (mouseTake && next.pauseMenu && !uiState.pauseMenu && settings.hidePauseMenu !== false) {
        fromBeforeTake = mouseTake.waiting ? null : mouseTake.from;
        endTake('a game menu opened', { putBack: false });
      } else if (mouseTake && ((next.menu && !uiState.menu) || (next.pauseMenu && !uiState.pauseMenu))) endTake('a game menu opened');
      else if (mouseTake && !next.world && uiState.world) endTake('a save loads');
      if (next.pauseMenu !== uiState.pauseMenu) onPauseMenu(next.pauseMenu);
      if (fromBeforeTake && pauseHide) pauseHide.from = fromBeforeTake;
      uiState = next;
      saves.onState(next);
      // A window hidden with the game's UI loses its texture in the game. Repaint every
      // window, so one that is shown again gets a frame even if its page is idle.
      if (changed) for (const w of windows.values()) if (!w.win.isDestroyed()) repaint(w.win.webContents);
      toAllPages(m);
      stateChanged();
      return;
    }
    case 'game':
      if (m.name === 'REDnode.SessionEnd') {
        endPlacing({ cancelled: 'session' });
        pinsHost.gone(null, 'the game session ended');
      }
      // #61: each new player puppet (the main menu's, every save load's) reports V's combat state
      // once, so the same state could come twice ("left combat" with no fight). Pass on changes only.
      if (m.name === 'combat') {
        const inCombat = Number(m.value) === 1;
        if (inCombat === lastInCombat) return;
        lastInCombat = inCombat;
      }
      if (m.name === 'saves.list' || m.name === 'saves.saved' || m.name === 'saves.deleted') saves.onGameEvent(m);
      toAllPages(m);
      mods?.broadcast(m);
      return;
    case 'pins.camera':
      pinsHost.camera(m);
      return;
    case 'pin-click':
      onPinClick(m);
      return;
    case 'pin-place':
      onPinPlace(m);
      return;
    case 'sound-end':
      onSoundEnd(m);
      return;
    case 'sound-trace':
      onSoundTrace(m);
      return;
    case 'pointer-lock': {
      // The plugin began or ended a window's pointer lock: the page's Pointer Lock follows.
      const w = windows.get(m.window);
      if (w) toPage(w, { event: 'pointer-lock', locked: !!m.locked, why: m.why ?? null });
      if (!m.locked && m.why) log(`Pointer lock of ${w?.app.manifest.id ?? m.window} ended: ${m.why}`);
      return;
    }
    case 'title-dblclick': {
      // A double-click on a window's title bar: the page decides (rn-window rolls up).
      const w = windows.get(m.window);
      if (w) toPage(w, m);
      return;
    }
    case 'repaint': {
      // The game has started drawing and threw away the frames it got before, or
      // shows one window that has nothing to draw yet: send fresh frames.
      const target = m.window ? [windows.get(m.window)].filter(Boolean) : [...windows.values()];
      for (const w of target) if (!w.win.isDestroyed()) repaint(w.win.webContents);
      return;
    }
    default:
      break;
  }
  toAllPages(m);
}

// ---------- GPU sharing ----------

// Sends a GPU texture handle instead of pixels. The texture stays ours until
// the game answers frame-done, or a second has passed.
// Makes a page send a new frame. invalidate() alone sends nothing with GPU sharing
// when the page has not changed (seen in the C3 test: the launcher and REDagent
// stayed invisible), so a 1-pixel, almost transparent mark is drawn for two
// frames. Its alpha is below the plugin's click-through threshold.
const REPAINT_SCRIPT = `(() => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;background:rgba(0,0,0,0.01);pointer-events:none;z-index:2147483647';
  document.documentElement.appendChild(d);
  requestAnimationFrame(() => requestAnimationFrame(() => d.remove()));
})()`;
function repaint(wc) {
  wc.invalidate();
  wc.executeJavaScript(REPAINT_SCRIPT, true).catch(() => {});
}

function sendShared(windowId, texture) {
  const info = texture.textureInfo;
  const handle = info.handle?.ntHandle;
  if (!connected || !windows.has(windowId) || !handle) {
    texture.release();
    return;
  }
  const frameId = nextFrameId++;
  sharedFrames.set(frameId, { texture, windowId, at: Date.now() });
  const msg = Buffer.alloc(24);
  msg.writeUInt32LE(windowId, 0);
  msg.writeUInt32LE(info.codedSize.width, 4);
  msg.writeUInt32LE(info.codedSize.height, 8);
  msg.writeUInt32LE(frameId, 12);
  msg.writeBigUInt64LE(handle.readBigUInt64LE(0), 16);
  writable = writeMessage(TYPE_SHARED, msg);
  frames += 1;
  windowStats.get(windowId).frames += 1;
}

function releaseSharedFrames(test) {
  let n = 0;
  for (const [fid, f] of sharedFrames) {
    if (!test(f)) continue;
    f.texture.release();
    sharedFrames.delete(fid);
    n += 1;
  }
  return n;
}

// Switches between GPU sharing and the CPU path by reopening every window.
function setRenderPath(path, save = true) {
  if (renderPath === path) return;
  renderPath = path;
  if (save) {
    settings.renderPath = path;
    writeJson('settings.json', settings);
  }
  log(`Render path: ${path}`);
  const open = [...windows.values()].map((w) => w.app);
  for (const entry of open) closeApp(entry.manifest.id);
  releaseSharedFrames(() => true);
  for (const entry of open) openApp(entry);
  notifyLauncher();
}

// ---------- what the host costs ----------

// Writes a perf line to the log every 5 seconds, so a test run can be compared
// afterwards without reading numbers off the screen.
let perfLogAt = 0;
function logPerf(game, host) {
  if (Date.now() - perfLogAt < 5000) return;
  perfLogAt = Date.now();
  const open = [...windows.values()].map((w) => w.app.manifest.id);
  log(
    `Perf ${host.renderPath}${open.includes('stress') ? ' +stress' : ''}: game ${game.fps.toFixed(0)} fps; ` +
      `overlay CPU ${game.cpuMs.toFixed(2)} ms (worst ${game.cpuMsMax.toFixed(2)}; ` +
      `GPU wait ${(game.waitMs ?? 0).toFixed(2)}, opening ${(game.openMs ?? 0).toFixed(2)}), ` +
      `textures opened ${(game.opensPerSec ?? 0).toFixed(0)}/s, reused ${(game.reusedPerSec ?? 0).toFixed(0)}/s, ` +
      `GPU ${game.gpuMs.toFixed(2)} ms (worst ${game.gpuMsMax.toFixed(2)}); ` +
      `uploads ${game.uploadMBps.toFixed(1)} MB/s, shared ${(game.sharedPerSec ?? 0).toFixed(0)}/s; ` +
      `game calls ${(game.callsPerSec ?? 0).toFixed(0)}/s, ${(game.callMsPerFrame ?? 0).toFixed(2)} ms a frame (worst ${(game.callMsMax ?? 0).toFixed(2)}); ` +
      `host ${host.memoryMB} MB in ${host.processes} processes, CPU ${host.cpuPercent}%, sent ${host.sentMBps.toFixed(1)} MB/s`,
  );
}

let lastPerfAt = Date.now();
function takeBytes() {
  const b = bytes;
  bytes = 0;
  return b;
}
function hostPerf() {
  const now = Date.now();
  const seconds = Math.max(0.001, (now - lastPerfAt) / 1000);
  lastPerfAt = now;
  const metrics = app.getAppMetrics();
  const perWindow = [...windows.values()].map((w) => ({
    id: w.app.manifest.id,
    fps: Math.round((windowStats.get(w.id)?.frames ?? 0) / seconds),
  }));
  for (const s of windowStats.values()) s.frames = 0;
  return {
    memoryMB: Math.round(metrics.reduce((n, p) => n + (p.memory?.workingSetSize ?? 0), 0) / 1024),
    cpuPercent: Math.round(metrics.reduce((n, p) => n + (p.cpu?.percentCPUUsage ?? 0), 0)),
    processes: metrics.length,
    sentMBps: +(takeBytes() / 1048576 / seconds).toFixed(2),
    renderPath,
    sharedOutstanding: sharedFrames.size,
    windows: perWindow,
  };
}

// ---------- the bridge for apps ----------

// Calls a bridge method in the game. Apps and mods both come through here.
function bridgeCall(method, params, ms = 5000) {
  if (typeof method !== 'string') return Promise.reject(new Error('method must be a string'));
  if (!connected) return Promise.reject(new Error('Not connected to the game'));
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`The game did not answer within ${ms / 1000} seconds`));
    }, ms);
    pending.set(id, { resolve, reject, timer });
    sendJson({ id, method, params });
  });
}

function modLogFile() {
  return logFile ? path.join(path.dirname(logFile), 'rednode-mods.log') : dataFile('rednode-mods.log');
}

function hostState() {
  const solo = soloOwner ? { id: soloOwner, name: apps.get(soloOwner)?.manifest.name ?? soloOwner } : null;
  const streaming = streamHolder ? { id: streamHolder, name: apps.get(streamHolder)?.manifest.name ?? streamHolder } : null;
  const s = spaces();
  return {
    connected, mode, windowed, gameWindow, version: VERSION, game: gameState(), theme: theme(), developer: !!settings.developer, solo, streaming,
    tooltips: settings.tooltips !== false,
    spaces: { names: [...s.names], current: s.current },
  };
}

// ---------- TweakDB changes per package (TweakDB API, T2) ----------
//
// The first time a package changes a flat, the host keeps the flat's value from before;
// when the package stops (switched off, restarted, hot reloaded, crashed) the host puts
// those values back, newest change first. Flats a package added cannot be removed from
// TweakDB, so they stay until the game closes, as do records it cloned or created.
// If two packages change the same flat, the one that stops first restores what it found.

const tweakJournal = new Map(); // package id -> Map(path -> { type, value } before its first change, or null)
const undoing = new Map(); // package id -> the promise of its undo in progress

// Game calls per package, counted for the Task Manager: id -> { calls, ms } since the last sample.
const gameCounts = new Map();

async function packageCall(id, method, params) {
  const started = performance.now();
  try {
    return await packageCallNow(id, method, params);
  } finally {
    if (id) {
      const c = gameCounts.get(id) ?? { calls: 0, ms: 0 };
      c.calls += 1;
      c.ms += performance.now() - started;
      gameCounts.set(id, c);
    }
  }
}

async function packageCallNow(id, method, params) {
  // A restarted package waits until its old changes are undone, so it never saves a
  // half-restored value as the original.
  if (id && undoing.has(id)) await undoing.get(id);
  if (typeof method === 'string' && method.startsWith('sound.')) return soundCall(id, method, params);
  // ui.copy: any package may write the clipboard (never read it).
  if (method === 'clipboard.write') {
    clipboard.writeText(String(params?.text ?? ''));
    return true;
  }
  if (method === 'archives.reload') return reloadArchives({ id }, params);
  // Which of the named files are in the game's archive/pc/mod (world.speak's check, 0.106.3): a
  // name only, no path, no reading of what is inside.
  if (method === 'archives.installed') {
    const names = Array.isArray(params?.names) ? params.names.map(String).filter((n) => /^[^\\/:*?"<>|]+$/.test(n)).slice(0, 20) : [];
    const dir = GAME_DIR ? path.join(GAME_DIR, 'archive', 'pc', 'mod') : null;
    return Object.fromEntries(names.map((n) => [n, !!dir && fs.existsSync(path.join(dir, n))]));
  }
  // #79: the people in a package's running scenes.play scene, kept past its stop until the scene ends.
  if (method === 'scene.track') return trackScene(id, params);
  if (method === 'scene.untrack') return untrackScene(id, params?.fact);
  // #76: world.playEffect's effects, ended by the host when their package stops (removing their owner does not).
  if (method === 'fx.track') return trackEffect(id, params);
  if (method === 'fx.untrack') return untrackEffect(id, params?.name);
  // Spike S1 of the semi-native apps: a copy of the game's own cursor drawn where the game draws it.
  if (method === 'cursor.probe') return cursorProbe(id, params);
  // agent.testSession (0.106.0): the assistant package learns of a test session that lets assistants
  // use it, and its spending cap.
  if (method === 'testsession.state') return agentTestSession(id);
  if (method === 'testsession.spent') {
    agentTestSession(id); // the assistant package only
    noteAgentSpend(params?.usd);
    return agentTestSession(id);
  }
  // ui.hotkey (#77): a key the package hears with the overlay closed.
  if (method === 'hotkey.set') return setPackageHotkey(id, params);
  if (method === 'hotkey.remove') return removePackageHotkey(id, params?.hotkey);
  // ink (I2a): a package touches only its own trees; the plugin keeps them per package.
  if (method === 'ink.apply' || method === 'ink.clear') {
    if (!id) throw new Error('ink is for packages');
    if (method === 'ink.apply') inkUsers.add(id);
    return bridgeCall(method, { ...params, package: id });
  }
  // ink.try (UT3b): changes a game widget's property, put back when the package stops. Only for
  // a package the player allowed admin, as the UI Workbench is.
  if (method === 'ink.try' || method === 'ink.reset' || method === 'ink.tried') {
    const entry = id && apps.get(id);
    if (!entry || !isGranted(id, 'admin')) {
      throw new Error(entry?.manifest.permissions.includes('admin')
        ? `${entry.manifest.name} needs the admin permission for ${method}: allow it in the Mod Manager`
        : `${method} changes the game's own widgets: only a package the player allowed admin can call it`);
    }
    if (method === 'ink.try') inkTriers.add(id);
    const { all, ...rest } = params ?? {};
    return bridgeCall(method, { ...rest, package: id });
  }
  if (method === 'archives.soundState') return bridgeCall('opus.state', { sounds: Array.isArray(params?.sounds) ? params.sounds : [] });
  if (method === 'world.scene') return readSceneFile(id ? apps.get(id) : null, params?.file);
  // #63: a place by its node reference or journal path, and V moved there.
  if (method === 'world.place') return findPlace(params);
  if (method === 'player.teleportTo') return teleportToPlace(params);
  // #57 (57b): the game's saves for anyone; loading one only with the saves permission.
  if (method === 'saves.list') return saves.list(params ?? {});
  if (method === 'saves.load') return loadSaveFor(id, params ?? {});
  if (method === 'saves.save') return savesFor(id, 'save the game').then(() => saves.save(params ?? {}, id));
  if (method === 'saves.delete') return savesFor(id, 'delete saves').then(() => saves.deleteSave(params ?? {}, id));
  // #24: the world node registry. Hidden and outlined nodes are kept per package, shown again and
  // cleared when it stops (worldNodesGone).
  if (typeof method === 'string' && method.startsWith('nodes.')) return nodesCall(id, method, params);
  if (typeof method === 'string' && method.startsWith('stream.')) return streamCall(id, method, params);
  // #46: the weather. A package's hold is given back to the game's cycle when it stops.
  if (typeof method === 'string' && method.startsWith('weather.')) return weatherCall(id, method, params);
  // #57 step 3: keys and the mouse played into the game are for the MCP tool game_input, which
  // asks the player first; a package cannot play them.
  if (typeof method === 'string' && /^input\.(play|state|stop|inject|devices)$/.test(method)) {
    throw new Error('Input to the game is for assistants, through the game_input tool, which asks the player first');
  }
  // #47: V in a package's workspot, given back when the package stops (actorGone).
  if (method === 'actor.note') return noteActor(id, params);
  // #67 (R67-1): a package's own window drawn as a picture on a surface in the world.
  if (method === 'surface.set' || method === 'surface.clear') return surfaceCall(id, method, params);
  // World pins (#43): drawn by the overlay, so they change nothing in the game.
  if (method === 'pins.add') return pinsHost.add(id ?? null, params);
  if (method === 'pins.remove') return pinsHost.remove(id ?? null, params?.id);
  if (method === 'pins.list') return pinsHost.list(params?.all ? null : id ?? null);
  if (method === 'pins.clear') return pinsHost.clear(id ?? null, params?.set ? String(params.set) : undefined);
  if (method === 'pins.style') return pinsHost.restyle(id ?? null, params?.id, params?.style);
  // World lines (world.drawLines, world.drawBox): segments drawn with the pins, a package's own.
  if (method === 'pins.lines') return pinsHost.drawLines(id ?? null, params);
  if (method === 'pins.clearLines') return pinsHost.clearLines(id ?? null, params?.id);
  // WP3: V to a pin, and a package's own sets of pins in .pins.json files.
  if (method === 'pins.goTo') return goToPin(params?.id);
  if (method === 'pins.saveSet') return savePinSet(id, params);
  if (method === 'pins.loadSet') return loadPinSet(id, params);
  if (method === 'pins.showSet') {
    if (!params?.name) throw new Error('world.pinSet.show needs the set\'s name');
    return pinsHost.showSet(id ?? null, String(params.name), params.on !== false);
  }
  // The package's own TweakDB changes still in place, undone when it stops (the Console asks before closing).
  if (method === 'tweakdb.changes') {
    const journal = id ? tweakJournal.get(id) : null;
    const paths = journal ? [...journal.keys()] : [];
    return { paths, restorable: paths.filter((p) => journal.get(p)).length, added: paths.filter((p) => !journal.get(p)).length };
  }
  if (method === 'tweakdb.set' && id && params?.path) {
    const path = String(params.path);
    if (!tweakJournal.has(id)) tweakJournal.set(id, new Map());
    const journal = tweakJournal.get(id);
    if (!journal.has(path)) journal.set(path, await bridgeCall('tweakdb.get', { path }).catch(() => null));
  }
  // Quickhack functions (#42): a package defines under its own id only, and the host takes its
  // defines away when it stops (releaseQuickhacks).
  if (method === 'rtti.call' && params?.class === 'REDnodeQuickhacks' && /^(Define|Release)$/.test(params.fn) && id) {
    params = { ...params, args: [id, ...(Array.isArray(params.args) ? params.args.slice(1) : [])] };
    if (params.fn === 'Define') quickhackOwners.add(id);
  }
  const result = await bridgeCall(method, params);
  if (method === 'rtti.call' && params?.class === 'REDnodeWorld') noteWorldCall(id, params, result);
  return result;
}

// #24: the nodes each package hid or outlined, by id ("0x<sector>:<instance>").
const nodeUsers = new Map(); // package id -> { hidden: Set, outlined: Set }
let nodesStarted = false;

async function nodesCall(id, method, params) {
  if (!['nodes.start', 'nodes.state', 'nodes.pick', 'nodes.get', 'nodes.kinds', 'nodes.near', 'nodes.lookup', 'nodes.highlight', 'nodes.visible'].includes(method)) {
    throw new Error(`Unknown world node call ${method}`);
  }
  const result = await bridgeCall(method, params ?? {});
  if (id && (method === 'nodes.visible' || method === 'nodes.highlight') && params?.id) {
    const u = nodeUsers.get(id) ?? { hidden: new Set(), outlined: new Set() };
    nodeUsers.set(id, u);
    if (method === 'nodes.visible') (params.visible ? u.hidden.delete(params.id) : u.hidden.add(params.id));
    else (params.on === false ? u.outlined.delete(params.id) : u.outlined.add(params.id));
  }
  if (method === 'nodes.start' && !nodesStarted) {
    nodesStarted = true;
    log(`World nodes: registry started by ${id ?? 'an assistant'}`);
  }
  return result;
}

// N2d (#24): the package that has the world streaming around another point than V, or null.
// One at a time, with the "stream" permission; given back when it stops, when the player ends it
// in the launcher, or when the game says hello again (a new plugin streams around V).
let streamHolder = null;
// Where V stood when the streaming went elsewhere: V is put back there when it comes back to V
// (N2d's first run: V's ground unloaded and V fell). Not after a load, which places V itself.
let streamFrom = null;
let streamMode = 'both'; // "both" (0.96.2): V's place streams in too, so V is not put back; "only": the point alone

async function streamCall(id, method, params) {
  if (method === 'stream.state') return { ...(await bridgeCall('stream.state', {})), holder: streamHolder };
  if (method !== 'stream.set' && method !== 'stream.clear') throw new Error(`Unknown stream call ${method}`);
  if (method === 'stream.clear') {
    if (streamHolder && id !== streamHolder) throw new Error(`${apps.get(streamHolder)?.manifest.name ?? streamHolder} has the world's streaming; only it can give it back`);
    return streamGone(id, 'the package gave it back');
  }
  if (!id || !isGranted(id, 'stream')) {
    const entry = id ? apps.get(id) : null;
    throw new Error(
      entry?.manifest.permissions.includes('stream')
        ? `Allow "${entry.manifest.name}" to stream the world elsewhere in the Mod Manager first`
        : 'This package does not ask for the "stream" permission in its rednode-app.json',
    );
  }
  if (streamHolder && streamHolder !== id) throw new Error(`${apps.get(streamHolder)?.manifest.name ?? streamHolder} has the world's streaming now`);
  if (streamHolder !== id) streamFrom = await playerPlace().catch(() => null);
  const r = await bridgeCall('stream.set', { at: params?.at });
  streamMode = r?.mode === 'only' ? 'only' : 'both';
  if (streamHolder !== id) {
    streamHolder = id;
    log(`World streaming: around another point than V, for ${id}`);
    notifyLauncher();
  }
  return { ...r, holder: id };
}

async function streamGone(id, why, { putBack = true } = {}) {
  const was = streamHolder;
  const from = streamFrom;
  streamHolder = null;
  streamFrom = null;
  const r = connected ? await bridgeCall('stream.clear', {}).catch(() => null) : null;
  if (was) {
    log(`World streaming: around V again (${was}: ${why})`);
    notifyLauncher();
  }
  // V back where V stood, once V's ground is loaded again: the teleport itself makes the area load.
  if (was && from && putBack && streamMode === 'only' && connected && uiState.world) {
    withGameRefs(async (call) => {
      const v = await call({ fn: 'GetPlayer', args: [{}] });
      const facility = await call({ class: 'GameInstance', fn: 'GetTeleportationFacility', args: [{}] });
      if (!v?.$ref || !facility?.$ref) return;
      await call({ self: { $ref: facility.$ref }, fn: 'Teleport', args: [{ $ref: v.$ref }, { X: from.x, Y: from.y, Z: from.z + 0.3, W: 1 }, { Roll: 0, Pitch: 0, Yaw: from.yaw ?? 0 }] });
      log(`World streaming: V put back where V stood (${from.x.toFixed(1)}, ${from.y.toFixed(1)}, ${from.z.toFixed(1)})`);
    }).catch((err) => log(`World streaming: V could not be put back: ${err.message}`));
  }
  return { ...(r ?? {}), holder: null };
}

// A package stopped: the nodes it hid show again, its outlines go.
function worldNodesGone(id, why) {
  const u = nodeUsers.get(id);
  nodeUsers.delete(id);
  if (!u || !connected || (!u.hidden.size && !u.outlined.size)) return;
  for (const node of u.hidden) bridgeCall('nodes.visible', { id: node, visible: true }).catch(() => {});
  for (const node of u.outlined) bridgeCall('nodes.highlight', { id: node, on: false }).catch(() => {});
  log(`World nodes of ${id}: ${u.hidden.size} shown again, ${u.outlined.size} outline(s) cleared (${why})`);
}

// #46: the package holding the weather through REDnode (the plugin sets it with the source
// "REDnode"), or null. Given back to the game's cycle when it stops; a save load brings its own
// weather, so the hold ends there too.
// Giving it back (resetWeather, the package stopping) blends back to the weather from before
// REDnode's first hold (read with weather.state just before it), so the sky a mod set does not
// stay until the cycle next moves on (0.67.2, from the #46 test; restore: false skips it). The
// game's cycle had it: REDnode holds it through the blend, then releases it. A quest held it: the
// blend back sets it in the quest's name, so the quest's hold is as it was.
let weatherHolder = null;
let weatherSetAt = 0; // when a set last held the weather (Date.now())
let weatherBefore = null; // { state, held, source, priority } before REDnode's hold began, or null
let weatherBackTo = null; // the same, while a blend back is under way
let weatherRelease = null; // the timer that releases the hold after a blend back
const WEATHER_BACK_BLEND = 10; // seconds

// Blends back to the weather from before the hold, then releases it. Answers what it did.
async function weatherBack(restore) {
  clearTimeout(weatherRelease);
  weatherRelease = null;
  const to = restore === false ? null : weatherBefore ?? weatherBackTo;
  weatherBefore = null;
  weatherBackTo = null;
  if (!to?.state) return { ...(await bridgeCall('weather.reset', {})), restored: null };
  const quest = to.held && to.source && to.source !== 'REDnode';
  const set = await bridgeCall('weather.set', {
    state: to.state,
    blend: WEATHER_BACK_BLEND,
    source: quest ? to.source : 'REDnode',
    ...(quest && Number.isFinite(to.priority) ? { priority: to.priority } : {}),
  }).catch(() => null);
  if (!set?.applied) return { ...(await bridgeCall('weather.reset', {})), restored: null };
  if (quest) return { held: false, was: 'held', restored: to.state, to: to.source };
  weatherBackTo = to;
  weatherRelease = setTimeout(() => {
    weatherRelease = null;
    weatherBackTo = null;
    if (weatherHolder || !connected) return; // held again meanwhile, or the game is gone
    bridgeCall('weather.reset', {}).then(() => log(`Weather: back at ${to.state}, given to the game's cycle`)).catch(() => {});
  }, (WEATHER_BACK_BLEND + 1) * 1000);
  return { held: false, was: 'held', restored: to.state, to: 'cycle' };
}

async function weatherCall(id, method, params) {
  if (method === 'weather.set') {
    const p = params ?? {};
    // The weather before REDnode's first hold, to come back to; a blend back under way keeps its own.
    if (!weatherHolder && !weatherBefore && !weatherRelease) {
      // A REDnode hold with no holder here came with a save: the game's cycle owned that weather.
      const s = await bridgeCall('weather.state', {}).catch(() => null);
      const held = !!s?.held && s.source !== 'REDnode';
      if (s?.state) weatherBefore = { state: s.state, held, source: held ? s.source ?? null : null, priority: s.priority };
    }
    let result;
    try {
      result = await bridgeCall('weather.set', { state: p.state, blend: p.blend, priority: p.priority, source: 'REDnode' });
    } finally {
      if (!result?.applied && !weatherHolder && !weatherRelease) weatherBefore = null; // no hold began
    }
    if (result?.applied) {
      if (weatherRelease) {
        // A blend back was under way: this set holds again, and the weather to come back to stays.
        clearTimeout(weatherRelease);
        weatherRelease = null;
        weatherBefore = weatherBackTo;
        weatherBackTo = null;
      }
      if (weatherHolder !== (id ?? null)) log(`Weather: ${result.state} held by ${id ?? 'an assistant'}${weatherBefore ? `, back to ${weatherBefore.state} when given back` : ''}`);
      weatherHolder = id ?? null;
      weatherSetAt = Date.now();
    }
    return result;
  }
  if (method === 'weather.reset') {
    weatherHolder = null;
    const result = await weatherBack(params?.restore);
    if (result.restored) log(`Weather: blending back to ${result.restored} for ${id ?? 'an assistant'}, then ${result.to === 'cycle' ? "the game's cycle" : `${result.to}'s hold`}`);
    return result;
  }
  if (method !== 'weather.state') throw new Error(`Unknown weather call ${method}`);
  const state = await bridgeCall('weather.state', {});
  return { ...state, by: state?.held && state.source === 'REDnode' ? weatherHolder : null };
}

// #47: V in a workspot a package started (world.useWorkspot("player")). The package gives V
// back itself at the workspot's end and at stopWorkspot; when it stops first, the host does:
// V out of the workspot, the scene tier back to full gameplay (when the package raised it),
// then its spawns, the device among them, are removed as usual.
const actors = new Map(); // package id -> { tier, device, since, restrictions, aimBlocked }
const actorsLeaving = new Set(); // packages whose V is being given back: their spawns wait

async function noteActor(id, params) {
  if (!id) throw new Error('actor.note is for packages');
  if (params?.playing) {
    const was = actors.get(id);
    if (!was) log(`V acting for ${id}${params.tier ? ` at scene tier ${params.tier}` : ''}`);
    const a = { tier: params.tier ?? null, device: params.device ?? null, since: Date.now(), restrictions: was?.restrictions ?? [], aimBlocked: was?.aimBlocked ?? false };
    actors.set(id, a);
    const wanted = Array.isArray(params.restrictions) ? params.restrictions.map(String) : [];
    if (wanted.length || params.blockAim) {
      try {
        await holdActor(a, wanted, params.blockAim === true);
      } catch (err) {
        await liftActor(a).catch(() => {});
        actors.delete(id);
        throw err;
      }
      log(`V held for ${id}:${a.restrictions.length ? ` ${a.restrictions.join(', ')}` : ''}${a.aimBlocked ? ' (no aiming)' : ''}`);
    }
    return { ok: true, restrictions: [...a.restrictions], blockAim: a.aimBlocked };
  }
  const a = actors.get(id);
  if (a) {
    actors.delete(id);
    await liftActor(a).catch((err) => log(`V's restrictions for ${id}: lift failed: ${err.message}`));
    log(`V given back by ${id} (${params?.why ?? 'stopped'})`);
  }
  return { ok: true };
}

// ---- #70: restrictions and the aim block on V while V acts --------------------------------
// A restriction is one of the game's status effects (GameplayRestriction.NoCombat and the like),
// applied on V as not saved (ApplyStatusEffect's isSavable false), so a save made during the
// hold never keeps it, and removed one stack at a time, so a quest's own stays. No status effect
// blocks aiming: the player state machine's aiming state checks the scene tier (which takes the
// camera from the clip) and the permanent parameter BlockAimingTillTimeStamp (the game's own
// short block while a weapon is equipped), so REDnode holds that one far ahead and sets it back
// to 0 (no block) at the end. Both go with the world: a load or the main menu (actorsLeftWorld).
const AIM_BLOCK_UNTIL = 1e9; // sim time in seconds: never reached

async function onV(fn) {
  const refs = [];
  const call = async (method, params) => {
    const r = await bridgeCall(method, params);
    if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
    return r;
  };
  try {
    const v = await call('rtti.call', { fn: 'GetPlayer', args: [{}] });
    if (!v?.$ref) throw new Error('no player: load a save first');
    const me = { $ref: v.$ref };
    return await fn({ call, me });
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

async function aimBlock(call, me, until) {
  const event = await call('rtti.new', { class: 'gamestateMachineeventPostponedParameterFloat', props: { id: 'BlockAimingTillTimeStamp', aspect: 'Permanent', value: until } });
  await call('rtti.call', { self: me, fn: 'QueueEvent', args: [{ $ref: event.$ref }] });
}

async function holdActor(a, wanted, blockAim) {
  if (!connected || !uiState.world) throw new Error('V can be held only in a loaded game');
  await onV(async ({ call, me }) => {
    const vid = await call('rtti.call', { self: me, fn: 'GetEntityID', args: [] });
    const ses = await call('rtti.call', { class: 'GameInstance', fn: 'GetStatusEffectSystem', args: [{}] });
    for (const path of wanted) {
      if (a.restrictions.includes(path)) continue;
      const record = await call('tweakdb.record', { path }).catch(() => null);
      if (!record || !/StatusEffect_Record$/.test(String(record.$type ?? ''))) {
        throw new Error(`world.useWorkspot("player"): ${path} is not a status effect record, such as GameplayRestriction.NoCombat`);
      }
      // objID, statusEffectID, instigatorID, instigatorEntityID, applyCount, direction, isSavable
      const ok = await call('rtti.call', { self: { $ref: ses.$ref }, fn: 'ApplyStatusEffect', args: [vid, path, null, null, 1, null, false] });
      if (ok !== true) throw new Error(`world.useWorkspot("player"): the game did not apply ${path} to V`);
      a.restrictions.push(path);
    }
    if (blockAim && !a.aimBlocked) {
      await aimBlock(call, me, AIM_BLOCK_UNTIL);
      a.aimBlocked = true;
    }
  });
}

async function liftActor(a) {
  if (!a.restrictions.length && !a.aimBlocked) return;
  const restrictions = a.restrictions.splice(0);
  const aim = a.aimBlocked;
  a.aimBlocked = false;
  if (!connected || !uiState.world) return;
  await onV(async ({ call, me }) => {
    const vid = await call('rtti.call', { self: me, fn: 'GetEntityID', args: [] });
    const ses = await call('rtti.call', { class: 'GameInstance', fn: 'GetStatusEffectSystem', args: [{}] });
    for (const path of restrictions) {
      await call('rtti.call', { self: { $ref: ses.$ref }, fn: 'RemoveStatusEffect', args: [vid, path, 1] }).catch((err) => log(`V's restriction ${path}: remove failed: ${err.message}`));
    }
    if (aim) await aimBlock(call, me, 0);
  });
}

// A load or the main menu: the hold went with the old world (not saved), so nothing to lift on
// the V of the next one, whose own restrictions (a quest's) must stay.
function actorsLeftWorld() {
  for (const [id, a] of actors) {
    if (!a.restrictions.length && !a.aimBlocked) continue;
    log(`V's restrictions for ${id} went with the world (a load or the main menu)`);
    a.restrictions = [];
    a.aimBlocked = false;
  }
}

// While V is being given back the package's spawns wait (checkSpawns skips it), whichever
// path started it: 0.78.0 marked only checkSolo's, so a mod's stop removed the device first.
async function actorGone(id, why) {
  if (!actors.has(id)) return;
  actorsLeaving.add(id);
  try {
    await giveActorBack(id, why);
  } finally {
    actorsLeaving.delete(id);
  }
}

async function giveActorBack(id, why) {
  const a = actors.get(id);
  actors.delete(id);
  if (!connected || !uiState.world) return;
  const refs = [];
  const call = async (method, params) => {
    const r = await bridgeCall(method, params);
    if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
    return r;
  };
  try {
    const v = await call('rtti.call', { fn: 'GetPlayer', args: [{}] });
    if (!v?.$ref) return;
    const me = { $ref: v.$ref };
    const ws = await call('rtti.call', { class: 'GameInstance', fn: 'GetWorkspotSystem', args: [{}] });
    const on = (fn, args) => call('rtti.call', { self: { $ref: ws.$ref }, fn, args });
    if ((await on('IsActorInWorkspot', [me]).catch(() => false)) === true) {
      // #68: held with world.pauseWorkspot, V would not leave; nothing when V is not held.
      const vid = await call('rtti.call', { self: me, fn: 'GetEntityID', args: [] }).catch(() => null);
      if (vid?.hash) {
        await bridgeCall('workspot.signal', { id: String(vid.hash), pause: false }).catch(() => {});
        await new Promise((r) => setTimeout(r, 100));
      }
      // #84: the fast exit does not end a written workspot's looping clip: tried for 300 ms (it was 2 s),
      // then the game's own stop, as world.stopWorkspot does.
      await on('SendFastExitSignal', [me, { X: 0, Y: 0, Z: 0 }, false, true, false, false]).catch(() => {});
      for (const until = Date.now() + 300; Date.now() < until; ) {
        await new Promise((r) => setTimeout(r, 50));
        if ((await on('IsActorInWorkspot', [me]).catch(() => false)) !== true) break;
      }
      if ((await on('IsActorInWorkspot', [me]).catch(() => false)) === true) await on('StopInDevice', [me]).catch(() => {});
    }
    await liftActor(a).catch((err) => log(`V's restrictions for ${id}: lift failed: ${err.message}`));
    if (a.tier) {
      const data = await call('rtti.new', { class: 'gameSceneTier1Data', props: { tier: 'Tier1_FullGameplay', emptyHands: false } });
      const holder = await call('rtti.new', { class: 'gameSceneTier', props: {} });
      await call('rtti.call', { self: { $ref: holder.$ref }, fn: 'SetTierData', args: [{ $ref: data.$ref }] });
      const event = await call('rtti.new', { class: 'gamestateMachineeventPostponedParameterScriptable', props: { id: 'SceneTier', aspect: 'Permanent' } });
      await call('rtti.set', { self: { $ref: event.$ref }, prop: 'value', value: { $ref: holder.$ref } });
      await call('rtti.call', { self: me, fn: 'QueueEvent', args: [{ $ref: event.$ref }] });
    }
    log(`V given back from ${id}'s workspot${a.tier ? ', scene tier back to 1' : ''} (${why})`);
  } catch (err) {
    log(`V given back from ${id}'s workspot: failed: ${err.message}`);
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

function weatherGone(id, why) {
  if (!id || weatherHolder !== id) return;
  weatherHolder = null;
  if (!connected || !uiState.world) return;
  weatherBack(true)
    .then((r) => log(r.restored ? `Weather of ${id}: blending back to ${r.restored}, then ${r.to === 'cycle' ? "the game's cycle" : `${r.to}'s hold`} (${why})` : `Weather of ${id} given back to the game's cycle (${why})`))
    .catch((err) => log(`Weather of ${id}: the reset failed: ${err.message}`));
}

// V is in the world again (a load): the save brought its own weather. One that REDnode held
// when the save was made would stay held for good, so it goes back to the game's cycle.
// A set just before the host hears of the world (the plugin knew first) is current, not the
// save's: a package's call can reach the plugin before its ui-state event reaches the host.
// The save's weather can come after V does (RN45, 2026-12-15: read once at V's arrival, the hold
// was not there yet, and stayed), so it is looked at again for half a minute (0.99.0), until a
// package sets the weather or V leaves the world.
const WEATHER_LOOKS = [0, 1000, 2000, 4000, 8000, 15000, 30000]; // ms after V arrived
let weatherLooks = 0; // the load whose looks are under way
function weatherAfterLoad() {
  const at = Date.now();
  const current = () => weatherSetAt >= at - 2000;
  if (!current()) {
    weatherHolder = null;
    weatherBefore = null; // the save brought its own weather
    weatherBackTo = null;
    clearTimeout(weatherRelease);
    weatherRelease = null;
  }
  const load = ++weatherLooks;
  let failed = null;
  const over = () => load !== weatherLooks || current() || weatherRelease;
  const look = async (ms) => {
    if (over() || !connected || (ms && !uiState.world)) return;
    try {
      const s = await bridgeCall('weather.state', {});
      failed = null;
      if (!s?.held || s.source !== 'REDnode' || over()) return;
      await bridgeCall('weather.reset', {});
      log(`Weather: ${s.state} from a save held by REDnode, given back to the game's cycle (${ms / 1000} s after V arrived)`);
    } catch (err) {
      failed = err.message;
    }
    if (failed && ms === WEATHER_LOOKS.at(-1)) log(`Weather: could not be read after the load: ${failed}`);
  };
  for (const ms of WEATHER_LOOKS) {
    if (ms) setTimeout(look, ms, ms);
    else look(0);
  }
}

// Packages that defined quickhack functions (#42), so the host can release them when they stop.
const quickhackOwners = new Set();

// #61: V's combat state as last passed on to packages; V starts out of combat, so a first
// "left combat" from a new player puppet is not sent.
let lastInCombat = false;

function releaseQuickhacks(id, why) {
  if (!quickhackOwners.delete(id) || !connected) return;
  bridgeCall('rtti.call', { class: 'REDnodeQuickhacks', fn: 'Release', args: [id] })
    .then((n) => { if (Number(n) > 0) log(`Released ${n} quickhack function${Number(n) === 1 ? '' : 's'} of ${id} (${why})`); })
    .catch(() => {});
}

function undoTweaks(id, why) {
  const journal = tweakJournal.get(id);
  tweakJournal.delete(id);
  if (!journal?.size || !connected) return;
  const done = restoreTweaks(id, journal, why).finally(() => {
    if (undoing.get(id) === done) undoing.delete(id);
  });
  undoing.set(id, done);
}

async function restoreTweaks(id, journal, why) {
  let restored = 0;
  let kept = 0;
  for (const [path, before] of [...journal].reverse()) {
    if (!before) {
      kept += 1; // a flat the package added
      continue;
    }
    try {
      if ((await bridgeCall('tweakdb.set', { path, value: before.value, type: before.type })) === true) restored += 1;
    } catch (err) {
      log(`Could not restore TweakDB flat ${path} of ${id}: ${err.message}`);
    }
  }
  log(`Undid ${restored} TweakDB change(s) of ${id} (${why})${kept ? `; ${kept} flat(s) it added stay until the game closes` : ''}`);
  return { restored, kept };
}

// A package's changes are undone once it no longer runs: no window and no mod.
function packageRunning(id) {
  const status = mods?.has(id) ? mods.info(id, []).status : null;
  const running = status === 'running' || status === 'starting' || status === 'not-responding';
  return running || windowsOfPackage(id).length > 0;
}

function checkTweaks() {
  // An editor's changes (#44, "editor:<name>") are undone when it asks, or when the host stops.
  for (const id of [...tweakJournal.keys()]) if (!id.startsWith('editor:') && !packageRunning(id)) undoTweaks(id, 'the package stopped');
}

// ---------- world objects per package (H2c-b) ----------
//
// The host notes what each package spawns through world.spawn (REDnodeWorld.Spawn, which it
// routes anyway) and removes it when the package stops, as it undoes TweakDB changes. After
// an archive swap it refreshes what uses a swapped file: a package's own spawns are spawned
// again by their package (the "world-refresh" message: the package holds what they were
// spawned with), and the game's entities near V switch to a missing appearance and back,
// which loads their files again (docs/world.md, "H2c-a: a game entity").

const worldSpawns = new Map(); // package id -> Set of entity id hashes
const WORLD_REFRESH_RADIUS = 30;
const WORLD_REFRESH_WAIT = 500; // ms between the missing appearance and the real one (H2c-a)

function noteWorldCall(id, params, result) {
  if (!id) return;
  if (params.fn === 'Spawn' && result?.hash && result.hash !== '0') {
    if (!worldSpawns.has(id)) worldSpawns.set(id, new Set());
    worldSpawns.get(id).add(String(result.hash));
  } else if (params.fn === 'Delete' && params.args?.[0]?.hash) {
    worldSpawns.get(id)?.delete(String(params.args[0].hash));
  }
}

function removeSpawns(id, why) {
  const ids = worldSpawns.get(id);
  worldSpawns.delete(id);
  if (!ids?.size || !connected) return;
  // #79: a person speaking in a running scenes.play scene is kept until the scene ends.
  const held = scenePeopleOf(id, ids);
  const now = [...ids].filter((hash) => !held.has(String(hash)));
  for (const hash of now) bridgeCall('rtti.call', { class: 'REDnodeWorld', fn: 'Delete', args: [{ hash }] }).catch(() => {});
  if (now.length) log(`Removed ${now.length} entit${now.length === 1 ? 'y' : 'ies'} ${id} spawned (${why})`);
  if (held.size) removeAfterScenes(id, held, why);
}

// ---------- people in a package's scenes (#79) ----------
//
// scenes.play tells the host the people in a scene it started (scene.track, with the scene's done
// fact) and when it ends (scene.untrack). A line whose speaker is removed mid-line crashed the game
// (#79: EDGEdirector's app closed 2.5 s into a line), so when the package stops, those people stay
// until each running scene's done fact is set, or SCENE_HOLD_MS has passed, then go. A save load
// ends the scenes and the people with them.
const sceneHolds = new Map(); // package id -> Map(fact -> { done, people: Set(hash text) })
const SCENE_HOLD_MS = 30000;
function trackScene(id, params) {
  const fact = String(params?.fact ?? '');
  if (!id || !fact) return false;
  if (!sceneHolds.has(id)) sceneHolds.set(id, new Map());
  sceneHolds.get(id).set(fact, { done: String(params?.done ?? `${fact}_done`), people: new Set((Array.isArray(params?.people) ? params.people : []).map(String)) });
  return true;
}
function untrackScene(id, fact) {
  const mine = sceneHolds.get(id);
  if (!mine?.delete(String(fact ?? ''))) return false;
  if (!mine.size) sceneHolds.delete(id);
  return true;
}
function scenePeopleOf(id, ids) {
  const held = new Set();
  const want = new Set([...ids].map(String));
  for (const scene of sceneHolds.get(id)?.values() ?? []) for (const hash of scene.people) if (want.has(hash)) held.add(hash);
  return held;
}
async function removeAfterScenes(id, held, why) {
  const scenes = [...(sceneHolds.get(id)?.values() ?? [])];
  sceneHolds.delete(id);
  log(`Keeping ${held.size} of ${id}'s people until their scene ends (${why}): removing them mid-line crashes the game`);
  const t0 = Date.now();
  let left = scenes.map((s) => s.done);
  while (left.length && Date.now() - t0 < SCENE_HOLD_MS && connected && uiState.world) {
    await new Promise((r) => setTimeout(r, 250));
    let qs = null;
    try {
      qs = await bridgeCall('rtti.call', { class: 'GameInstance', fn: 'GetQuestsSystem', args: [{}] });
      if (!qs?.$ref) break;
      const values = await Promise.all(left.map((f) => bridgeCall('rtti.call', { self: { $ref: qs.$ref }, fn: 'GetFact', args: [f] }).catch(() => 0)));
      left = left.filter((f, i) => !(Number(values[i]) >= 1));
    } catch {
      break;
    } finally {
      if (qs?.$ref) bridgeCall('rtti.release', { refs: [qs.$ref] }).catch(() => {});
    }
  }
  if (!connected) return;
  for (const hash of held) bridgeCall('rtti.call', { class: 'REDnodeWorld', fn: 'Delete', args: [{ hash }] }).catch(() => {});
  const how = !uiState.world ? 'the game left the world' : left.length ? `${Math.round(SCENE_HOLD_MS / 1000)} s passed` : 'their scene ended';
  log(`Removed ${held.size} of ${id}'s people after ${Math.round((Date.now() - t0) / 100) / 10} s (${how})`);
}

function checkSpawns() {
  for (const id of [...worldSpawns.keys()]) if (id !== AGENT && !packageRunning(id) && !actorsLeaving.has(id)) removeSpawns(id, 'the package stopped');
}

// Spawns made through the MCP server (world_spawn, world_load) belong to no package: they
// stay until removed, and the host spawns them again itself after a swap.
const AGENT = 'mcp';
const agentSpawns = new Map(); // id hash -> { options, scene }
const agentScenes = new Map(); // scene name -> id hashes
const BARE_TEMPLATE = 'base\\gameplay\\loot\\containers\\common_suitcases\\appearances\\suitcase_small_placeholder.ent';

// The rednode package's scene reader (scene.js, an ES module), shared with world.load.
const sceneReader = import(require('node:url').pathToFileURL(path.join(SDK_DIR, 'scene.js')).href);
sceneReader.catch((err) => log(`The rednode package's scene reader did not load: ${err.message}`));

async function spawnForAgent(o) {
  const refs = [];
  const call = async (method, params) => {
    const r = await bridgeCall(method, params);
    if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
    return r;
  };
  try {
    if ([o.template, o.record, o.mesh].filter(Boolean).length !== 1) throw new Error('Give one of template, record and mesh');
    // #72: a car spawned from its .ent alone crashed the game (likely its vehicle code wants its TweakDB record).
    // The game's vehicles live under a "vehicles" folder; a mod's elsewhere is not caught.
    if (o.template && /(^|[\\/])vehicles[\\/]/i.test(o.template)) {
      throw new Error(`${o.template} is a vehicle's template, which crashed the game when spawned on its own (#72): spawn the vehicle by its record instead, such as Vehicle.v_sport1_quadra_turbo_r_player`);
    }
    let position = o.position;
    let orientation = o.orientation;
    const v = await call('rtti.call', { fn: 'GetPlayer', args: [{}] });
    if (!v?.$ref) throw new Error('No player: load a save first');
    if (!position) {
      // 3 m in front of V, facing V.
      const p = await call('rtti.call', { self: { $ref: v.$ref }, fn: 'GetWorldPosition', args: [] });
      const f = await call('rtti.call', { self: { $ref: v.$ref }, fn: 'GetWorldForward', args: [] });
      position = { x: p.X + f.X * 3, y: p.Y + f.Y * 3, z: p.Z };
      const half = (((Math.atan2(f.Y, f.X) * 180) / Math.PI + 90) * Math.PI) / 360;
      orientation = { i: 0, j: 0, k: Math.sin(half), r: Math.cos(half) };
    }
    const person = o.npc !== false && (o.npc || String(o.record ?? '').startsWith('Character.'));
    // #59: a person (or anything asked to) on the ground under the place, as world.spawn does:
    // a person plays a workspot from where they were spawned.
    if (o.ground ?? person) {
      const hit = await bridgeCall('world.ray', {
        from: [position.x, position.y, position.z + 0.6],
        to: [position.x, position.y, position.z - 3],
        groups: ['Static', 'Terrain', 'PlayerBlocker', 'Dynamic'],
      }).catch(() => null);
      if (hit?.hit && Array.isArray(hit.point)) position = { ...position, z: hit.point[2] };
    }
    const components = [];
    // #39: a workspot the person carries, played with world_animate.
    if (o.workspot) components.push(await call('rtti.new', { class: 'workWorkspotResourceComponent', props: { name: 'rednode_workspot', workspotResource: o.workspot } }));
    if (o.mesh) {
      const s = o.scale ?? { x: 1, y: 1, z: 1 };
      const props = { name: 'rednode_mesh', mesh: o.mesh, meshAppearance: o.meshAppearance ?? 'default', visualScale: { X: s.x, Y: s.y, Z: s.z } };
      components.push(await call('rtti.new', { class: 'entMeshComponent', props }));
    }
    const spec = await call('rtti.new', {
      class: 'DynamicEntitySpec',
      props: {
        ...(o.record ? { recordID: o.record } : { templatePath: o.template ?? BARE_TEMPLATE }),
        ...(o.appearance ? { appearanceName: o.appearance } : {}),
        position: { X: position.x, Y: position.y, Z: position.z, W: 1 },
        orientation: orientation ?? { i: 0, j: 0, k: 0, r: 1 },
        spawnInView: true,
        active: true,
        tags: [],
        ...(o.alwaysSpawned ? { alwaysSpawned: true } : {}),
      },
    });
    const id = await bridgeCall('rtti.call', { class: 'REDnodeWorld', fn: 'Spawn', args: [{ $ref: spec.$ref }, components.map((c) => ({ $ref: c.$ref }))] });
    if (!id?.hash || id.hash === '0') throw new Error('No entity was created: REDnode\'s world support needs Codeware and a loaded save');
    noteWorldCall(AGENT, { fn: 'Spawn' }, id);
    agentSpawns.set(String(id.hash), { options: { ...o, position, orientation } });
    let entity = null;
    for (const until = Date.now() + 10000; !entity && Date.now() < until; ) {
      entity = await call('rtti.call', { class: 'GameInstance', fn: 'FindEntityByID', args: [{}, id] }).catch(() => null);
      if (!entity) await new Promise((r) => setTimeout(r, 100));
    }
    if (entity && person) {
      // Stand still, friendly to V (as world.spawn does).
      const quiet = (p) => p.catch(() => null);
      // No hold command for a person carrying a workspot: the workspot places them.
      const ai = o.workspot ? null : await quiet(call('rtti.call', { self: { $ref: entity.$ref }, fn: 'GetAIControllerComponent', args: [] }));
      const hold = ai ? await quiet(call('rtti.new', { class: 'AIHoldPositionCommand', props: { duration: 86400 } })) : null;
      if (ai && hold) await quiet(call('rtti.call', { self: { $ref: ai.$ref }, fn: 'SendCommand', args: [{ $ref: hold.$ref }] }));
      const agent = await quiet(call('rtti.call', { self: { $ref: entity.$ref }, fn: 'GetAttitudeAgent', args: [] }));
      const mine = await quiet(call('rtti.call', { self: { $ref: v.$ref }, fn: 'GetAttitudeAgent', args: [] }));
      if (agent && mine) await quiet(call('rtti.call', { self: { $ref: agent.$ref }, fn: 'SetAttitudeTowards', args: [{ $ref: mine.$ref }, 'AIA_Friendly'] }));
    }
    return { id: String(id.hash), inWorld: !!entity, position };
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

// #39: world_animate. A person an assistant spawned plays the workspot they carry (play), stops
// it (stop) or says its state (state). Another workspot spawns them again in the same place
// carrying it, as world.useWorkspot does.
async function animateForAgent({ id, action = 'play', workspot, at, entry }) {
  let hash = String(id ?? '');
  const spawn = agentSpawns.get(hash);
  if (!spawn) throw new Error('world_animate plays on a person an assistant spawned with world_spawn');
  const refs = [];
  const call = async (method, params) => {
    const r = await bridgeCall(method, params);
    if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
    return r;
  };
  try {
    if (action === 'play' && workspot && workspot !== spawn.options.workspot) {
      const self = await call('rtti.call', { class: 'GameInstance', fn: 'FindEntityByID', args: [{}, { hash }] }).catch(() => null);
      const p = self ? await call('rtti.call', { self: { $ref: self.$ref }, fn: 'GetWorldPosition', args: [] }).catch(() => null) : null;
      const q = self ? await call('rtti.call', { self: { $ref: self.$ref }, fn: 'GetWorldOrientation', args: [] }).catch(() => null) : null;
      await removeForAgent(hash);
      const again = await spawnForAgent({
        ...spawn.options,
        workspot,
        ...(p ? { position: { x: p.X, y: p.Y, z: p.Z } } : {}),
        ...(q ? { orientation: { i: q.i, j: q.j, k: q.k, r: q.r } } : {}),
      });
      hash = again.id;
    }
    const options = agentSpawns.get(hash)?.options ?? {};
    const person = await call('rtti.call', { class: 'GameInstance', fn: 'FindEntityByID', args: [{}, { hash }] }).catch(() => null);
    if (!person?.$ref) return { id: hash, started: false, why: 'the person is not in the world' };
    const ws = await call('rtti.call', { class: 'GameInstance', fn: 'GetWorkspotSystem', args: [{}] });
    const on = (fn, args) => call('rtti.call', { self: { $ref: ws.$ref }, fn, args });
    const me = { $ref: person.$ref };
    if (action === 'state') {
      const info = await on('GetExtendedInfo', [me]).catch(() => null);
      const flag = async (k) => (info?.$ref ? (await call('rtti.get', { self: { $ref: info.$ref }, prop: k }).catch(() => false)) === true : false);
      return {
        id: hash,
        inWorkspot: (await on('IsActorInWorkspot', [me])) === true,
        workspot: options.workspot ?? null,
        isActive: await flag('isActive'),
        entering: await flag('entering'),
        exiting: await flag('exiting'),
      };
    }
    if (action === 'stop') {
      await on('SendFastExitSignal', [me, { X: 0, Y: 0, Z: 0 }, false, true, false, false]);
      return { id: hash, stopped: true };
    }
    if (!options.workspot) throw new Error('world_animate needs a workspot: pass one, or spawn the person with workspot');
    await on('PlayInDeviceSimple', [me, me, false, 'rednode_workspot', '', '', 0.3, at === 'workspot' ? 'PlayAtResourcePosition' : 'DontPlayAtResourcePosition', { $null: true }]);
    let started = false;
    for (const until = Date.now() + 2000; !started && Date.now() < until; ) {
      await new Promise((r) => setTimeout(r, 100));
      started = (await on('IsActorInWorkspot', [me])) === true;
    }
    if (started && entry) await on('SendJumpToAnimEnt', [me, entry, false]);
    return started
      ? { id: hash, started }
      : { id: hash, started, why: "the person did not enter the workspot: check its path, and that it fits the person's body" };
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

async function removeForAgent(hash) {
  const id = String(hash);
  agentSpawns.delete(id);
  worldSpawns.get(AGENT)?.delete(id);
  return (await bridgeCall('rtti.call', { class: 'REDnodeWorld', fn: 'Delete', args: [{ hash: id }] })) === true;
}

async function loadSceneForAgent(file, name, filter = {}) {
  const { readScene } = await sceneReader;
  const read = readScene(readSceneFile(null, file), { kinds: filter.kinds, skip: filter.skip });
  const scene = name || read.name;
  if (agentScenes.has(scene)) await unloadSceneForAgent(scene);
  const ids = [];
  agentScenes.set(scene, ids);
  const spawned = [];
  const skipped = [...read.skipped];
  for (const plan of read.plans) {
    try {
      const { object, kind, ...o } = plan;
      const r = await spawnForAgent({ ...o, ...(o.mesh && o.appearance ? { meshAppearance: o.appearance, appearance: undefined } : {}) });
      ids.push(r.id);
      agentSpawns.get(r.id).scene = scene;
      spawned.push({ object, kind, id: r.id });
    } catch (err) {
      skipped.push({ object: plan.object, why: err.message });
    }
  }
  // N2b (#51 step 2): the scene's removals hidden through the world node registry, shown again
  // at world_unload (an assistant's scenes belong to no package, so they stay until then).
  const notes = [...read.notes];
  let removed = 0;
  let pending = 0;
  const hidden = [];
  agentSceneHidden.set(scene, hidden);
  if (read.removals?.length) {
    try {
      await nodesCall(null, 'nodes.start', {});
      for (const r of read.removals) {
        for (const node of [r.node, ...r.proxies]) {
          const res = await nodesCall(null, 'nodes.visible', { id: node, visible: false });
          hidden.push(node);
          if (node === r.node) res?.done ? removed++ : pending++;
        }
      }
    } catch (err) {
      notes.push(`removals not applied: ${err.message}`);
    }
  }
  return { name: scene, spawned, skipped, notes, removed, pending };
}

async function unloadSceneForAgent(name) {
  const ids = agentScenes.get(name);
  if (!ids) throw new Error(`No scene "${name}" was loaded through MCP`);
  agentScenes.delete(name);
  let removed = 0;
  for (const id of ids) if (await removeForAgent(id).catch(() => false)) removed += 1;
  const hidden = agentSceneHidden.get(name) ?? [];
  agentSceneHidden.delete(name);
  for (const node of hidden) await nodesCall(null, 'nodes.visible', { id: node, visible: true }).catch(() => null);
  return { name, removed, shown: hidden.length };
}
const agentSceneHidden = new Map(); // MCP scene name -> the registry's node ids its removals hid

// Where an entity is now, read in the game (#27): it may have been moved since its spawn.
async function placeForAgent(hash) {
  const refs = [];
  try {
    const entity = await bridgeCall('rtti.call', { class: 'GameInstance', fn: 'FindEntityByID', args: [{}, { hash: String(hash) }] }).catch(() => null);
    if (!entity?.$ref) return null;
    refs.push(entity.$ref);
    const p = await bridgeCall('rtti.call', { self: { $ref: entity.$ref }, fn: 'GetWorldPosition', args: [] }).catch(() => null);
    const o = await bridgeCall('rtti.call', { self: { $ref: entity.$ref }, fn: 'GetWorldOrientation', args: [] }).catch(() => null);
    const ok = (v) => typeof v === 'number' && Number.isFinite(v);
    if (!p || !o || ![p.X, p.Y, p.Z, o.i, o.j, o.k, o.r].every(ok)) return null;
    return { position: { x: p.X, y: p.Y, z: p.Z }, orientation: { i: o.i, j: o.j, k: o.k, r: o.r } };
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

// The MCP spawns that use a swapped file: spawned again by the host where they are now, keeping their scene.
async function respawnForAgent(hashes) {
  for (const old of hashes) {
    const entry = agentSpawns.get(old);
    if (!entry) continue;
    const place = await placeForAgent(old);
    await removeForAgent(old).catch(() => false);
    const r = await spawnForAgent(place ? { ...entry.options, ...place } : entry.options).catch(() => null);
    if (!r) continue;
    if (entry.scene) {
      agentSpawns.get(r.id).scene = entry.scene;
      const list = agentScenes.get(entry.scene);
      if (list) list.splice(list.indexOf(old), 1, r.id);
    }
  }
}

function spawnedList() {
  const out = [];
  for (const [pkg, ids] of worldSpawns) for (const id of ids) out.push({ package: pkg, id, ...(pkg === AGENT ? { scene: agentSpawns.get(id)?.scene } : {}) });
  return out;
}

// A scene file for world.load: a .scene.json path, absolute or in the package's folder.
function readSceneFile(entry, file) {
  const name = String(file ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!name.toLowerCase().endsWith('.json')) throw new Error(`${name || 'world.load'}: give a scene file (.scene.json)`);
  const full = path.isAbsolute(name) ? name : entry ? path.resolve(entry.dir, name) : null;
  if (!full) throw new Error(`${name}: give a full path`);
  if (!fs.existsSync(full)) throw new Error(`${name} was not found`);
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (err) {
    throw new Error(`${name} is not valid JSON: ${err.message}`);
  }
}

const hex = (h) => `0x${h.toString(16).toUpperCase().padStart(16, '0')}`;

// After a swap: everything that uses one of the swapped files shows the new version.
async function refreshWorld(hashes) {
  const started = Date.now();
  const wanted = [...hashes].map(hex);
  const want = new Set(wanted);
  const entities = [];
  // REDnode's spawns, by their packages: spawned again with the same options.
  const own = new Set();
  for (const [pkg, ids] of worldSpawns) {
    const users = [];
    for (const hash of ids) {
      own.add(hash);
      const f = await bridgeCall('world.files', { id: hash }).catch(() => null);
      if (f?.files?.some((x) => want.has(x))) users.push(hash);
    }
    if (!users.length) continue;
    if (pkg === AGENT) {
      respawnForAgent(users).catch(() => {});
    } else {
      const m = { event: 'world-refresh', entities: users };
      mods?.toMod(pkg, m);
      for (const w of windowsOfPackage(pkg)) toPage(w, m);
    }
    entities.push(...users.map((e) => ({ entity: e, package: pkg, how: 'respawn' })));
  }
  // The game's entities near V: another appearance and back.
  const near = await bridgeCall('world.near', { radius: WORLD_REFRESH_RADIUS, hashes: wanted });
  const refs = near.entities.map((e) => e.entity?.$ref).filter((r) => typeof r === 'number');
  try {
    const game = near.entities.filter((e) => e.entity && !own.has(String(e.id)) && e.appearance && e.appearance !== 'None');
    const set = (e, look) => bridgeCall('rtti.call', { self: { $ref: e.entity.$ref }, fn: 'ScheduleAppearanceChange', args: [look] }).catch(() => {});
    await Promise.all(game.map((e) => set(e, 'rednode_refresh')));
    if (game.length) await new Promise((r) => setTimeout(r, WORLD_REFRESH_WAIT));
    await Promise.all(game.map((e) => set(e, e.appearance)));
    entities.push(...game.map((e) => ({ entity: String(e.id), type: e.type, appearance: e.appearance, distance: e.distance, how: 'appearance' })));
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
  return { entities, looked: near.looked, ms: Date.now() - started };
}

// ---------- hot-loading archives (#12, H1) ----------
//
// A package with the "archives" permission, or an agent through the MCP server, swaps
// archives in the running game. REDswap does the swap (H3; native/redswap, a plugin
// installed with REDnode): the host calls REDswap_Swap with the files' paths on the game
// thread. It closes the archives of the same name, copies the new files over them, loads
// them with the game's loader, drops their cached resources and reloads ArchiveXL's
// extensions, then answers what it did. Without REDswap, RED Hot Tools does it as before
// 0.41.0: the host copies the files into archive/pc/hot and calls
// RedHotTools.ReloadArchives(); its folder watcher may start the same swap first (the two
// share a lock). One swap at a time.

// Archives with the game's sound paks (.opuspak, .opusinfo) crashed the game when swapped in
// plainly, and the game kept playing its old sound index (docs/world.md, H1b to H1c-3). So a
// sound swap runs with the game paused and its audio thread held at the end of a frame, and
// the plugin then loads the game's sound index again on that thread and frees the old one
// (opus.cpp, H1d). A game version whose sound tables REDnode does not know refuses them.
// settings.json can change it, for research:
//   "soundPakSwap": "refuse" refuse sound archives, as before 0.26.8
//   "soundPakSwap": "try"    swap them plainly, without the hold or the reload (it has crashed the game)
//   "soundIndexFree": "keep" keep the old index in memory after a reload (about 2.5 MB each)
//   "swapPause": "pause"     pause the game (TimeSystem.SetPausedState) around every swap
// Each swap also asks the plugin to watch for faults (red4ext/logs/rednode-faults.log).
// A sound swap let through logs the game's sound pak index and open paks (opus.state, H1c)
// before the swap, after it, after the reload and after the unpause, to see what changed.
const HOT_TYPES = new Set(['.archive', '.xl', '.yaml', '.yml']);
const PAUSE_SETTLE_MS = 500;
const SOUND_RELOAD_TIMEOUT = 3000;
// What a sound swap's answer says about sounds that played just before it (H1c-3).
const SOUND_SWAP_NOTE =
  'A sound that played just before the swap may keep its old version until the game loads it again (for a weapon, equip it again).';
const HOT_TIMEOUT = 60000;
const HOT_LOG = 'its log in red4ext/plugins/RedHotTools';
const SWAP_LOG = 'red4ext/logs/redswap-*.log';
let hotQueue = Promise.resolve();

// H2b: what V wears shows a swapped archive's version once its appearance is applied again
// (TransactionSystem.ResetItemAppearance, which keeps the item worn; docs/world.md, "H2
// resumed"). The clothing slots: the base game's, and Equipment-EX's extra slots (its
// OutfitConfig, MIT, by psiberx). A slot the game does not have holds nothing, so the list
// costs nothing without Equipment-EX. Items Equipment-EX hides are left alone, so the refresh
// never shows them: with its slots in use the base slots are skipped, and any item wearing an
// empty_appearance_* is skipped.
const BASE_CLOTHING_SLOTS = ['Head', 'Eyes', 'Chest', 'Torso', 'Legs', 'Feet', 'Outfit', 'UnderwearTop', 'UnderwearBottom'];
const EQUIPMENT_EX_SLOTS = [
  'Head', 'Balaclava', 'Mask', 'Glasses', 'Eyes', 'EyeLeft', 'EyeRight', 'Wreath', 'EarLeft', 'EarRight',
  'Neckwear', 'NecklaceTight', 'NecklaceShort', 'NecklaceLong', 'TorsoUnder', 'TorsoInner', 'TorsoMiddle',
  'TorsoOuter', 'TorsoAux', 'Back', 'Waist', 'ShoulderLeft', 'ShoulderRight', 'ElbowLeft', 'ElbowRight',
  'WristLeft', 'WristRight', 'Hands', 'HandLeft', 'HandRight', 'HandPropLeft', 'HandPropRight', 'FingersLeft',
  'FingersRight', 'FingernailsLeft', 'FingernailsRight', 'LegsInner', 'LegsMiddle', 'LegsOuter', 'ThighLeft',
  'ThighRight', 'KneeLeft', 'KneeRight', 'AnkleLeft', 'AnkleRight', 'Feet', 'ToesLeft', 'ToesRight',
  'ToenailsLeft', 'ToenailsRight', 'BodyUnder', 'BodyInner', 'BodyMiddle', 'BodyOuter',
];
const CLOTHING_SLOTS = [
  ...BASE_CLOTHING_SLOTS.map((n) => `AttachmentSlots.${n}`),
  ...EQUIPMENT_EX_SLOTS.map((n) => `OutfitSlots.${n}`),
];

// The items a character shows, of those held in CLOTHING_SLOTS. With Equipment-EX in use, its
// slots carry what is shown and the base slots hold items it hides: those are left out, since
// applying their appearance again could show them (H2b). So is an empty_appearance_* item.
function shownItems(held, ids, looks) {
  const outfit = held.some((w) => w.slot.startsWith('OutfitSlots.'));
  return held
    .map((w, i) => ({ slot: w.slot, itemID: ids[i], appearance: String(looks[i] ?? '') }))
    .filter((w) => !(outfit && w.slot.startsWith('AttachmentSlots.')))
    .filter((w) => w.itemID && w.appearance && w.appearance !== 'None' && !w.appearance.startsWith('empty_appearance'));
}

// Applies the appearance of every piece of clothing V wears again. Every game call of a
// step goes out at once, so the plugin runs them in the same frame: four steps, a few frames.
// swapped: the swapped archives' path hashes (numbers), or null when not known (RED Hot Tools):
// only the worn items whose entity uses one of those files are reset, since a reset after an
// unrelated swap made items a mod adds (EDGEfab's watch, ring and pouch through Equipment-EX)
// vanish from V's body until a load (EDGEweb, 2027-01-01). Unknown: every item, as before.
async function refreshWorn(swapped = null, { preview: withPreview = true } = {}) {
  const started = Date.now();
  const refs = [];
  const call = async (params) => {
    const r = await bridgeCall('rtti.call', params);
    if (r && typeof r.$ref === 'number') refs.push(r.$ref);
    return r;
  };
  const quiet = (p) => p.catch(() => null);
  try {
    const v = await call({ fn: 'GetPlayer', args: [{}] });
    if (!v?.$ref) return { items: [], ms: Date.now() - started };
    const ts = await call({ class: 'GameInstance', fn: 'GetTransactionSystem', args: [{}] });
    const self = { $ref: ts.$ref };
    const held = (await Promise.all(
      CLOTHING_SLOTS.map((slot) => quiet(call({ self, fn: 'GetItemInSlot', args: [v, slot] })).then((item) => (item?.$ref ? { slot, item } : null))),
    )).filter(Boolean);
    const ids = await Promise.all(held.map((w) => quiet(call({ self: { $ref: w.item.$ref }, fn: 'GetItemID', args: [] }))));
    const looks = await Promise.all(held.map((w, i) => (ids[i] ? quiet(call({ self, fn: 'GetItemAppearance', args: [v, ids[i]] })) : null)));
    let shown = shownItems(held, ids, looks);
    let skipped = 0;
    // Decided per item, by the item's own entity's files. V's own entity lists the garments' meshes
    // too, so it matched any worn item's swap and refreshed every item (EDGEweb, 2027-01-01, 0.107.5):
    // it counts only for an item whose own files cannot be read.
    const want = swapped && swapped.size ? new Set([...swapped].map(hex)) : null;
    const vId = want ? await quiet(call({ self: { $ref: v.$ref }, fn: 'GetEntityID', args: [] })) : null;
    const vFiles = vId?.hash ? await bridgeCall('world.files', { id: String(vId.hash) }).catch(() => null) : null;
    const vUses = (vFiles?.files ?? []).some((x) => want?.has(x));
    if (want) {
      const uses = await Promise.all(
        shown.map(async (w) => {
          const item = held.find((h) => h.slot === w.slot)?.item;
          const eid = item?.$ref ? await quiet(call({ self: { $ref: item.$ref }, fn: 'GetEntityID', args: [] })) : null;
          const hash = eid?.hash ?? null;
          if (!hash) return vUses; // its entity not known: as V's files say
          const f = await bridgeCall('world.files', { id: String(hash) }).catch(() => null);
          // No files read for it: as V's files say.
          if (!f?.files?.length) return vUses;
          return f.files.some((x) => want.has(x));
        }),
      );
      skipped = shown.filter((_, i) => !uses[i]).length;
      shown = shown.filter((_, i) => uses[i]);
    }
    // One after another, a few frames apart: every reset in one frame made items a mod adds vanish
    // from V's body, where one reset alone never did (EDGEweb, 2027-01-01; which part does it, the
    // frame or the preview's resets, is unverified: archives.reload's preview: false tells).
    for (const w of shown) {
      await quiet(call({ self, fn: 'ResetItemAppearance', args: [v, w.itemID] }));
      await new Promise((r) => setTimeout(r, 50));
    }
    const items = shown.map((w) => ({ slot: w.slot, appearance: w.appearance }));
    // The preview on its own (#28): with the inventory open, V's base-slot items read
    // empty_appearance_default and are left out above, while the preview shows them. Only when
    // something V wears used a swapped file (or the files are not known).
    const preview = !withPreview
      ? { items: [], note: 'left alone (preview: false)' }
      : !swapped || !swapped.size || items.length
        ? await refreshPreview(call, self)
        : null;
    return { items, preview, skipped, ms: Date.now() - started };
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

// The inventory's preview of V is a second character that wears preview copies of V's
// items, so it keeps the old look when only V's are reset (docs/world.md, "H2b preview").
// It belongs to the in-game menu controller, found on Codeware's menu layer, and outlives
// the closed menu. Its own clothing is read and reset as V's is, whatever V's showed (#28).
// Without Codeware, or before the inventory has made a preview, there is nothing to do.
async function refreshPreview(call, self) {
  const quiet = (p) => p.catch(() => null);
  const ink = await quiet(call({ class: 'GameInstance', fn: 'GetInkSystem', args: [] }));
  if (!ink?.$ref) return { items: [], note: 'no ink system (Codeware is not installed)' };
  const layer = await quiet(call({ self: { $ref: ink.$ref }, fn: 'GetLayer', args: ['inkMenuLayer'] }));
  const menu = layer?.$ref ? await quiet(call({ self: { $ref: layer.$ref }, fn: 'GetGameController', args: [] })) : null;
  const puppet = menu?.$ref ? await quiet(call({ self: { $ref: menu.$ref }, fn: 'GetPuppet', args: ['inventory'] })) : null;
  if (!puppet?.$ref) return { items: [], note: 'no preview yet (the inventory makes one when it opens)' };
  const p = { $ref: puppet.$ref };
  const held = (await Promise.all(
    CLOTHING_SLOTS.map((slot) => quiet(call({ self, fn: 'GetItemInSlot', args: [p, slot] })).then((item) => (item?.$ref ? { slot, item } : null))),
  )).filter(Boolean);
  const ids = await Promise.all(held.map((w) => quiet(call({ self: { $ref: w.item.$ref }, fn: 'GetItemID', args: [] }))));
  const looks = await Promise.all(held.map((w, i) => (ids[i] ? quiet(call({ self, fn: 'GetItemAppearance', args: [p, ids[i]] })) : null)));
  const shown = shownItems(held, ids, looks);
  for (const w of shown) {
    await quiet(call({ self, fn: 'ResetItemAppearance', args: [p, w.itemID] }));
    await new Promise((r) => setTimeout(r, 50));
  }
  return { items: shown.map((w) => ({ slot: w.slot, appearance: w.appearance })) };
}

function reloadArchives(caller, params) {
  const run = hotQueue.then(() => swapArchives(caller, params));
  hotQueue = run.catch(() => {});
  return run;
}

// A name alone is an archive already in archive/pc/mod, reloaded as it is; a path is
// absolute, or in the package's folder.
function hotFiles(entry, files) {
  const list = typeof files === 'string' ? [files] : files;
  if (!Array.isArray(list) || !list.length) throw new Error('archives.reload needs a file, or a list of files');
  if (!GAME_DIR) throw new Error('REDnode does not know the game folder');
  const modDir = path.join(GAME_DIR, 'archive', 'pc', 'mod');
  const seen = new Set();
  return list.map((given) => {
    // Windows' "Copy as path" puts the path in double quotes.
    const name = String(given).trim().replace(/^"(.*)"$/, '$1').trim();
    const bare = !/[\\/]/.test(name);
    let file;
    if (bare) file = path.join(modDir, name);
    else if (path.isAbsolute(name)) file = name;
    else if (entry) file = path.resolve(entry.dir, name);
    else throw new Error(`${name}: give a full path, or the name of an archive in archive/pc/mod`);
    if (!HOT_TYPES.has(path.extname(file).toLowerCase())) throw new Error(`${name}: REDnode swaps .archive, .xl and .yaml files, not "${path.extname(file) || 'no extension'}"`);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`${name} was not found${bare ? ' in archive/pc/mod' : ''}`);
    const base = path.basename(file).toLowerCase();
    if (seen.has(base)) throw new Error(`Two files are named ${path.basename(file)}: the game knows an archive by its name`);
    seen.add(base);
    return { given: name, file, name: path.basename(file) };
  });
}

async function swapArchives(caller, params) {
  const entry = caller.id ? apps.get(caller.id) : null;
  if (!caller.mcp && !caller.editor) {
    if (!entry) throw new Error('Only a package can swap archives');
    if (!isGranted(caller.id, 'archives')) {
      throw new Error(
        entry.manifest.permissions.includes('archives')
          ? `Allow "${entry.manifest.name}" to swap archives in the REDnode launcher first`
          : 'This package does not ask for the "archives" permission in its rednode-app.json',
      );
    }
  }
  const who = caller.mcp ? 'an agent (MCP)' : caller.editor ? `${caller.editor} (the editor channel)` : caller.id;
  const files = hotFiles(entry, params?.files);
  // The files the swap changes, read before the swap: what uses one is refreshed.
  const swapped = new Set();
  for (const f of files) {
    if (path.extname(f.file).toLowerCase() !== '.archive') continue;
    try {
      for (const h of archiveHashes(f.file)) swapped.add(h);
    } catch {
      // not readable: the swap reports it
    }
  }
  if (!connected) throw new Error('Not connected to the game');
  if (uiState.mainMenu) throw new Error('Load a save first: REDnode swaps archives only in a loaded game');
  // REDswap (installed with REDnode, H3) does the swap; RED Hot Tools only when REDswap is
  // not loaded, or when settings.json says "swapWith": "redhottools".
  let redswap = null;
  if (settings.swapWith !== 'redhottools') {
    try {
      redswap = String(await bridgeCall('rtti.call', { fn: 'REDswap_Version', args: [] }));
    } catch {
      // not loaded: RED Hot Tools, if it is there
    }
  }
  if (redswap) {
    const why = String(await bridgeCall('rtti.call', { fn: 'REDswap_Check', args: [] }));
    if (why) throw new Error(`REDswap ${redswap} cannot swap archives in this game: ${why}`);
  }
  let version = redswap;
  if (!redswap) {
    try {
      version = await bridgeCall('rtti.call', { class: 'RedHotTools', fn: 'Version', args: [] });
    } catch (err) {
      throw new Error(
        'REDswap, which REDnode installs in red4ext/plugins/REDswap to do the swap, is not loaded in the game: ' +
          `install REDnode again and restart the game (${err.message})`,
      );
    }
  }

  // RED Hot Tools before the Edgemodders build can miss a replaced archive and end the game.
  if (!redswap && !String(version).includes('+edgemodders') && settings.hotToolsLookupCheck !== 'off') {
    const modDir = path.join(GAME_DIR, 'archive', 'pc', 'mod');
    let names = [];
    try {
      names = fs.readdirSync(modDir);
    } catch {
      // no mod folder: every archive is new
    }
    for (const f of files) {
      if (path.extname(f.name).toLowerCase() !== '.archive' || !hotToolsLookupMisses(names, f.name)) continue;
      log(`Archives: refused ${f.name}: RED Hot Tools ${version} would miss it among the mod archives`);
      throw new Error(
        `${f.name} was not swapped: RED Hot Tools ${version} cannot find it among the other archives in archive/pc/mod ` +
          '(a known bug: it searches names case-sensitively, the game sorts them case-insensitively), and the swap would end the game. ' +
          'Install the Edgemodders build of RED Hot Tools, which fixes it: ' +
          'https://github.com/CyberbuildsAI/cp2077-red-hot-tools/releases',
      );
    }
  }

  const soundMode = ['refuse', 'try', 'reload'].includes(settings.soundPakSwap) ? settings.soundPakSwap : 'reload';
  const soundReload = soundMode === 'reload';
  let soundSupport = null; // why REDnode cannot reload this game's sound index, once asked
  let sound = false;
  for (const f of files) {
    if (path.extname(f.file).toLowerCase() !== '.archive') continue;
    let paks;
    try {
      paks = soundPaksIn(f.file);
    } catch (err) {
      throw new Error(`${f.given}: ${err.message}`);
    }
    if (!paks.length) continue;
    const which = `${paks.length} sound pak${paks.length === 1 ? '' : 's'}, such as ${path.win32.basename(paks[0])}`;
    if (soundMode === 'refuse') {
      throw new Error(
        `${f.name} changes the game's sound (${which}), and "soundPakSwap": "refuse" is set. ` +
          'Install it and restart the game instead.',
      );
    }
    if (soundReload && soundSupport === null) {
      try {
        const state = await bridgeCall('opus.state', {});
        // Game 2.51's sound tables are found read only: the plugin cannot reload them yet.
        soundSupport =
          state?.canReload === false
            ? 'this game version opens every sound pak as it loads its sound index, and REDnode cannot reload that yet'
            : '';
      } catch (err) {
        soundSupport = err.message;
      }
    }
    if (soundReload && soundSupport) {
      throw new Error(
        `${f.name} changes the game's sound (${which}), and REDnode cannot swap sound into this game version ` +
          `(${soundSupport}). Install it and restart the game instead.`,
      );
    }
    log(
      soundReload
        ? `Archives: ${f.name} changes ${which}; swapping it with the game paused, then reloading the game's sound index`
        : `Archives: ${f.name} changes ${which}; swapping it plainly, since "soundPakSwap": "try" is set (it has crashed the game)`,
    );
    sound = true;
  }

  const hotDir = path.join(GAME_DIR, 'archive', 'pc', 'hot');
  if (!redswap) fs.mkdirSync(hotDir, { recursive: true });
  const names = files.map((f) => f.name).join(', ');
  log(`Archives: ${who} swaps ${names} (${redswap ? `REDswap ${redswap}` : `RED Hot Tools ${version}`})`);
  try {
    await bridgeCall('faults.watch', { seconds: 15, label: `swap of ${names}` });
  } catch (err) {
    log(`Archives: no fault watch (${err.message})`);
  }
  // A sound index reload always runs with the game paused.
  const pause = settings.swapPause === 'pause' || (sound && soundReload);
  if (sound) await logSoundState('before the swap', caller);
  if (pause) await pauseGame(true);
  // "reload": the audio thread waits at the end of a frame for the whole swap (H1c-2b), so
  // it reads no pak while RED Hot Tools changes the archives. No wait, no swap.
  const reloadSound = sound && soundReload;
  if (reloadSound && !(await parkAudio(caller))) {
    if (pause) await pauseGame(false);
    throw new Error(`${names} was not swapped: the game's audio thread did not wait for the swap (see the host log)`);
  }
  const started = Date.now();
  let error = null;
  // What REDswap answered for each file, by its path.
  const swapDone = new Map();
  const swapFailed = new Map();
  if (redswap) {
    // REDswap copies each file into the game folder itself and answers what it did.
    let answer = null;
    // Research switches for REDswap 1.0.3 and later (#29): "swapLeftPaths": "keep",
    // "swapWatch": "on", "swapArchiveXL": "off" in the settings.
    const switches = [
      settings.swapLeftPaths === 'keep' && 'left=keep',
      settings.swapWatch === 'on' && 'watch=on',
      settings.swapArchiveXL === 'off' && 'axl=off',
    ].filter(Boolean);
    const list = [...(switches.length ? [`?${switches.join('&')}`] : []), ...files.map((f) => f.file)];
    if (switches.length) log(`Archives: REDswap research switches: ${switches.join(', ')}`);
    try {
      answer = JSON.parse(String(await bridgeCall('rtti.call', { fn: 'REDswap_Swap', args: [list.join('|')] }, HOT_TIMEOUT)));
    } catch (err) {
      error = err.message;
    }
    if (answer?.error) error = answer.error;
    for (const d of answer?.done ?? []) swapDone.set(path.resolve(d.file).toLowerCase(), d);
    for (const d of answer?.failed ?? []) swapFailed.set(path.resolve(d.file).toLowerCase(), d.why);
    if (answer) log(`Archives: REDswap swapped ${answer.done.length}, failed ${answer.failed.length}; ${answer.resources} resources, ${answer.invalidated} dropped from the loader${answer.left !== undefined ? `; ${answer.left} left by the old archive, ${answer.leftInvalidated} dropped${answer.leftReloaded !== undefined ? `, ${answer.leftReloaded} loaded again` : ''}` : ''}; ArchiveXL reload ${answer.extensions ? 'ran' : 'not run'}`);
  } else {
    // Copied only now, so RED Hot Tools' folder watcher cannot start the swap before the pause
    // and the wait; and under another name first, so it never sees half a file.
    for (const f of files) {
      const into = path.join(hotDir, f.name);
      const part = `${into}.rednode-part`;
      fs.copyFileSync(f.file, part);
      fs.renameSync(part, into);
    }
    try {
      await bridgeCall('rtti.call', { class: 'RedHotTools', fn: 'ReloadArchives', args: [] }, HOT_TIMEOUT);
    } catch (err) {
      // RED Hot Tools' folder watcher swaps the files on its own within a second: wait for it.
      error = err.message;
      log(`Archives: RedHotTools.ReloadArchives failed (${error}); waiting for its folder watcher`);
      const waitUntil = Date.now() + 10000;
      while (Date.now() < waitUntil && files.some((f) => fs.existsSync(path.join(hotDir, f.name)))) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  }
  const wasSwapped = (f) => (redswap ? swapDone.has(path.resolve(f.file).toLowerCase()) : !fs.existsSync(path.join(hotDir, f.name)));
  const ms = Date.now() - started;
  if (sound) await logSoundState('after the swap', caller);
  let soundIndex = null; // 'reloaded' or 'failed', for the answer
  if (reloadSound) {
    if (files.some(wasSwapped)) {
      soundIndex = await reloadSoundIndex(caller);
      await logSoundState('after the reload', caller);
    } else {
      await releaseAudio('nothing was swapped');
    }
  }
  if (pause) await pauseGame(false);
  if (sound && pause) await logSoundState('after the unpause', caller);
  const reloaded = [];
  const failed = [];
  for (const f of files) {
    if (wasSwapped(f)) {
      reloaded.push(f.given);
      continue;
    }
    if (redswap) {
      failed.push({ file: f.given, why: swapFailed.get(path.resolve(f.file).toLowerCase()) ?? error ?? `REDswap did not take it; see ${SWAP_LOG}` });
      continue;
    }
    // Left behind: removed, so RED Hot Tools does not swap it later on its own.
    const left = path.join(hotDir, f.name);
    try {
      fs.rmSync(left);
    } catch {
      // best effort
    }
    failed.push({ file: f.given, why: error ?? `RED Hot Tools did not take it; see ${HOT_LOG}` });
  }
  const summary = `${reloaded.length} reloaded${failed.length ? `, ${failed.length} failed` : ''} in ${ms} ms`;
  log(`Archives: ${summary}${error ? ` (${error})` : ''}`);
  if (caller.id) {
    const why = failed.length ? `: ${failed[0].why}` : '';
    mods?.log(caller.id, failed.length ? 'error' : 'info', `Archives: ${names}: ${summary}${why}`);
    if (soundIndex === 'reloaded') mods?.log(caller.id, 'info', `Archives: ${SOUND_SWAP_NOTE}`);
  }
  const answer = { reloaded, failed, via: redswap ? 'redswap' : 'red-hot-tools', ms };
  if (reloaded.length && params?.refresh !== false) {
    try {
      const r = await refreshWorn(swapped, { preview: params?.preview !== false });
      answer.refreshed = r.items;
      log(`Archives: refreshed ${r.items.length} worn item${r.items.length === 1 ? '' : 's'} in ${r.ms} ms${r.items.length ? `: ${r.items.map((w) => w.slot).join(', ')}` : ''}${r.skipped ? ` (${r.skipped} left alone: they use none of the swapped files)` : ''}`);
      if (caller.id && r.items.length) mods?.log(caller.id, 'info', `Archives: refreshed what V wears (${r.items.map((w) => w.slot).join(', ')})`);
      if (r.preview) {
        answer.preview = r.preview;
        const n = r.preview.items.length;
        log(`Archives: the inventory's preview of V: ${r.preview.note ?? `refreshed ${n} item${n === 1 ? '' : 's'}`}`);
        if (caller.id && n) mods?.log(caller.id, 'info', `Archives: refreshed the inventory's preview of V (${r.preview.items.map((w) => w.slot).join(', ')})`);
      }
    } catch (err) {
      answer.refreshed = [];
      log(`Archives: no refresh of what V wears (${err.message})`);
    }
    if (swapped.size) {
      try {
        const w = await refreshWorld(swapped);
        answer.world = w.entities;
        const counts = `${w.entities.filter((e) => e.how === 'respawn').length} spawned again, ${w.entities.filter((e) => e.how === 'appearance').length} by appearance`;
        log(`Archives: refreshed ${w.entities.length} world entit${w.entities.length === 1 ? 'y' : 'ies'} (${counts}; ${w.looked} looked at) in ${w.ms} ms`);
        if (caller.id && w.entities.length) mods?.log(caller.id, 'info', `Archives: refreshed ${w.entities.length} entit${w.entities.length === 1 ? 'y' : 'ies'} in the world that use the swapped files (${counts})`);
      } catch (err) {
        answer.world = [];
        log(`Archives: no refresh of the world (${err.message})`);
      }
    }
  }
  if (sound && reloaded.length) {
    answer.sound = soundIndex === 'reloaded'
      ? { index: 'reloaded', note: SOUND_SWAP_NOTE }
      : { index: soundIndex === 'failed' ? 'failed' : 'not reloaded', note: 'The game still plays its old sound index: install the archive and restart the game to hear it.' };
  }
  return answer;
}

async function logSoundState(when, caller) {
  try {
    const state = await bridgeCall('opus.state', {});
    log(`Archives: sound ${when}: ${state.summary}`);
    if (caller.id) mods?.log(caller.id, 'info', `Sound ${when}: ${state.summary}`);
  } catch (err) {
    log(`Archives: no sound state ${when} (${err.message})`);
  }
}

// "soundPakSwap": "reload": before the swap the plugin holds the game's audio thread at the
// end of a frame (opus.park, at most AUDIO_PARK_CAP ms); after it, the audio thread loads
// the game's sound index again and goes on (opus.reload). The host polls each step.
const AUDIO_PARK_CAP = 3000;
const AUDIO_PARK_WAIT = 1000;

function swapReport(caller) {
  return (level, text) => {
    log(`Archives: ${text}`);
    if (caller.id) mods?.log(caller.id, level, `Archives: ${text}`);
  };
}

async function parkAudio(caller) {
  const report = swapReport(caller);
  try {
    await bridgeCall('opus.park', { capMs: AUDIO_PARK_CAP });
  } catch (err) {
    report('error', `the audio thread was not asked to wait (${err.message})`);
    return false;
  }
  const until = Date.now() + AUDIO_PARK_WAIT;
  for (;;) {
    let status;
    try {
      status = await bridgeCall('opus.reloadStatus', {});
    } catch (err) {
      report('error', `no audio thread status (${err.message})`);
      return false;
    }
    if (status.state === 'parked') {
      log(`Archives: the audio thread waits for the swap (asked ${status.ms} ms ago)`);
      return true;
    }
    if (Date.now() > until) {
      await releaseAudio('it did not stop in time');
      report('error', `the audio thread did not stop for the swap within ${AUDIO_PARK_WAIT} ms`);
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function releaseAudio(why) {
  try {
    await bridgeCall('opus.reloadStatus', { cancel: true });
    log(`Archives: the audio thread goes on without a reload (${why})`);
  } catch (err) {
    log(`Archives: could not let the audio thread go (${err.message}); it goes on by itself within ${AUDIO_PARK_CAP} ms`);
  }
}

// 'reloaded' or 'failed'.
async function reloadSoundIndex(caller) {
  const report = swapReport(caller);
  try {
    const before = await bridgeCall('opus.reloadStatus', {});
    if (before.state === 'idle' && before.expired) {
      report('error', `the swap took longer than ${AUDIO_PARK_CAP} ms, so the audio thread went on before the reload`);
    }
    await bridgeCall('opus.reload', { free: settings.soundIndexFree !== 'keep' });
  } catch (err) {
    report('error', `no sound index reload (${err.message})`);
    return 'failed';
  }
  const until = Date.now() + SOUND_RELOAD_TIMEOUT;
  for (;;) {
    let status;
    try {
      status = await bridgeCall('opus.reloadStatus', Date.now() > until ? { cancel: true } : {});
    } catch (err) {
      report('error', `no sound index reload status (${err.message})`);
      return 'failed';
    }
    if (status.state === 'done') {
      if (status.loaded) {
        const freed = status.freed ? `the old index freed (${Math.round(status.freedBytes / 1024)} KB)` : status.why || 'the old index kept in memory';
        report('info', `sound index reloaded in ${status.ms} ms (the audio thread waited ${status.parkedMs} ms): ${status.soundsBefore} sounds before, ${status.soundsAfter} after; ${status.retired} pak entries retired; ${freed}`);
        return 'reloaded';
      }
      report('error', `sound index reload failed: ${status.why}; ${status.restored ? 'the old index is back' : 'the old index could NOT be put back'}`);
      return 'failed';
    }
    if (status.state === 'cancelled' || status.state === 'idle') {
      report('error', `the audio thread did not run the sound index reload in ${SOUND_RELOAD_TIMEOUT} ms; cancelled`);
      return 'failed';
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// The spike's "swapPause": "pause" setting: the game's own pause, then a moment for the
// audio engine to settle before the swap. Unverified whether it pauses the game's audio.
async function pauseGame(paused) {
  let time = null;
  try {
    time = await bridgeCall('rtti.call', { class: 'GameInstance', fn: 'GetTimeSystem', args: [{}] });
    await bridgeCall('rtti.call', { self: time, fn: 'SetPausedState', args: [paused, 'REDnode'] });
    const now = await bridgeCall('rtti.call', { self: time, fn: 'IsPausedState', args: [] });
    log(`Archives: game ${paused ? 'paused' : 'unpaused'} for the swap (IsPausedState ${now})`);
    if (paused) await new Promise((resolve) => setTimeout(resolve, PAUSE_SETTLE_MS));
  } catch (err) {
    log(`Archives: could not ${paused ? 'pause' : 'unpause'} the game (${err.message})`);
  } finally {
    if (time?.$ref) bridgeCall('rtti.release', { refs: [time.$ref] }).catch(() => {});
  }
}

// ---------- sound per package (Sound API, S1) ----------
//
// Packages play their own audio files through the plugin's engine (audio.cpp). The host
// finds the file (a name from the manifest's "sounds", or a path in the package's folder),
// remembers which package owns each sound, and stops a package's sounds when it stops.
// It also reads the game's volume sliders and sends them to the plugin (sound.mix).

const SOUND_CATEGORIES = ['sfx', 'dialogue', 'music'];
const PLAY_KEYS = ['category', 'volume', 'loop', 'delay', 'start', 'end', 'rate', 'semitones', 'pan', 'fadeIn', 'stream', 'pauseInMenu'];
const soundOwners = new Map(); // sound id -> package id, until the plugin says it ended

// A file in the package's folder, or (#20) a full path in its data folder (pkg.dataDir),
// for what a package makes while it runs: sounds, and pictures for ui.image (#37).
function packageFile(entry, name) {
  const inside = (dir, file) => {
    const rel = path.relative(dir, file);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  const file = path.resolve(entry.dir, name);
  const where = inside(entry.dir, file) ? "the package's folder" : path.isAbsolute(name) && inside(dataDirOf(entry.manifest.id), file) ? "the package's data folder" : null;
  if (!where) throw new Error(`${name} is outside the package's folder and its data folder (pkg.dataDir)`);
  return { file, where };
}

// The engine reads a sound's file at each play.
function soundFile(entry, name) {
  const { file, where } = packageFile(entry, name);
  if (!SOUND_TYPES.has(path.extname(file).toLowerCase())) throw new Error(`${name}: REDnode plays .wav, .ogg, .mp3 and .flac files`);
  if (!fs.existsSync(file)) throw new Error(`${name} was not found in ${where}`);
  return file;
}

async function soundCall(id, method, params) {
  const entry = id ? apps.get(id) : null;
  if (!entry) throw new Error('Only a package can play sounds');
  params = params ?? {};
  switch (method) {
    case 'sound.play': {
      const name = String(params.sound ?? '');
      if (!name) throw new Error('Name a sound: an id from the manifest\'s "sounds", or a file in the package');
      const declared = entry.manifest.sounds?.[name];
      const base = typeof declared === 'string' ? { file: declared } : (declared ?? { file: name });
      const opts = {};
      for (const k of PLAY_KEYS) {
        if (base[k] !== undefined) opts[k] = base[k];
        if (params[k] !== undefined) opts[k] = params[k];
      }
      if (opts.semitones !== undefined) {
        opts.rate = (Number(opts.rate) || 1) * 2 ** (Number(opts.semitones) / 12);
        delete opts.semitones;
      }
      if (opts.category !== undefined && !SOUND_CATEGORIES.includes(opts.category)) {
        throw new Error(`category must be ${SOUND_CATEGORIES.join(', ')}`);
      }
      const file = soundFile(entry, String(base.file ?? name));
      await ensureMix();
      const r = await bridgeCall('sound.play', { ...opts, file, owner: id });
      soundOwners.set(r.id, id);
      return r;
    }
    case 'sound.stop':
    case 'sound.set': {
      if (method === 'sound.stop' && params.id === undefined) return bridgeCall('sound.stop', { owner: id, fadeOut: params.fadeOut ?? 0 });
      const owner = soundOwners.get(params.id);
      if (owner === undefined) return method === 'sound.stop' ? { stopped: 0 } : false; // it has ended
      if (owner !== id) throw new Error('That sound belongs to another package');
      return bridgeCall(method, params);
    }
    case 'sound.list':
      return bridgeCall('sound.list', { owner: id });
    case 'sound.search':
      return searchSounds(params);
    case 'sound.eventSounds':
      // An event's recordings (its variations), from the game's sound index.
      return eventSounds(GAME_DIR, params.event);
    case 'sound.playGame': {
      // One of the game's own sounds by its id, decoded from its pak (game-sounds.js), played
      // by REDnode's engine like a package's file. With "event" instead of "sound", one of that
      // event's recordings: "variation" (from 0) picks one, else they come in turn per package.
      let sound = Number(params.sound);
      let picked = null;
      if (params.event !== undefined) {
        const { event, sounds } = eventSounds(GAME_DIR, params.event);
        if (!sounds.length) {
          throw new Error(`Event ${params.event} has no recordings in the game's sound index: a stop event, or one whose sound lives in a Wwise bank`);
        }
        const key = `${id}|${event}`;
        const at = Number.isInteger(params.variation) ? params.variation : variationTurn.get(key) ?? 0;
        if (at < 0 || at >= sounds.length) throw new Error(`Event ${params.event} has ${sounds.length} recordings: variation runs from 0 to ${sounds.length - 1}`);
        variationTurn.set(key, (at + 1) % sounds.length);
        sound = sounds[at];
        picked = { event, variation: at, variations: sounds.length };
      }
      const found = await gameSoundWav(GAME_DIR, sound);
      const opts = {};
      for (const k of PLAY_KEYS) if (params[k] !== undefined) opts[k] = params[k];
      if (opts.semitones !== undefined) {
        opts.rate = (Number(opts.rate) || 1) * 2 ** (Number(opts.semitones) / 12);
        delete opts.semitones;
      }
      await ensureMix();
      const r = await bridgeCall('sound.play', { ...opts, file: found.file, owner: id });
      soundOwners.set(r.id, id);
      return { id: r.id, sound, seconds: found.seconds, channels: found.channels, pak: found.pak, from: found.from, ...picked };
    }
    case 'sound.event':
    case 'sound.stopEvent': {
      // A game sound event by name, through the game's AudioSystem.Play or Stop: on V
      // ("on": "player") or with no entity ("none", as UI sounds play).
      const name = String(params.name ?? '').trim();
      if (!name) throw new Error('Name a sound event');
      const on = params.on === 'none' ? 'none' : 'player';
      const r = await bridgeCall(method === 'sound.event' ? 'audio.play' : 'audio.stopEvent', { name, on });
      const key = `${on}\n${name}`;
      if (method === 'sound.event') {
        if (!postedEvents.has(id)) postedEvents.set(id, new Set());
        postedEvents.get(id).add(key);
      } else postedEvents.get(id)?.delete(key);
      return r;
    }
    case 'sound.trace': {
      // The Sound Tracer's hooks (soundtrace.cpp): on while any package (or sound_trace) traces.
      if (params.on === false) {
        if (tracers.delete(id) && !tracers.size && !traceListeners.size) return stopTrace(`${id} stopped it`);
        return { tracing: tracers.size > 0 || traceListeners.size > 0 };
      }
      const r = await bridgeCall('trace.start', {});
      if (!tracers.size && !traceListeners.size) startTraceLog();
      tracers.add(id);
      loadEventNames();
      log(`Sound trace: ${id} traces (PostEvent ${r.postEvent}, lookup ${r.lookup}, hooks ${r.attached.join(', ')})`);
      return r;
    }
    default:
      throw new Error(`${method} is not available to packages`);
  }
}

// Packages tracing the game's sounds (sound.trace), and what the plugin sends them.
// Names for event ids come from REDbridge's list (WolvenKit's, game 1.6), loaded by the host
// when a trace starts, so a tracing package needs no bridge permission for them: each batch
// carries `names` for the events in it that have one. Every post and load also goes to
// rednode-sound-trace.log beside the mod log; the last session's file is kept as .prev.log.
const tracers = new Set();
// sound_trace (MCP, 0.106.1): an assistant's reading of the events the game posts, for a few
// seconds. Names and ids only: no sound is recorded. Each listener is a function given every batch.
const traceListeners = new Set();
const variationTurn = new Map(); // "package|event" -> the next variation sound.playGame plays
let eventNames = null; // Map(Wwise id -> event name), once loaded
let eventTags = new Map(); // Wwise id -> the list's tags for it (a category, a weapon...)
let eventNamesLoading = false;
let traceStarted = 0; // the clock time the plugin's trace started, for the log
let traceLogMoved = false;

function loadEventNames() {
  if (eventNames || eventNamesLoading) return;
  eventNamesLoading = true;
  redbridge
    .call('sound.events', {})
    .then((list) => {
      eventNames = new Map(list.events.map((e) => [e.hash >>> 0, e.name]));
      eventTags = new Map(list.events.map((e) => [e.hash >>> 0, e.tags ?? []]));
      log(`Sound trace: ${eventNames.size} event names from REDbridge (WolvenKit's list, game ${list.gameVersion ?? '?'})`);
    })
    .catch((err) => log(`Sound trace: no event names, only ids (${err.message})`))
    .finally(() => (eventNamesLoading = false));
}

// Sound Search (Sound Tools, SP3): every event the game's sound index has recordings for,
// and every event REDbridge's list names, searched by words of the name or its tags, by
// event id, or by sound id (the events that play that recording). Rebuilt when the index
// changes (a hot swap) or the names arrive.
let soundCatalog = null; // { index, named, events: [{ event, name, tags, sounds, text }], bySound }

function soundCatalogNow() {
  const index = gameSoundIndex(GAME_DIR);
  const named = eventNames?.size ?? 0;
  if (soundCatalog?.index === index && soundCatalog.named === named) return soundCatalog;
  const ids = new Set(index.events.keys());
  for (const id of eventNames?.keys() ?? []) ids.add(id);
  const events = [...ids].map((event) => {
    const name = eventNames?.get(event) ?? null;
    const tags = eventTags.get(event) ?? [];
    return { event, name, tags, sounds: index.events.get(event) ?? [], text: `${name ?? ''} ${tags.join(' ')}`.toLowerCase() };
  });
  const bySound = new Map();
  for (const e of events) {
    for (const s of e.sounds) {
      if (!bySound.has(s)) bySound.set(s, []);
      bySound.get(s).push(e);
    }
  }
  soundCatalog = { index, named, events, bySound };
  return soundCatalog;
}

function searchSounds(params) {
  loadEventNames();
  const query = String(params.query ?? '').trim().toLowerCase();
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(params.limit) || 200)));
  const c = soundCatalogNow();
  let hits = [];
  if (/^#?\d+$/.test(query)) {
    const id = Number(query.replace('#', '')) >>> 0;
    hits = [
      ...c.events.filter((e) => e.event === id).map((e) => ({ ...e, match: 'event' })),
      ...(c.bySound.get(id) ?? []).map((e) => ({ ...e, match: 'sound', sound: id })),
    ];
  } else if (query) {
    const words = query.split(/\s+/);
    const first = words[0];
    hits = c.events.filter((e) => e.name && words.every((w) => e.text.includes(w)));
    // Names that start with the first word come first, then the shorter, then by name.
    const rank = (e) => (e.name.toLowerCase().startsWith(first) ? 0 : e.name.toLowerCase().includes(first) ? 1 : 2);
    hits.sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length || a.name.localeCompare(b.name));
    hits = hits.map((e) => ({ ...e, match: 'name' }));
  }
  return {
    total: hits.length,
    results: hits.slice(0, limit).map(({ text: _text, ...e }) => e),
    names: eventNames ? 'ready' : eventNamesLoading ? 'loading' : 'none',
    events: c.events.length,
    recorded: c.index.events.size,
  };
}

function traceLogFile() {
  return path.join(path.dirname(modLogFile()), 'rednode-sound-trace.log');
}

function writeTraceLog(text) {
  try {
    fs.appendFileSync(traceLogFile(), text);
  } catch (err) {
    log(`Sound trace: could not write ${traceLogFile()}: ${err.message}`);
  }
}

function startTraceLog() {
  traceStarted = Date.now();
  if (!traceLogMoved) {
    traceLogMoved = true;
    const file = traceLogFile();
    try {
      if (fs.existsSync(file)) fs.renameSync(file, file.replace(/\.log$/, '.prev.log'));
    } catch (err) {
      log(`Sound trace: could not keep the last trace log: ${err.message}`);
    }
  }
  writeTraceLog(`\n---- Sound trace, ${new Date(traceStarted).toString()} ----\n`);
}

function stopTrace(why) {
  writeTraceLog(`---- stopped at ${clock(Date.now())}: ${why} ----\n`);
  return connected ? bridgeCall('trace.stop', {}) : { tracing: false };
}

function clock(t) {
  const d = new Date(t);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function logTraceBatch(m) {
  const rows = [];
  for (const [ms, event, object, playing] of m.posts ?? []) {
    const name = eventNames?.get(event >>> 0);
    rows.push([ms, `played ${name ?? `#${event}`}${name ? ` (${event})` : ''} on ${object}${playing ? '' : ', failed'}`]);
  }
  for (const [ms, sound, found] of m.loads ?? []) rows.push([ms, `loaded ${sound}${found ? '' : ' (not in the index)'}`]);
  rows.sort((a, b) => a[0] - b[0]);
  let text = rows.map(([ms, line]) => `${clock(traceStarted + ms)} ${line}\n`).join('');
  if (m.dropped) text += `${clock(Date.now())} ${m.dropped} dropped\n`;
  if (text) writeTraceLog(text);
}

function onSoundTrace(m) {
  if (m.posts?.length) {
    try {
      const events = gameSoundIndex(GAME_DIR).events;
      m.recordings = {};
      for (const [, event] of m.posts) m.recordings[event] = events.get(event >>> 0)?.length ?? 0;
    } catch {
      // no game folder or index: the batch goes without counts
    }
  }
  if (eventNames && m.posts?.length) {
    m.names = {};
    for (const [, event] of m.posts) {
      const name = eventNames.get(event >>> 0);
      if (name) m.names[event] = name;
    }
  }
  if (tracers.size || traceListeners.size) logTraceBatch(m);
  for (const fn of traceListeners) fn(m);
  for (const id of tracers) {
    if (!packageRunning(id)) continue;
    mods?.toMod(id, m);
    for (const w of windowsOfPackage(id)) toPage(w, m);
  }
}

function checkTracers() {
  const before = tracers.size;
  for (const id of [...tracers]) if (!packageRunning(id)) tracers.delete(id);
  if (before && !tracers.size && !traceListeners.size) Promise.resolve(stopTrace('its package stopped')).catch(() => {});
}

/**
 * sound_trace (MCP, read only): the sound events the game posts to Wwise for `seconds` (1 to 45; a
 * client gives up on a call near a minute, EDGEweb found 60 s timed out),
 * with their names where REDbridge's list has them. A post shows the game started a sound on a
 * game object; it does not show that it was heard (a lost audio device still posts).
 */
async function soundTraceForAgent(who, { seconds = 10, match } = {}) {
  if (!connected) throw new Error('Not connected to the game');
  const ms = Math.min(45, Math.max(1, Number(seconds) || 10)) * 1000;
  const want = typeof match === 'string' && match.trim() ? match.trim().toLowerCase() : null;
  const posts = [];
  let dropped = 0;
  const started = Date.now();
  const listener = (m) => {
    for (const [t, event, object, playing] of m.posts ?? []) posts.push({ ms: Math.max(0, Math.round(traceStarted + t - started)), event: event >>> 0, object: String(object), playing });
    dropped += m.dropped ?? 0;
  };
  loadEventNames();
  const first = !tracers.size && !traceListeners.size;
  const r = await bridgeCall('trace.start', {});
  if (first) startTraceLog();
  traceListeners.add(listener);
  log(`Sound trace: ${who?.name ?? 'an assistant'} reads the game's sound events for ${ms / 1000} s (sound_trace)`);
  try {
    await new Promise((res) => setTimeout(res, ms));
  } finally {
    traceListeners.delete(listener);
    if (!tracers.size && !traceListeners.size) Promise.resolve(stopTrace('sound_trace ended')).catch(() => {});
  }
  const named = posts.map((p) => ({ ...p, name: eventNames?.get(p.event) ?? null, played: p.playing !== 0 }));
  const kept = want ? named.filter((p) => (p.name ?? `#${p.event}`).toLowerCase().includes(want)) : named;
  const byName = new Map();
  for (const p of kept) {
    const k = p.name ?? `#${p.event}`;
    byName.set(k, (byName.get(k) ?? 0) + 1);
  }
  return {
    seconds: ms / 1000,
    posted: named.length,
    ...(want ? { matching: kept.length, match } : {}),
    names: eventNames ? 'ready' : eventNamesLoading ? 'loading (ids only this time)' : 'none (no REDbridge list: ids only)',
    ...(dropped ? { dropped } : {}),
    hooks: r?.attached ?? null,
    counts: [...byName].sort((a, b) => b[1] - a[1]).slice(0, 100).map(([name, n]) => ({ name, n })),
    events: kept.slice(0, 400).map(({ ms: t, event, name, object, played }) => ({ ms: t, event, name, object, played })),
    ...(kept.length > 400 ? { more: kept.length - 400 } : {}),
    note: 'Each event is one the game posted to its audio engine: proof that a sound or voice line was started on that game object, not that it was heard (a Wwise game object is not an entity id). No sound is recorded.',
  };
}

// Game sound events a package posted (sound.event), as "on\nname": the game plays them, so
// when the package stops the host stops them through AudioSystem.Stop, or a looping one
// (an ambience) would play on after the package is gone.
const postedEvents = new Map(); // package id -> Set

function stopSounds(id, fadeOut = 300) {
  const events = postedEvents.get(id);
  postedEvents.delete(id);
  if (!connected) return;
  for (const key of events ?? []) {
    const [on, name] = key.split('\n');
    bridgeCall('audio.stopEvent', { name, on }).catch(() => {});
  }
  if ([...soundOwners.values()].includes(id)) bridgeCall('sound.stop', { owner: id, fadeOut }).catch(() => {});
}

// ---------- ink (I2a) ----------
//
// The plugin keeps each package's ink trees and builds them again after a save load; the
// host removes them when the package stops (switched off, restarted, hot reloaded, crashed).

const inkUsers = new Set(); // package ids that mounted ink
const inkTriers = new Set(); // package ids that changed a game widget with ink.try (UT3b)

function clearInk(id) {
  if (inkTriers.delete(id) && connected) {
    bridgeCall('ink.reset', { package: id })
      .then((r) => r?.reset && log(`[${id}] Put back ${r.reset} change(s) it tried on the game's widgets`))
      .catch(() => {});
  }
  if (!inkUsers.delete(id) || !connected) return;
  bridgeCall('ink.clear', { package: id }).catch(() => {});
}

// #67 (R67-1, experimental): a package's windows drawn as pictures on a surface in the world, a
// rectangle held in an entity's frame (the phone in V's hand). Input stays with the window where it
// is, unless "input": true (#78): then the mouse on the drawn face reaches the window there, and its
// flat place takes none unless it is drawn flat too (the plugin maps the point, windows.cpp). Kept
// per package and window, cleared when the package stops; the plugin gets the whole list.
const surfaces = new Map(); // `${package}\n${window key}` -> { pkg, key, spec }
function surfaceCall(id, method, params) {
  if (!id) throw new Error('world.surface is for packages');
  const win = params?.window ? String(params.window) : null;
  const key = win ? builtKey(id, win) : id;
  const at = `${id}\n${key}`;
  if (method === 'surface.clear') {
    const had = surfaces.delete(at);
    if (had) sendSurfaces();
    return had;
  }
  if (!windowOfApp(key)) throw new Error(win ? `world.surface: this package has no open window "${win}"` : 'world.surface: this package has no open page window');
  const entity = params?.entity?.hash ?? params?.entity;
  if (!entity || !/^\d+$/.test(String(entity))) throw new Error('world.surface needs the entity to follow (its id)');
  const nums = (v, n) => (Array.isArray(v) && v.length >= n && v.slice(0, n).every((x) => Number.isFinite(Number(x))) ? v.slice(0, n).map(Number) : undefined);
  const spec = {
    entity: String(entity),
    offset: nums(params.offset, 3),
    rotation: nums(params.rotation, 4),
    euler: nums(params.euler, 3),
    size: nums(params.size, 2),
    fov: Number.isFinite(Number(params.fov)) && Number(params.fov) > 0 ? Number(params.fov) : undefined,
    flat: params.flat === true,
    input: params.input === true,
    lead: Number.isFinite(Number(params.lead)) ? Math.max(-1, Math.min(3, Number(params.lead))) : undefined,
  };
  const first = !surfaces.has(at);
  surfaces.set(at, { pkg: id, key, spec });
  if (first) log(`Surfaces: ${id} draws ${win ? `its window "${win}"` : 'its page'} on entity ${spec.entity}${spec.input ? ', taking the mouse there' : ''}`);
  sendSurfaces();
  return true;
}
function sendSurfaces() {
  const list = [];
  for (const s of surfaces.values()) {
    const w = windowOfApp(s.key);
    if (w) list.push({ window: w.id, ...s.spec });
  }
  sendJson({ cmd: 'surface.set', surfaces: list });
}
function checkSurfaces() {
  let changed = false;
  for (const [at, s] of surfaces) {
    if (packageRunning(s.pkg)) continue;
    surfaces.delete(at);
    changed = true;
  }
  if (changed) sendSurfaces();
}

// World pins (#43): a package's pins go when it stops, as its spawns do.
const pinsHost = createPins({
  sendJson: (o) => sendJson(o),
  log: (t) => log(t),
  openAtlas: () => {
    const entry = apps.get('pins');
    if (entry?.pins && !windowOfApp('pins')) openApp(entry);
  },
  closeAtlas: () => {
    if (windowOfApp('pins')) closeApp('pins');
  },
  atlasWindow: () => windowOfApp('pins'),
  toPage: (w, m) => toPage(w, m),
});
function checkPins() {
  // The player's sets ("set:<file>") belong to no package.
  const owners = new Set(pinsHost.list(null).map((p) => p.owner).filter((o) => o && !o.startsWith('set:') && !o.startsWith('place:')));
  for (const o of pinsHost.lineOwners()) owners.add(o);
  for (const id of owners) if (!packageRunning(id)) pinsHost.gone(id, 'the package stopped');
}

// The player's pin sets (WP3), shown in the Pins window and kept across starts.
const pinSets = createPinSets({
  pinsHost,
  dir: dataFile('pins'),
  getSettings: () => settings,
  save: () => writeJson('settings.json', settings),
  log: (t) => log(t),
});

// #57 (57b): the game's saves and loading one (saves.js).
const saves = createSaves({ bridgeCall, uiState: () => uiState, connected: () => connected, log });

// game.load(), game.save() and game.deleteSave() from a package: only with the saves permission,
// since a load leaves the game the player is in and a delete cannot be undone.
function checkSaves(id, what) {
  const entry = id ? apps.get(id) : null;
  if (!entry) throw new Error(`Only a package can ${what}`);
  if (!isGranted(id, 'saves')) {
    throw new Error(
      entry.manifest.permissions.includes('saves')
        ? `Allow "${entry.manifest.name}" to ${what} in the Mod Manager first`
        : 'This package does not ask for the "saves" permission in its rednode-app.json',
    );
  }
}
const savesFor = async (id, what) => checkSaves(id, what);
function loadSaveFor(id, params) {
  checkSaves(id, 'load saves');
  return saves.load(params, id);
}

// Game calls with the references they hand out let go after.
async function withGameRefs(fn) {
  const refs = [];
  const call = async (params) => {
    const r = await bridgeCall('rtti.call', { args: [], ...params });
    if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
    return r;
  };
  try {
    return await fn(call);
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

async function playerPlace() {
  return withGameRefs(async (call) => {
    const v = await call({ fn: 'GetPlayer', args: [{}] });
    if (!v?.$ref) throw new Error('No player: load a save first');
    const p = await call({ self: { $ref: v.$ref }, fn: 'GetWorldPosition' });
    // #50: the way V faces, as world.spawn's yaw (0 faces +Y).
    const f = await call({ self: { $ref: v.$ref }, fn: 'GetWorldForward' }).catch(() => null);
    const yaw = f && Number.isFinite(f.X) && Number.isFinite(f.Y) && (f.X || f.Y) ? (Math.atan2(f.Y, f.X) * 180) / Math.PI - 90 : undefined;
    return { x: p.X, y: p.Y, z: p.Z, ...(yaw !== undefined ? { yaw } : {}) };
  });
}

// #83 (EDGEfab's Place in the City): where V stands and looks, for a tool on the editor channel.
// V's feet and heading as playerPlace gives them, and the ground or wall under the crosshair within
// 60 m (a line from the camera along its forward). It only reads: no Allow window.
const PLACE_LOOK_M = 60;
async function placeFromEditor(editor) {
  const place = await playerPlace();
  const answer = { ok: true, at: [place.x, place.y, place.z], ...(place.yaw !== undefined ? { yaw: place.yaw } : {}) };
  const cam = await bridgeCall('world.camera', {}).catch(() => null);
  if (cam?.position && cam?.forward) {
    const [px, py, pz] = cam.position;
    const [fx, fy, fz] = cam.forward;
    const hit = await bridgeCall('world.ray', {
      from: [px, py, pz],
      to: [px + fx * PLACE_LOOK_M, py + fy * PLACE_LOOK_M, pz + fz * PLACE_LOOK_M],
      groups: ['Static', 'Terrain', 'Dynamic'],
    }).catch(() => null);
    if (hit?.hit && Array.isArray(hit.point)) answer.ground = hit.point;
  }
  log(`Editor: ${editor} read where V stands${answer.ground ? ' and looks' : ''}`);
  return answer;
}

// Go there: V on the ground beside the pin, 2.5 m from it on the side V comes from, facing it.
// A pin that follows an entity is gone to where the entity was last seen.
async function goToPin(id) {
  const pin = pinsHost.get(id);
  if (!pin) throw new Error(`No pin ${id}`);
  if (!pin.at) throw new Error(`${pin.title}: its entity has not been found yet, so its place is not known`);
  return withGameRefs(async (call) => {
    const v = await call({ fn: 'GetPlayer', args: [{}] });
    if (!v?.$ref) throw new Error('No player: load a save first');
    const facility = await call({ class: 'GameInstance', fn: 'GetTeleportationFacility', args: [{}] });
    if (!facility?.$ref) throw new Error('No teleportation facility: load a save first');
    const from = await call({ self: { $ref: v.$ref }, fn: 'GetWorldPosition' });
    let dx = from.X - pin.at.x;
    let dy = from.Y - pin.at.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.5) [dx, dy] = [0, -1];
    else [dx, dy] = [dx / d, dy / d];
    const stand = { x: pin.at.x + dx * 2.5, y: pin.at.y + dy * 2.5, z: pin.at.z + 0.05 };
    // The game's yaw is 0 facing +Y, in degrees.
    const yaw = (Math.atan2(-dy, -dx) * 180) / Math.PI - 90;
    await call({ self: { $ref: facility.$ref }, fn: 'Teleport', args: [{ $ref: v.$ref }, { X: stand.x, Y: stand.y, Z: stand.z, W: 1 }, { Roll: 0, Pitch: 0, Yaw: yaw }] });
    log(`Pins: V went to "${pin.title}" (pin ${pin.id})`);
    return { x: stand.x, y: stand.y, z: stand.z, yaw };
  });
}

// #63: a place by name. A node reference ("#name" from quest files, "$/..." paths, or a hash) is
// resolved by the game and read with GetNodeTransform while it is streamed in; when it is not,
// a point of interest's cooked pin gives its place. A journal path (such as
// "points_of_interest/safehouses/judys_apartment") is found in the cooked pins, and the game's own
// place is read when its world node is streamed in. Null when neither knows it.
const NODE_ROOT = '12638113533276551859'; // NodeRef("$"), the global root, as RED4ext's SDK hashes it

function placeOf(transform) {
  const p = transform?.position;
  if (!p || typeof p.X !== 'number') return null;
  const q = transform.orientation ?? {};
  const [i, j, k, r] = [q.i ?? 0, q.j ?? 0, q.k ?? 0, q.r ?? 1];
  // The game's yaw: degrees about Z, 0 facing +Y.
  const yaw = (Math.atan2(2 * (r * k + i * j), 1 - 2 * (j * j + k * k)) * 180) / Math.PI;
  return { position: { x: p.X, y: p.Y, z: p.Z }, yaw };
}

async function nodeTransform(hash) {
  // The transform is an out parameter: asked for with {"$out": true}, or the call answers only the
  // bool and every place came from the map pins (#63's first run, 2026-12-01).
  const r = await bridgeCall('rtti.call', { class: 'GameInstance', fn: 'GetNodeTransform', args: [{}, { hash: String(hash) }, { $out: true }] }).catch((err) => {
    log(`Places: GetNodeTransform for node ${hash} failed (${err.message})`);
    return null;
  });
  return r?.result ? placeOf(r.out?.transform) : null;
}

async function findPlace(params) {
  const nodeRef = params?.nodeRef != null && params.nodeRef !== '' ? String(params.nodeRef) : null;
  const journal = params?.journal != null && params.journal !== '' ? String(params.journal) : null;
  if (!nodeRef === !journal) throw new Error('world.place takes { nodeRef } or { journal }');
  if (journal) {
    const pin = await mapPins.byJournal(journal).catch((err) => {
      throw new Error(`The map pins could not be read (${err.message}): they need REDbridge, which the Mod Manager's Get REDbridge installs`);
    });
    if (!pin) return null;
    const live = pin.entity ? await nodeTransform(pin.entity) : null;
    return {
      ...(live ?? { position: pin.position, yaw: null }),
      loaded: !!live,
      from: live ? 'game' : 'map pins',
      journalHash: pin.journalHash,
      node: pin.entity,
    };
  }
  const resolved = await bridgeCall('rtti.call', { fn: 'ResolveNodeRef', args: [nodeRef, { hash: NODE_ROOT }] }).catch(() => null);
  const node = resolved?.hash && resolved.hash !== '0' ? String(resolved.hash) : /^\d+$/.test(nodeRef) ? nodeRef : null;
  if (!node) return null;
  const live = await nodeTransform(node);
  if (live) return { ...live, loaded: true, from: 'game', node };
  const pin = await mapPins.byEntity(node).catch(() => null);
  if (pin) return { position: pin.position, yaw: null, loaded: false, from: 'map pins', node, journalHash: pin.journalHash };
  return null;
}

// game.player.teleport({ journal }) and MCP game_teleport's journal: V to a place found by
// findPlace, 0.3 m above it (a pin's place is on the floor), keeping V's facing unless the node
// gives one.
async function teleportToPlace(params) {
  const place = await findPlace(params);
  if (!place) throw new Error(`No place found for ${params.journal ? `journal "${params.journal}"` : `node "${params.nodeRef}"`}`);
  return withGameRefs(async (call) => {
    const v = await call({ fn: 'GetPlayer', args: [{}] });
    if (!v?.$ref) throw new Error('No player: load a save first');
    const facility = await call({ class: 'GameInstance', fn: 'GetTeleportationFacility', args: [{}] });
    if (!facility?.$ref) throw new Error('No teleportation facility: load a save first');
    let yaw = place.yaw;
    if (typeof yaw !== 'number') {
      const f = await call({ self: { $ref: v.$ref }, fn: 'GetWorldYaw' }).catch(() => null);
      yaw = typeof f === 'number' ? f : 0;
    }
    const { x, y, z } = place.position;
    await call({ self: { $ref: facility.$ref }, fn: 'Teleport', args: [{ $ref: v.$ref }, { X: x, Y: y, Z: z + 0.3, W: 1 }, { Roll: 0, Pitch: 0, Yaw: yaw }] });
    log(`Teleport: V went to ${params.journal ? `journal "${params.journal}"` : `node "${params.nodeRef}"`} (${place.from})`);
    return { moved: true, ...place };
  });
}

// The plugin heard a press on a pin: clicks are on in the Pins window, in interactive mode.
// The event names the pin "pin": an "id" would be read as the answer to a request.
function onPinClick(m) {
  if (!pinSets.clicksOn()) return;
  goToPin(m.pin).catch((err) => log(`Pins: a click on pin ${m.pin}: ${err.message}`));
}

// Drop where I click (the Pins window): a pin follows the cursor in the game (the plugin casts the
// line from the camera through it each frame) until a left click on the game drops a pin there, in
// the set in use; Shift+click drops another and goes on; a right click, Esc or F10 stops. The
// window's call waits for the end and answers the pins dropped.
const PLACE_OWNER = 'place:pinwindow';
let placing = null; // { id, title, resolve, dropped }
function startPlacing(o) {
  if (!uiState.world) throw new Error('Load a save first');
  if (placing) {
    // The button again: stop.
    endPlacing({ cancelled: 'button' });
    return { cancelled: 'button', dropped: [] };
  }
  const title = String(o?.title ?? '').trim().slice(0, 80);
  const id = pinsHost.add(PLACE_OWNER, {
    title: title || 'Drop here',
    text: 'Click to drop · Shift+click for more · right-click to stop',
    place: true,
    style: { color: '#fcee0a', scale: 'screen' },
  });
  log(`Pins: Drop where I click started (pin ${id})`);
  return new Promise((resolve) => {
    placing = { id, title, resolve, dropped: [] };
  });
}
function endPlacing(result) {
  if (!placing) return;
  const p = placing;
  placing = null;
  pinsHost.remove(null, p.id);
  log(`Pins: Drop where I click ended, ${p.dropped.length} pin(s) dropped${result.cancelled ? ` (${result.cancelled})` : ''}`);
  p.resolve({ ...result, dropped: p.dropped });
}
function onPinPlace(m) {
  if (!placing || Number(m.pin) !== placing.id) return;
  if (m.cancel) return endPlacing({ cancelled: String(m.cancel) });
  if (!Array.isArray(m.at)) return; // a miss (the line met nothing) or the middle button: go on
  const [x, y, z] = m.at.map(Number);
  if (![x, y, z].every(Number.isFinite)) return;
  // The way the camera looked at the place, as world.spawn's yaw (0 faces +Y).
  const [fx, fy] = Array.isArray(m.facing) ? m.facing.map(Number) : [];
  const yaw = Number.isFinite(fx) && Number.isFinite(fy) && (fx || fy) ? (Math.atan2(fy, fx) * 180) / Math.PI - 90 : undefined;
  const n = placing.dropped.length;
  const title = placing.title && n ? `${placing.title} ${n + 1}` : placing.title;
  try {
    placing.dropped.push(pinSets.drop({ x, y, z, ...(yaw !== undefined ? { yaw } : {}) }, { title }));
  } catch (err) {
    return endPlacing({ error: err.message });
  }
  if (!m.keep) endPlacing({});
}

// world.pinSet.save: a package's pins (one set's, if named) into a .pins.json file, by default
// in its data folder.
function savePinSet(id, params) {
  const file = pinFileOf(params?.file, id ? dataDirOf(id) : null);
  const set = params?.name ? String(params.name) : null;
  const list = pinsHost.forSave(id ?? null, set);
  const name = set ?? (String(params?.title ?? '').slice(0, 80) || path.basename(file).slice(0, -'.pins.json'.length));
  writePinFile(file, name, list);
  return { file, name, count: list.length };
}

// world.pinSet.load: a .pins.json file's pins as this package's, in a set by the file's name.
function loadPinSet(id, params) {
  const file = pinFileOf(params?.file, id ? dataDirOf(id) : null);
  const read = readPinFile(file);
  const name = params?.name ? String(params.name).slice(0, 80) : read.name;
  pinsHost.clear(id ?? null, name); // loading a set again replaces it
  const ids = read.pins.map((p) => pinsHost.add(id ?? null, { title: p.title, text: p.text, at: p.at, style: p.style, key: p.id, yaw: p.yaw }, name));
  return { name, ids, file };
}

// The Pins window's calls: only that built-in window may make them.
function fromPinWindow(event) {
  const w = windowFor(event.sender);
  if (!w?.app.builtin || w.app.manifest.id !== 'pinwindow') throw new Error("Only REDnode's Pins window manages the player's pins");
}
function ownerName(owner) {
  if (!owner) return 'An assistant';
  if (owner.startsWith('set:')) return pinSets.nameOf(owner);
  return apps.get(owner)?.manifest.name ?? owner;
}
ipcMain.handle('rednode:pinwindow:state', (event) => {
  fromPinWindow(event);
  return {
    ...pinSets.state(),
    game: !!uiState.world,
    placing: !!placing,
    pins: pinsHost.list(null).filter((p) => !p.place).map((p) => ({
      id: p.id,
      title: p.title,
      text: p.text,
      color: p.color,
      distance: p.distance,
      owner: p.owner,
      from: ownerName(p.owner),
      kind: !p.owner ? 'assistant' : p.owner.startsWith('set:') ? 'set' : 'package',
      set: p.set,
      hidden: p.hidden,
      placed: !!p.at,
    })),
  };
});
ipcMain.handle('rednode:pinwindow:drop', async (event, o) => {
  fromPinWindow(event);
  return pinSets.drop(await playerPlace(), o ?? {});
});
ipcMain.handle('rednode:pinwindow:place', (event, o) => {
  fromPinWindow(event);
  return startPlacing(o ?? {});
});
ipcMain.handle('rednode:pinwindow:go', (event, id) => {
  fromPinWindow(event);
  return goToPin(id);
});
ipcMain.handle('rednode:pinwindow:remove', (event, id) => {
  fromPinWindow(event);
  return pinSets.removePin(id);
});
ipcMain.handle('rednode:pinwindow:sets', (event, op, a, b) => {
  fromPinWindow(event);
  if (op === 'show') return pinSets.setShown(a, b);
  if (op === 'create') return pinSets.create(a);
  if (op === 'open') return pinSets.open(a);
  if (op === 'forget') return pinSets.forget(a);
  if (op === 'current') return pinSets.setCurrent(a);
  if (op === 'options') return pinSets.options(a ?? {});
  throw new Error(`No pin set operation ${op}`);
});
function fromPins(event) {
  const w = windowFor(event.sender);
  if (!w?.app.pins) throw new Error("Only REDnode's world pins page lays out pins");
}
ipcMain.handle('rednode:pins:current', (event) => {
  fromPins(event);
  return pinsHost.current();
});
ipcMain.handle('rednode:pins:layout', (event, l) => {
  fromPins(event);
  pinsHost.layout(l);
});

function checkInk() {
  for (const id of new Set([...inkUsers, ...inkTriers])) if (!packageRunning(id)) clearInk(id);
}

function checkSounds() {
  for (const id of new Set([...soundOwners.values(), ...postedEvents.keys()])) if (!packageRunning(id)) stopSounds(id);
  if (tracers.size) checkTracers();
}

// The plugin announced that a sound ended: tell its package (its mod and its pages).
function onSoundEnd(m) {
  const owner = soundOwners.get(m.sound) ?? m.owner;
  soundOwners.delete(m.sound);
  if (!owner) return;
  mods?.toMod(owner, m);
  for (const w of windowsOfPackage(owner)) toPage(w, m);
}

// The game's volume sliders, read through its settings system. Read before the first
// sound, and again when the player leaves a menu or loads a save, since a slider may
// have moved.
let mixKnown = false; // the plugin has the sliders of this connection
let mixReading = null;
let lastMix = '';

async function readMix(why = 'before the first sound') {
  const refs = [];
  const call = async (params) => {
    const r = await bridgeCall('rtti.call', params);
    if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
    return r;
  };
  try {
    const settings = await call({ class: 'GameInstance', fn: 'GetSettingsSystem', args: [{}] });
    if (!settings) throw new Error('the game has no settings system yet');
    const groups = {};
    const read = async (group, name) => {
      if (!(group in groups)) groups[group] = await call({ self: { $ref: settings.$ref }, fn: 'GetGroup', args: [group] });
      if (!groups[group]) return undefined;
      const v = await call({ self: { $ref: groups[group].$ref }, fn: 'GetVar', args: [name] });
      return v ? bridgeCall('rtti.call', { self: { $ref: v.$ref }, fn: 'GetValue', args: [] }) : undefined;
    };
    const mix = {
      master: await read('/audio/volume', 'MasterVolume'),
      sfx: await read('/audio/volume', 'SfxVolume'),
      dialogue: await read('/audio/volume', 'DialogueVolume'),
      music: await read('/audio/volume', 'MusicVolume'),
      muteInBackground: await read('/audio/misc', 'MuteInBackground'),
    };
    for (const k of Object.keys(mix)) if (mix[k] === undefined || mix[k] === null) delete mix[k];
    await bridgeCall('sound.mix', mix);
    mixKnown = true;
    const text = `master ${mix.master}, effects ${mix.sfx}, dialogue ${mix.dialogue}, music ${mix.music}${mix.muteInBackground ? ', muted in the background' : ''}`;
    // Every read is logged, so a test can tell a read that saw no change from no read.
    log(`Sound: the game's volumes are ${text} (${why}${text === lastMix ? ', unchanged' : ''})`);
    lastMix = text;
  } finally {
    if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
  }
}

function ensureMix() {
  if (mixKnown) return Promise.resolve();
  if (!mixReading) {
    mixReading = readMix()
      .catch((err) => log(`Sound: could not read the game's volumes (${err.message}); playing at full volume`))
      .finally(() => {
        mixReading = null;
      });
  }
  return mixReading;
}

// Reads the volumes when a save loads, so they are known before the first sound, and
// after each menu once known (the player may have moved a slider). After a load the
// game takes a moment to answer (the S1 spike saw a timeout), so that read waits longer
// and tries twice.
function onUiStateForSound(before, after) {
  if (before.mainMenu && !after.mainMenu) setTimeout(() => readMixLogged('a save loaded', 2), 5000);
  else if (before.menu && !after.menu && mixKnown) setTimeout(() => readMixLogged('a menu closed', 1), 1500);
}
function readMixLogged(why, tries) {
  readMix(why).catch((err) => {
    if (tries > 1) setTimeout(() => readMixLogged(why, tries - 1), 5000);
    else log(`Sound: could not read the game's volumes after ${why} (${err.message})`);
  });
}

ipcMain.handle('rednode:call', (event, method, params) => {
  let id = null;
  try {
    id = packageOf(event);
  } catch {
    // not a package's page
  }
  return packageCall(id, method, params);
});

ipcMain.handle('rednode:state', () => hostState());

// Drag handles reported by preload.js: flat [x, y, w, h, ...] in page pixels.
ipcMain.on('rednode:drag-regions', (event, regions) => {
  const w = windowFor(event.sender);
  if (!w || !Array.isArray(regions) || w.app.debugger) return; // the debugger's title bar is the host's
  w.dragRegions = regions.map((n) => Math.round(Number(n) || 0));
  sendJson({ cmd: 'window.drag', window: w.id, regions: w.dragRegions });
});

// ---------- the launcher's app list (only the built-in launcher may use it) ----------

function fromLauncher(event) {
  const w = windowFor(event.sender);
  if (!w?.app.pinned && !w?.app.manager) throw new Error('Only the REDnode launcher and Mod Manager can manage apps');
}

// The tasks and tools calls: the launcher, the Mod Manager, or a package the player
// allowed "admin" (the Admin Tools pack's Task Manager and Tools Manager, or another's).
// Answers the caller's name, for the log.
function fromAdmin(event) {
  const w = windowFor(event.sender);
  if (w?.app.pinned || w?.app.manager) return w.app.manifest.name;
  const id = w && (w.app.built ? built.get(w.app.built)?.modId : w.app.manifest.id);
  const entry = id && apps.get(id);
  if (entry && isGranted(id, 'admin')) return entry.manifest.name;
  if (entry?.manifest.permissions.includes('admin')) {
    throw new Error(`${entry.manifest.name} needs the admin permission: allow it in the Mod Manager`);
  }
  throw new Error('Only a package that asks for the admin permission, once the player allows it, can manage other packages');
}

function isEnabled(entry) {
  const id = entry.manifest.id;
  return entry.manifest.entry ? !!windowOfApp(id) : mods.isEnabled(id);
}

// REDagent's row while it is not installed: the Mod Manager shows it greyed, with Get REDagent.
function agentPlaceholder() {
  return {
    id: 'redagent',
    placeholder: true,
    name: 'REDagent',
    version: agentLatest?.version ?? null,
    author: 'Edgemodders',
    description:
      'An assistant for REDnode mods, powered by Claude. Ask about your mods, their logs and the game while you play, and let other mods ask it questions. Needs your own Anthropic API key.',
    kind: 'window',
    app: true,
    open: false,
    builtin: false,
    requires: [],
    permissions: [],
    calls: [],
    roles: [],
    hiddenCopies: [],
    closedWindows: [],
    agent: agentInfo(),
  };
}

function appList() {
  const list = packageList();
  if (!apps.has('redagent')) list.push(agentPlaceholder());
  return list;
}

function packageList() {
  const metrics = app.getAppMetrics();
  const editor = editorName();
  return [...apps.values()]
    .filter((a) => !a.pinned && !a.prompt && !a.pins)
    .map((entry) => {
      const m = entry.manifest;
      return {
        id: m.id,
        name: m.name,
        version: m.version,
        author: m.author,
        description: m.description,
        kind: m.kind,
        builtin: entry.builtin,
        // A development copy (#16), loaded from one of the player's development folders.
        dev: !!entry.dev,
        dir: entry.builtin ? null : entry.dir,
        // The Mod Manager's Edit: the name of the package that provides "mod-editor", or null.
        editWith: entry.builtin ? null : editor,
        hiddenCopies: hiddenCopies.get(m.id) ?? [],
        app: !!m.entry,
        open: isEnabled(entry),
        inLauncher: isInLauncher(entry),
        onHud: isOnHud(entry),
        isNew: isNew(entry),
        manager: !!entry.manager,
        // In the tool layer (the front permission): its windows show in every space.
        tool: isGranted(m.id, 'front'),
        mod: isMod(m) ? mods.info(m.id, metrics) : null,
        // Its service (SV1): the functions it offers other packages, once its service file has loaded.
        service: m.service ? serviceSummary(m.id, m.service) : null,
        // Its roles (#20): "provides" other than agent, and who else provides each.
        roles: rolesOf(m),
        closedWindows: [...playerClosed.values()].filter((c) => c.modId === m.id).map((c) => c.win),
        hasWindow: windowsOfPackage(m.id).length > 0,
        // Its key (the title bar's Key binding): its name, or null.
        appKey: appKeys()[m.id] ? appKeysRules.keyName(appKeys()[m.id]) : null,
        canKey: m.kind !== 'hud',
        // Its own keys (#77, ui.hotkey), while it runs.
        hotkeys: packageKeys.has(m.id) ? hotkeyRowsOf(m.id) : [],
        // Its space: set for the package, else the one its open windows share, else null.
        space: (() => {
          const s = spaces();
          if (s.of[m.id]) return s.of[m.id];
          const of = [...new Set(windowsOfPackage(m.id).map((w) => spaceOf(w)).filter(Boolean))];
          return of.length === 1 ? of[0] : of.length > 1 ? 'mixed' : null;
        })(),
        requires: requirementsOf(m.id),
        bridge: m.permissions.includes('bridge') || needsBridge(m) ? bridgeInfo() : null,
        // REDagent: its own state on its row (Update, Remove for REDnode's copy), and on the rows
        // of packages that ask it, so they offer Get REDagent while it is missing.
        agent: m.id === 'redagent' || needsAgent(m) ? agentInfo() : null,
        permissions: m.permissions.map((name) => ({ name, what: permissionWhat(name), granted: isGranted(m.id, name), need: permissionNeed(name, m.id) })),
        // #22: the other packages' tools it calls, each with the player's grant and whether it needs one.
        calls: m.calls.map((c) => callSummary(m.id, c)),
      };
    });
}

ipcMain.handle('rednode:apps:list', (event) => {
  fromLauncher(event);
  return appList();
});

// Opens or closes an app, or starts or stops a mod, and remembers it. The launcher and the MCP server use it.
function setPackageOpen(id, open) {
  const entry = apps.get(id);
  if (!entry || entry.pinned) throw new Error(`No app or mod "${id}"`);
  const wasOn = isEnabled(entry);
  settings.apps[id] = { ...settings.apps[id], open: !!open };
  // Closed once, the Welcome window no longer opens by itself.
  if (id === 'welcome' && entry.builtin && !open && !settings.welcomed) {
    settings.welcomed = true;
    log('Welcome: closed; it opens again only from the launcher');
  }
  // Switching a mod on (from off) shows the windows the player had closed.
  if (open && !wasOn) settings.closedWindows = (settings.closedWindows ?? []).filter((k) => !k.startsWith(`${id}~`));
  writeJson('settings.json', settings);
  if (entry.manifest.entry) {
    if (open) openApp(entry);
    else closeApp(id);
  }
  if (isMod(entry.manifest)) mods.setEnabled(id, !!open);
  if (!open) services?.removed(id);
  if (open) startWorldNodesFor();
}

ipcMain.handle('rednode:apps:set-open', (event, id, open) => {
  fromLauncher(event);
  if (open) keysOnOpen.set(String(id), Date.now());
  setPackageOpen(id, open);
  return appList();
});

// ---------- the debugger (O9) ----------
//
// Chromium's DevTools for an overlay app's page (a mod's builder window too): in the
// game, in the built-in Debugger window, whose webview receives the DevTools
// (setDevToolsWebContents); or on the desktop, in DevTools' own window, opened without
// taking focus from the game.

const DEBUGGER_BAR = 30; // the title bar the host adds above DevTools, in page pixels

// The windows of a package: its app window and its mod windows, never debuggers.
function windowsOfPackage(id) {
  return [...windows.values()].filter(
    (w) => !w.app.debugger && (w.app.manifest.id === id || w.app.manifest.id.startsWith(`${id}~`)),
  );
}

function openDebugger(target, where) {
  const wc = target.win.webContents;
  const name = target.app.manifest.name;
  if (where === 'desktop' || windowed) {
    wc.openDevTools({ mode: 'detach', activate: false });
    log(`Debugger for ${target.app.manifest.id} opened on the desktop`);
    return;
  }
  const key = `debugger~${target.id}`;
  if (windowOfApp(key)) return;
  if (wc.isDevToolsOpened()) wc.closeDevTools();
  openApp({
    manifest: {
      id: key, name: `Debugger: ${name}`, entry: 'devtools', kind: 'window', width: 1000, height: 620,
      anchor: 'center', x: 0, y: 0, hideWith: [], permissions: [], provides: [],
    },
    dir: __dirname,
    builtin: true,
    debugger: true,
    debugTarget: target.id,
  });
}

// ---------- Node mod debugging ----------
//
// A mod with its Debug switch on runs alone with Node's inspector (mods.js). Its DevTools
// is Chromium's own Node front end, loaded from the devtools:// scheme Electron serves.

function nodeDevToolsUrl(inspector) {
  return `devtools://devtools/bundled/js_app.html?ws=${encodeURIComponent(inspector.replace(/^ws:\/\//, ''))}`;
}

const nodeDebuggerKey = (id) => `debugger~node~${id}`;

function openNodeDebugger(id, where) {
  const info = mods.has(id) ? mods.info(id, []) : null;
  if (!info?.inspector) throw new Error(`"${id}" is not running with the debugger. Turn its Debug switch on first.`);
  const name = apps.get(id)?.manifest.name ?? id;
  if (where === 'desktop' && !windowed) {
    // A normal window on the desktop, shown without taking focus from the game.
    const win = new BrowserWindow({
      width: 1000,
      height: 640,
      show: false,
      title: `Node debugger: ${name}`,
      backgroundColor: '#08090d',
      // preload.js hides Node's "internal" console context here too.
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
    });
    win.loadURL(nodeDevToolsUrl(info.inspector));
    win.once('ready-to-show', () => win.showInactive());
    log(`Node debugger for ${id} opened on the desktop`);
    return;
  }
  const key = nodeDebuggerKey(id);
  const open = windowOfApp(key);
  if (open && open.app.inspector === info.inspector) {
    // Already open: to the front, where the player is looking (the Mod Editor's Debug, the Mod Manager's In the game).
    if (connected) sendJson({ cmd: 'window.front', window: open.id });
    return;
  }
  if (open) closeApp(key); // the mod restarted: its inspector has a new address
  openApp({
    manifest: {
      id: key, name: `Node debugger: ${name}`, entry: 'devtools', kind: 'window', width: 1000, height: 620,
      anchor: 'center', x: 0, y: 0, hideWith: [], permissions: [], provides: [],
    },
    dir: __dirname,
    builtin: true,
    debugger: true,
    inspector: info.inspector,
  });
  log(`Node debugger for ${id} opened in the game`);
}

// A restarted mod has a new inspector address: its in-game debugger follows it, and
// closes when the Debug switch goes off.
function syncNodeDebuggers() {
  for (const w of [...windows.values()]) {
    if (!w.app.inspector) continue;
    const id = w.app.manifest.id.slice('debugger~node~'.length);
    const info = mods.has(id) ? mods.info(id, []) : null;
    if (!info?.debug) closeApp(w.app.manifest.id);
    else if (info.inspector && info.inspector !== w.app.inspector) openNodeDebugger(id, 'overlay');
  }
}

ipcMain.handle('rednode:mods:debug', (event, id, on) => {
  fromLauncher(event);
  assistRefusal(event, strongPackage(apps.get(String(id))) ? 'player' : 'code', `debug ${id}`);
  if (!mods.has(id)) throw new Error(`No mod "${id}"`);
  mods.setDebug(id, !!on);
  if (!on) closeApp(nodeDebuggerKey(id));
  return appList();
});

ipcMain.handle('rednode:mods:inspect', (event, id, where) => {
  fromLauncher(event);
  assistRefusal(event, strongPackage(apps.get(String(id))) ? 'player' : 'code', `open a debugger on ${id}`);
  openNodeDebugger(String(id), where === 'desktop' ? 'desktop' : 'overlay');
  return true;
});

ipcMain.handle('rednode:mods:copy-inspector', (event, id) => {
  fromLauncher(event);
  const inspector = mods.has(id) ? mods.info(id, []).inspector : null;
  if (!inspector) throw new Error(`"${id}" is not running with the debugger`);
  clipboard.writeText(inspector);
  return inspector;
});

// ---------- Developer mode ----------
//
// Off by default. On, every rn-window title bar shows a debug button next to close.

ipcMain.handle('rednode:host:developer', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean') assistRefusal(event, 'code', 'switch Developer mode');
  if (typeof on === 'boolean' && on !== !!settings.developer) {
    settings.developer = on;
    writeJson('settings.json', settings);
    log(`Developer mode: ${on ? 'on' : 'off'}`);
    toAllPages({ event: 'developer', on });
  }
  return !!settings.developer;
});

// A window's own debug button: the Node debugger for a mod window whose mod runs with
// the debugger, otherwise Chromium's DevTools for the page.
ipcMain.handle('rednode:app:debug', (event) => {
  if (!settings.developer) throw new Error('Developer mode is off');
  const w = windowFor(event.sender);
  if (!w || w.app.debugger) return false;
  if (w.assistInput) throw new Error('Not while an assistant sends input to this window');
  const modId = w.app.built ? built.get(w.app.built)?.modId : null;
  if (modId && mods.has(modId) && mods.info(modId, []).inspector) openNodeDebugger(modId, 'overlay');
  else openDebugger(w, 'overlay');
  return true;
});

// DevTools runs in the debugger window's own page: the main page of an off-screen
// window is what REDnode draws and sends input to. (A webview inside a page, as in
// Electron's example, painted once and took no input off screen: found in the mock.)
function attachDevTools(w) {
  const target = windows.get(w.app.debugTarget);
  if (!target || target.win.isDestroyed()) return;
  const wc = w.win.webContents;
  target.win.webContents.setDevToolsWebContents(wc);
  // Undocked: DevTools fills the view, instead of leaving room for a page beside it.
  target.win.webContents.openDevTools({ mode: 'detach', activate: false });
  dressDebugger(w);
}

// The REDnode title bar above a DevTools page, with a close button and a drag area.
function dressDebugger(w) {
  const wc = w.win.webContents;
  w.dragRegions = [0, 0, w.app.manifest.width - DEBUGGER_BAR - 8, DEBUGGER_BAR];
  if (connected) sendJson({ cmd: 'window.drag', window: w.id, regions: w.dragRegions });
  wc.on('dom-ready', () => {
    const title = JSON.stringify(w.app.manifest.name.toUpperCase());
    wc.insertCSS(`
      html { background: #08090d !important; }
      body { position: fixed !important; top: ${DEBUGGER_BAR}px !important; left: 0 !important; right: 0 !important;
        bottom: 0 !important; width: auto !important; height: auto !important; }
      #rednode-bar { position: fixed; top: 0; left: 0; right: 0; height: ${DEBUGGER_BAR}px; z-index: 2147483647;
        display: flex; align-items: center; gap: 10px; padding: 0 6px 0 12px; box-sizing: border-box;
        font: 700 13px "Segoe UI", sans-serif; letter-spacing: .1em; }
      #rednode-bar i { width: 8px; height: 8px; }
      #rednode-bar span { flex: 1; }
      #rednode-bar button { width: 22px; height: 22px; padding: 0; background: transparent; font: 14px monospace; cursor: pointer; }`);
    themeDebuggerBar(w);
    wc.executeJavaScript(`(() => {
      if (document.getElementById('rednode-bar')) return;
      const bar = document.createElement('div');
      bar.id = 'rednode-bar';
      bar.innerHTML = '<i></i><span></span><button title="Close">\u2715</button>';
      bar.querySelector('span').textContent = ${title};
      bar.querySelector('button').addEventListener('click', () => console.log('${DEBUGGER_CLOSE}'));
      document.documentElement.appendChild(bar);
    })()`).catch(() => {});
  });
  // The close button reports through the console: DevTools' page has no rednode bridge.
  wc.on('console-message', ({ message }) => {
    if (message === DEBUGGER_CLOSE) closeApp(w.app.manifest.id);
  });
}
const DEBUGGER_CLOSE = '__rednode_close_debugger__';

// The debugger's title bar in the player's theme, as the UI kit's rn-window draws it.
const DEBUGGER_COLORS = {
  rednode: { bg: 'linear-gradient(90deg, rgba(252,238,10,.14), transparent 60%), #08090d', fg: '#e3e6ee', mark: '#fcee0a',
    line: '#262c3d', dim: '#8a93a8', hoverBg: '#fcee0a', hoverFg: '#08090d' },
  hud: { bg: 'linear-gradient(90deg, rgba(255,97,88,.14), transparent 60%), #0c0608', fg: '#f2e4e2', mark: '#ff6158',
    line: 'rgba(255,97,88,.38)', dim: '#c97670', hoverBg: '#ff6158', hoverFg: '#160708' },
  edge: { bg: '#fcee0a', fg: '#08090d', mark: '#08090d', line: 'rgba(8,9,13,.4)', dim: 'rgba(8,9,13,.62)',
    hoverBg: '#08090d', hoverFg: '#fcee0a' },
};

function themeDebuggerBar(w) {
  const wc = w.win.webContents;
  if (wc.isDestroyed()) return;
  const c = DEBUGGER_COLORS[theme()];
  const old = w.barCss;
  wc.insertCSS(`
    #rednode-bar { background: ${c.bg}; color: ${c.fg}; border-bottom: 1px solid ${c.line}; }
    #rednode-bar i { background: ${c.mark}; }
    #rednode-bar button { border: 1px solid ${c.line}; color: ${c.dim}; }
    #rednode-bar button:hover { background: ${c.hoverBg}; border-color: ${c.hoverBg}; color: ${c.hoverFg}; }`)
    .then((key) => {
      w.barCss = key;
      if (old) wc.removeInsertedCSS(old).catch(() => {});
    })
    .catch(() => {});
}

// Opens the debugger for a package's window (the first, or the one named).
function debugPackage(id, where = 'overlay', windowId) {
  const all = windowsOfPackage(id);
  const target = windowId ? all.find((w) => w.app.manifest.id === windowId) : all[0];
  if (!target) throw new Error(`"${id}" has no open window to debug`);
  // REDnode's question windows (Test session, Connect, Key request, Editor request): never debugged.
  if (target.app.prompt) throw new Error(`"${id}" is one of REDnode's question windows: it has no debugger`);
  openDebugger(target, where);
}

ipcMain.handle('rednode:apps:inspect', (event, id, where) => {
  fromLauncher(event);
  // A debugger on REDnode's own windows or an admin package has their privileged calls in its
  // console: not from an assistant's input, whatever its boxes.
  assistRefusal(event, strongPackage(apps.get(String(id))) ? 'player' : 'code', `open a debugger on ${id}`);
  debugPackage(String(id), where === 'desktop' ? 'desktop' : 'overlay');
  return true;
});

// ---------- the Mod Manager's Edit (Mod Editor for REDnode, docs/mod-editor.md) ----------
//
// A package that says "provides": ["mod-editor"] and exports edit from its service file answers
// Edit: the host switches it on if it is off, brings its window to the front, and calls
// edit({ id, name, version, dir, dev, kind }) as REDnode. What the editor does with an installed
// package (the Mod Editor copies it to a development folder first) is the editor's own.
const EDITOR_ROLE = 'mod-editor';

function editorName() {
  try {
    const id = providerOf(EDITOR_ROLE, null);
    return apps.get(id)?.manifest.name ?? id;
  } catch {
    return null; // none installed, or several and no choice
  }
}

// The editor's name when a window of this package may offer Edit in its title bar (0.85.0):
// an editor is installed, and the package is neither REDnode's own nor the editor itself.
function editWithFor(owner) {
  if (!owner || owner.builtin || owner.pinned || owner.prompt || owner.pins) return null;
  let editorId;
  try {
    editorId = providerOf(EDITOR_ROLE, null);
  } catch {
    return null;
  }
  if (!editorId || editorId === owner.manifest.id) return null;
  return apps.get(editorId)?.manifest.name ?? editorId;
}

// copy: the title bar's Edit, which asks the editor to copy an installed package at once.
async function editPackage(id, { copy = false } = {}) {
  const entry = apps.get(id);
  if (!entry || entry.pinned || entry.prompt || entry.pins) throw new Error(`No package "${id}"`);
  if (entry.builtin) throw new Error(`${entry.manifest.name} is part of REDnode: it cannot be edited`);
  const editorId = providerOf(EDITOR_ROLE, null);
  const editor = apps.get(editorId);
  if (!isEnabled(editor)) {
    keysOnOpen.set(editorId, Date.now());
    setPackageOpen(editorId, true);
    notifyLauncher();
  } else {
    const w = windowOfApp(editorId);
    if (w && connected) sendJson({ cmd: 'window.front', window: w.id });
  }
  const m = entry.manifest;
  log(`Edit: ${id} in ${editor.manifest.name}${copy ? ' (from its title bar)' : ''}`);
  return services.call({ id: null, name: 'REDnode' }, editorId, 'edit', [
    { id: m.id, name: m.name ?? m.id, version: m.version ?? null, dir: entry.dir, dev: !!entry.dev, kind: m.kind ?? null, copy: !!copy },
  ]);
}

ipcMain.handle('rednode:apps:edit', (event, id) => {
  fromLauncher(event);
  return editPackage(String(id));
});


ipcMain.handle('rednode:apps:pin', (event, id, where, on) => {
  fromLauncher(event);
  setPin(id, where, on);
  return appList();
});

ipcMain.handle('rednode:apps:seen', (event, ids) => {
  fromLauncher(event);
  markSeen(Array.isArray(ids) ? ids.map(String) : []);
  return appList();
});

// An app's key from the Mod Manager: 'ask' opens the Key binding window, 'clear' removes it.
ipcMain.handle('rednode:apps:app-key', (event, id, op) => {
  fromLauncher(event);
  if (op === 'clear') setAppKey(String(id), null);
  else askAppKey(String(id));
  return appList();
});

// A package's own key from the Mod Manager (#77): 'ask' opens the Key binding window, 'clear'
// leaves it with none, 'default' goes back to the package's own.
ipcMain.handle('rednode:apps:hotkey', (event, id, hotkey, op) => {
  fromLauncher(event);
  if (op === 'clear') setHotkeyChoice(String(id), String(hotkey), null);
  else if (op === 'default') setHotkeyChoice(String(id), String(hotkey), undefined);
  else askHotkey(String(id), String(hotkey));
  return appList();
});

// REDnode's Key binding window, never a package's.
function fromKeyBind(event) {
  const w = windowFor(event.sender);
  if (w?.app.manifest.id !== 'keybind' || !w.app.builtin) throw new Error("Only REDnode's Key binding window sets apps' keys");
}
ipcMain.handle('rednode:keybind:state', (event) => {
  fromKeyBind(event);
  return bindAskView();
});
ipcMain.handle('rednode:keybind:save', (event) => {
  fromKeyBind(event);
  return saveBindAsk();
});
ipcMain.handle('rednode:keybind:clear', (event) => {
  fromKeyBind(event);
  if (bindAsk?.hotkey) setHotkeyChoice(bindAsk.id, bindAsk.hotkey, null);
  else if (bindAsk) setAppKey(bindAsk.id, null);
  endBindAsk();
  return true;
});
ipcMain.handle('rednode:keybind:cancel', (event) => {
  fromKeyBind(event);
  endBindAsk();
  return true;
});

// Shows a mod window the player closed again: the mod reopens it as it is now.
ipcMain.handle('rednode:apps:show-window', (event, id, win) => {
  fromLauncher(event);
  rememberClosed(builtKey(id, win), false);
  if (playerClosed.has(builtKey(id, win))) mods.toMod(id, { event: 'ui', window: String(win), type: 'show' });
  return appList();
});

// ---------- window actions and spaces (O11) ----------

// A window's own title bar: what it may offer, and its actions.
ipcMain.handle('rednode:app:info', (event) => {
  const w = windowFor(event.sender);
  return w ? windowInfo(w) : null;
});

ipcMain.handle('rednode:app:action', (event, action, arg) => {
  const w = windowFor(event.sender);
  if (!w) throw new Error('Unknown window');
  const key = spaceKey(w);
  // Saved settings from the title bar's menu: the "Change mods and settings" box during an assistant's input.
  if (action === 'space' || action === 'app-key' || action === 'pin-hud') assistRefusal(event, 'mods', `change ${action} from a title bar`);
  if (action === 'space') {
    moveToSpace(key, String(arg));
  } else if (action === 'app-key') {
    const owner = ownerOf(w);
    if (!owner || owner.pinned || owner.prompt || owner.pins || owner.manifest.kind === 'hud') throw new Error('This window cannot have a key');
    if (arg === 'clear') setAppKey(owner.manifest.id, null);
    else askAppKey(owner.manifest.id);
  } else if (action === 'edit' && w.assistInput) {
    throw new Error('Not while an assistant sends input to this window');
  } else if (action === 'edit') {
    // The title bar's Edit (0.85.0): this window's package in the installed editor, copied at once.
    const owner = ownerOf(w);
    if (!editWithFor(owner)) throw new Error('This window cannot be edited: no editor is installed, or it is part of REDnode');
    return editPackage(owner.manifest.id, { copy: true }).then(() => windowInfo(w));
  } else if (action === 'pin-hud') {
    const owner = ownerOf(w);
    if (!owner || owner.pinned) throw new Error('This window cannot be pinned');
    setPin(owner.manifest.id, 'hud', !!arg);
  } else if (action === 'size') {
    const m = w.app.manifest;
    if (!m.resizable) throw new Error('This window is not resizable');
    const size = clampSize(m, arg?.width, arg?.height);
    const now = sizeOf(w);
    if (size.width === now.width && size.height === now.height) return windowInfo(w);
    w.size = size.width === m.width && size.height === m.height ? null : size;
    w.win.setContentSize(size.width, size.height);
    // The plugin answers "moved", which saves the size with the position.
    if (connected) sendJson({ cmd: 'window.size', window: w.id, ...size });
    else if (positions[m.id]) {
      positions[m.id] = { ...positions[m.id], size: w.size ?? undefined };
      writeJson('window-positions.json', positions);
    }
    return windowInfo(w);
  } else if (action === 'fit') {
    // One of REDnode's own question windows (Test session, Editor request...) as tall as its
    // content, so a long reason or a wrapped line never runs off its bottom edge. The width stays
    // the manifest's; the place is not saved, so the next question opens at its anchor again.
    if (!w.app.prompt) throw new Error('Only REDnode\'s own question windows fit their content');
    const m = w.app.manifest;
    const height = Math.round(Math.min(900, Math.max(120, Number(arg?.height) || m.height)));
    const now = sizeOf(w);
    if (height === now.height) return windowInfo(w);
    w.size = height === m.height ? null : { width: m.width, height };
    w.win.setContentSize(m.width, height);
    if (connected) {
      // The plugin answers each size with "moved": not a place the player chose. A count, since
      // two fits can be under way at once, cleared after 2 s so a missing answer never swallows
      // a real drag.
      w.fitMoved = (w.fitMoved || 0) + 1;
      clearTimeout(w.fitMovedTimer);
      w.fitMovedTimer = setTimeout(() => {
        w.fitMoved = 0;
      }, 2000);
      sendJson({ cmd: 'window.size', window: w.id, width: m.width, height });
    }
    return windowInfo(w);
  } else if (action === 'reset') {
    delete positions[key];
    writeJson('window-positions.json', positions);
    if (w.size) {
      w.size = null;
      w.win.setContentSize(w.app.manifest.width, w.app.manifest.height);
    }
    if (connected) openInGame(w); // back to its anchor and size
    log(`Reset the position of ${key}`);
    toPage(w, { event: 'window-info', info: windowInfo(w) });
  } else {
    throw new Error(`Unknown window action "${action}"`);
  }
  return windowInfo(w);
});

// Pointer lock (#11): a page asks the plugin to hold the cursor for its window. The answer
// comes back as {event: 'pointer-lock', locked}; the page's Pointer Lock API follows it.
// Esc for the page (#34), through the web's Keyboard Lock API in preload.js: while on, Esc goes
// to the focused page instead of leaving interactive mode. A page load ends it.
ipcMain.handle('rednode:app:keyboard-lock', (event, on) => {
  const w = windowFor(event.sender);
  if (!w) throw new Error('Unknown window');
  setEscapeLock(w, !!on);
  if (!w.escapeHooked) {
    w.escapeHooked = true;
    w.win.webContents.on('did-navigate', () => setEscapeLock(w, false));
  }
  return true;
});

function setEscapeLock(w, on) {
  if (!!w.escapeLock === on) return;
  w.escapeLock = on;
  log(`${w.app.manifest.id}: ${on ? 'takes Esc (Keyboard Lock)' : 'gives Esc back'}`);
  if (connected) sendJson({ cmd: 'keys.lock', window: w.id, escape: on });
}

ipcMain.handle('rednode:app:pointer-lock', (event, on) => {
  const w = windowFor(event.sender);
  if (!w) throw new Error('Unknown window');
  if (!connected) throw new Error('Pointer lock needs the game');
  sendJson({ cmd: on ? 'pointer.lock' : 'pointer.unlock', window: w.id });
  return true;
});

// The launcher and the Mod Manager: list, switch, make, rename, delete, move.
ipcMain.handle('rednode:spaces', (event, op, a, b) => {
  fromLauncher(event);
  const s =
    op === 'switch' ? switchSpace(String(a))
    : op === 'create' ? createSpace(a)
    : op === 'rename' ? renameSpace(String(a), b)
    : op === 'delete' ? deleteSpace(String(a))
    : op === 'move' ? moveToSpace(String(a), String(b))
    : spaces();
  return { names: [...s.names], current: s.current };
});

// An app's own close button: the same as switching it off in the launcher.
ipcMain.on('rednode:app:close', (event) => {
  const w = windowFor(event.sender);
  if (w?.app.debugger) {
    closeApp(w.app.manifest.id);
    return;
  }
  if (!w || w.app.pinned || w.app.built || !apps.has(w.app.manifest.id)) return;
  setPackageOpen(w.app.manifest.id, false);
});

// ---------- the kernel MCP server ----------

// The external switch (Claude Code on the PC) and packages granted "mcp" each keep the server running.
// Packages get their own token, made each run, so the switch can stay off for them.
const packageTokens = new Map(); // package id -> token
function mcpConfig() {
  const external = mcpArg ? mcpArg !== 'off' : app.isPackaged ? !!settings.mcp?.enabled : true;
  const internal = new Set(
    [...packageTokens].filter(([id]) => isGranted(id, 'mcp') && apps.has(id)).map(([, token]) => token),
  );
  return {
    enabled: external || internal.size > 0,
    external,
    port: Number(arg('mcp-port')) || Number(settings.mcp?.port) || MCP_PORT,
    token: settings.mcp?.token,
    internal,
  };
}

// A grant the player gives in the Mod Manager: a permission, or "call:<target>.<function>"
// for one of the manifest's "calls" (#22).
const asksFor = (m, name) => (name.startsWith('call:') ? m.calls.includes(name.slice(5)) : m.permissions.includes(name));
function isGranted(id, permission) {
  const entry = apps.get(id);
  return !!entry && asksFor(entry.manifest, permission) && !!settings.apps[id]?.granted?.includes(permission);
}

// ---------- what a package may use: its data folder, its secrets, the kernel's tools ----------

/** A folder of the package's own, outside the apps folder, that survives updates. */
function dataDirOf(id) {
  const dir = path.join(app.getPath('userData'), 'packages', id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Secrets, such as an API key, encrypted with the Windows account's key (safeStorage)
// and kept per package: a package reads only its own.
function readSecrets() {
  return readJson('secrets.json', {});
}
function secret(id, op, name, value) {
  if (op === 'shared' || op === 'askShared') return sharedKey(id, op, name, value);
  if (typeof name !== 'string' || !/^[\w.-]{1,64}$/.test(name)) throw new Error('A secret name is 1 to 64 letters, digits, _ . or -');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Encryption is not available on this PC');
  const all = readSecrets();
  const mine = all[id] ?? {};
  if (op === 'get') {
    if (!mine[name]) return null;
    try {
      return safeStorage.decryptString(Buffer.from(mine[name], 'base64'));
    } catch {
      // Saved under another Windows account or REDnode data folder: it counts as unset,
      // so the package asks for it again instead of failing.
      log(`[${id}] The secret ${name} could not be decrypted; it counts as unset`);
      return null;
    }
  }
  if (op === 'set') {
    if (typeof value !== 'string') throw new Error('A secret is a string');
    mine[name] = safeStorage.encryptString(value).toString('base64');
  } else if (op === 'delete') {
    delete mine[name];
  } else {
    throw new Error(`Unknown secret operation ${op}`);
  }
  all[id] = mine;
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(dataFile('secrets.json'), JSON.stringify(all, null, 2));
  return null;
}

// ---------- shared keys for packages (#23, K3) ----------
//
// secrets.shared(service) reads one of the player's shared keys (K1's store) once the manifest
// lists "keys:<service>" and the player allowed it: null until then, or while it is not set.
// secrets.askShared(service, { reason, offer }) answers at once when it can; otherwise REDnode's
// own Key request window (packages/overlay/keyask) asks the player: allow the package, paste a
// missing key, or move the key the package offers (one it kept in its own secrets) into the
// store. The package never sees the window's box; it gets the key only once allowed.

const ASK_MS = 10 * 60 * 1000;
const keyAsks = []; // waiting requests, the first one shown
let nextAid = 1;

function keysPermissionOf(id, service) {
  const entry = apps.get(id);
  if (typeof service !== 'string' || !KEYS_PERMISSION.test(`keys:${service}`)) {
    throw new Error('A key\'s service id is lowercase letters, digits and dashes, such as "anthropic"');
  }
  const permission = `keys:${service}`;
  if (!entry?.manifest.permissions.includes(permission)) {
    throw new Error(`This package does not ask for "${permission}" in its rednode-app.json`);
  }
  return { entry, permission };
}

async function sharedKey(id, op, service, options) {
  const { entry, permission } = keysPermissionOf(id, service);
  const k = await sharedKeys();
  const read = () => k.promises.getKey(service, { tool: entry.manifest.name }).then((v) => v ?? null);
  if (op === 'shared') return isGranted(id, permission) ? read() : null;

  const o = options && typeof options === 'object' ? options : {};
  const offer = typeof o.offer === 'string' && o.offer.trim() ? o.offer.trim() : null;
  if (offer && k.checkKey(service, offer)) throw new Error(`The offered key does not look right: ${k.checkKey(service, offer)}`);
  const has = await k.promises.hasKey(service);
  // replace: a new key for a saved one, asked for even when the package may read it (0.65.2).
  const replace = o.replace === true && has;
  if (isGranted(id, permission) && has && !replace) return read();
  const saved = has ? (await k.promises.keyInfo(service)).last4 ?? null : null;
  // One request per package and service: a second ask waits for the same answer.
  const same = keyAsks.find((a) => a.id === id && a.service === service);
  if (same) return new Promise((resolve) => same.also.push(resolve));
  return new Promise((resolve) => {
    const a = {
      aid: nextAid++, id, name: entry.manifest.name, service, serviceName: serviceName(service),
      reason: typeof o.reason === 'string' ? o.reason.slice(0, 300) : '',
      offer: replace ? null : offer, needsKey: !has || replace, replace, saved, granted: isGranted(id, permission), resolve, also: [],
    };
    a.timer = setTimeout(() => finishAsk(a, null, 'no answer in 10 minutes'), ASK_MS);
    keyAsks.push(a);
    log(`Keys: ${a.name} asks for the ${service} key${replace ? ' (to replace the saved one)' : a.needsKey ? ' (not set)' : ''}${a.offer ? ', offering its own' : ''}`);
    showKeyAsk();
  });
}

// What the Key request window shows: never a key, only the last 4 characters of an offer.
function keyAskView(a) {
  if (!a) return null;
  return {
    aid: a.aid, package: a.name, service: a.service, serviceName: a.serviceName, reason: a.reason,
    needsKey: a.needsKey, replace: !!a.replace, saved: a.saved, granted: a.granted, offer: a.offer ? { last4: a.offer.slice(-4) } : null,
    prefix: { anthropic: 'sk-ant-', openai: 'sk-' }[a.service] ?? null, waiting: keyAsks.length - 1,
  };
}

function showKeyAsk() {
  const entry = apps.get('keyask');
  if (!entry) return;
  if (keyAsks.length) {
    openApp(entry);
    const w = windowOfApp('keyask');
    if (w) toPage(w, { event: 'keyask', request: keyAskView(keyAsks[0]) });
  } else {
    closeApp('keyask');
  }
}

function finishAsk(a, key, why) {
  const i = keyAsks.indexOf(a);
  if (i < 0) return;
  keyAsks.splice(i, 1);
  clearTimeout(a.timer);
  log(`Keys: ${a.name}'s ask for the ${a.service} key: ${why}`);
  for (const r of [a.resolve, ...a.also]) r(key);
  showKeyAsk();
}

// A package that stops takes its waiting asks with it.
function dropKeyAsks(id) {
  for (const a of keyAsks.filter((x) => x.id === id)) finishAsk(a, null, 'the package stopped');
}

// The player's answer: allow (with a typed key, or "offer" to move the package's own), or deny.
async function answerKeyAsk(aid, allow, how, typed) {
  const a = keyAsks.find((x) => x.aid === aid);
  if (!a) throw new Error('That request is no longer waiting');
  if (!allow) {
    finishAsk(a, null, 'denied');
    return true;
  }
  const k = await sharedKeys();
  const key = how === 'offer' ? a.offer : typeof typed === 'string' ? typed.trim() : '';
  if (a.needsKey || how === 'offer' || key) {
    if (!key) throw new Error(`Paste your ${a.serviceName} key first`);
    const wrong = k.checkKey(a.service, key);
    if (wrong) throw new Error(wrong);
    await k.promises.setKey(a.service, key);
    log(`Keys: ${a.service} set${how === 'offer' ? ` (moved from ${a.name})` : ''}`);
  }
  const permission = `keys:${a.service}`;
  const list = new Set(settings.apps[a.id]?.granted ?? []);
  list.add(permission);
  settings.apps[a.id] = { ...settings.apps[a.id], granted: [...list] };
  writeJson('settings.json', settings);
  log(`Granted ${permission} for ${a.id}`);
  notifyLauncher();
  const value = await k.promises.getKey(a.service, { tool: a.name });
  finishAsk(a, value ?? null, how === 'offer' ? 'allowed, its key moved' : 'allowed');
  return true;
}

// ---------- Try Live from an editor (#44) ----------
//
// A tool on the player's PC, such as EDGEhack in VS Code, changes the game through the editor
// channel (editor.js) while the player plays: TweakDB changes kept in an undo journal of its own
// ("editor:<name>", as a package's), V's quickhack list refreshed, an item given. The first change
// from a tool waits for the player's Allow in REDnode's Editor request window; Allow and Deny last
// until the host restarts. A tool's calls to a package's service (#48) are allowed per tool and
// package, and its archive swaps on their own, apart from its Try Live changes.

// A request stays in the Editor request window for 15 minutes (0.105.3), but a tool's HTTP call is
// answered after 280 s with no answer (408), since Node's fetch gives up on a call whose headers
// have not come in 300 s. An Allow given later is kept, so the tool's next call goes through.
const EDITOR_ASK_MS = 15 * 60 * 1000;
const EDITOR_REPLY_MS = Number(process.env.REDNODE_EDITOR_REPLY_MS) || 280 * 1000; // the variable is for checks
const editorAsks = []; // waiting requests, the first one shown
const editorAnswers = new Map(); // editorKey -> true (allowed) or false (denied), this run
let nextEditorAid = 1;

// What an Allow covers: a tool's Try Live changes, its calls to one package's service, or its
// archive swaps (ARCHIVES in the package's place; no package id has a "#").
const ARCHIVES = '#archives';
const editorKey = (editor, pkg) => (pkg ? `${editor}\n${pkg}` : editor);

function editorAskView(a) {
  if (!a) return null;
  const pkg = a.package === ARCHIVES ? { archives: true } : a.package ? { package: a.package, packageName: apps.get(a.package)?.manifest.name ?? a.package } : {};
  return { aid: a.aid, editor: a.editor, label: a.label, ...pkg, waiting: editorAsks.length - 1 };
}

function showEditorAsk() {
  const entry = apps.get('editorask');
  if (!entry) return;
  if (editorAsks.length) {
    openApp(entry);
    const w = windowOfApp('editorask');
    if (w) toPage(w, { event: 'editorask', request: editorAskView(editorAsks[0]) });
  } else {
    closeApp('editorask');
  }
}

// keep: false for a request answered by a test session that lets tools call mods (0.105.3): the
// call goes through, but no Allow is kept past the session.
function finishEditorAsk(a, allowed, why, keep = true) {
  const i = editorAsks.indexOf(a);
  if (i < 0) return;
  editorAsks.splice(i, 1);
  clearTimeout(a.timer);
  if (allowed !== null && keep) editorAnswers.set(editorKey(a.editor, a.package), allowed);
  log(`Editor: ${a.editor}'s request to ${a.package === ARCHIVES ? 'swap archives' : a.package ? `call ${a.package}` : 'change the game'}: ${why}`);
  for (const w of a.waiting) {
    clearTimeout(w.timer);
    w.resolve(allowed);
  }
  a.waiting.length = 0;
  showEditorAsk();
}

// One call waiting on a request: answered by the player, or with null after EDITOR_REPLY_MS while
// the request stays up.
function waitOnEditorAsk(a) {
  return new Promise((resolve) => {
    const w = { resolve };
    w.timer = setTimeout(() => {
      const i = a.waiting.indexOf(w);
      if (i >= 0) a.waiting.splice(i, 1);
      resolve(null);
    }, EDITOR_REPLY_MS);
    a.waiting.push(w);
  });
}

/**
 * Resolves true once the player allowed the editor, false if denied, null with no answer in time.
 * With a package (#48): the editor's calls to that package's service, asked and kept on their own.
 */
function editorAllowed(editor, label, pkg = null) {
  const key = editorKey(editor, pkg);
  if (editorAnswers.has(key)) return Promise.resolve(editorAnswers.get(key));
  const same = editorAsks.find((a) => editorKey(a.editor, a.package) === key);
  if (same) return waitOnEditorAsk(same);
  const a = { aid: nextEditorAid++, editor, label, package: pkg, waiting: [], until: Date.now() + EDITOR_ASK_MS };
  a.timer = setTimeout(() => finishEditorAsk(a, null, `no answer in ${EDITOR_ASK_MS / 60000} minutes`), EDITOR_ASK_MS);
  editorAsks.push(a);
  log(`Editor: ${editor} asks to ${pkg === ARCHIVES ? 'swap archives' : pkg ? `call ${pkg}'s service` : 'change the game'}${label ? ` (${label})` : ''}`);
  showEditorAsk();
  return waitOnEditorAsk(a);
}

/**
 * What a tool is told when its call was not allowed: [status, body]. A Deny is 403 with answered
 * true; no answer yet is 408 with answered false, and waiting while the request is still up.
 */
function editorRefusal(ok, editor, pkg, denied) {
  if (ok === false) return [403, { ok: false, answered: true, reason: denied }];
  const ask = editorAsks.find((a) => editorKey(a.editor, a.package) === editorKey(editor, pkg));
  const waiting = !!ask;
  // The window's title on screen, by what the request is for (editorask/app.js).
  const title = pkg === ARCHIVES ? 'A tool asks to swap archives' : pkg ? 'A tool asks to call a mod' : 'A tool asks to change the game';
  const reason = waiting
    ? `No answer in the game yet: the request stays in REDnode's window "${title}" until ${new Date(ask.until).toLocaleTimeString()}. Call again once the player allows ${editor}`
    : `No answer in the game: nobody answered ${editor}'s request in REDnode's window "${title}". Call again to ask once more`;
  return [408, { ok: false, answered: false, waiting, reason }];
}

// POST /editor/service.call (#48): a tool on the player's PC calls a package's service, as another
// mod would, once the player allowed that tool and package. service.caller() answers
// { editor, name: "editor:<tool>" }. Answers [status, body] for editor.js.
const EDITOR_CALL_MS = 30000;
async function serviceCallFromEditor(editor, pkg, fn, args) {
  if (!services) return [503, { ok: false, reason: 'REDnode is still starting: try again in a moment' }];
  const entry = apps.get(pkg);
  if (!entry) return [404, { ok: false, reason: `No package "${pkg}" is installed` }];
  if (!entry.manifest.service) return [404, { ok: false, reason: `${entry.manifest.name} offers no service (its rednode-app.json names no "service" file)` }];
  // A test session the player allowed with "tools may call mods" covers it (0.105.3), unless the
  // player denied this tool and package themselves.
  const session = editorAnswers.get(editorKey(editor, pkg)) === false ? null : toolCallSession();
  const ok = session ? true : await editorAllowed(editor, '', pkg);
  if (ok !== true) return editorRefusal(ok, editor, pkg, `The player denied ${editor} calls to ${entry.manifest.name} for this session`);
  if (session) {
    session.toolCalls++;
    log(`Test session: ${editor} called ${pkg}.${fn} (tools may call mods in ${session.name}'s session)`);
    notifyLauncher();
  }
  const started = Date.now();
  const note = (ok, detail) => {
    if (!session) return;
    toolCalls.push({ at: started, assistant: `editor:${editor}`, kind: 'editor', tool: `${pkg}__${fn}`, pkg, fn, ok, ms: Date.now() - started, detail: `test session${detail ? ` · ${detail}` : ''}`.slice(0, 200) });
    if (toolCalls.length > 200) toolCalls.shift();
  };
  try {
    const result = await services.call({ editor, name: `editor:${editor}` }, pkg, fn, args, { timeoutMs: EDITOR_CALL_MS });
    note(true);
    return [200, { ok: true, result: result === undefined ? null : result }];
  } catch (err) {
    log(`Editor: ${editor}'s call ${pkg}.${fn} failed: ${err.message}`);
    note(false, err.message);
    return [422, { ok: false, reason: err.message }];
  }
}

// POST /editor/archives.reload: a tool on the player's PC (REDcode's Pack and Play) swaps archives
// into the running game with no MCP server, once the player allowed that tool. What cannot work is
// refused before the player is asked. Answers [status, body] for editor.js.
async function swapFromEditor(editor, files, label) {
  let names;
  try {
    names = hotFiles(null, files).map((f) => f.name);
  } catch (err) {
    return [400, { ok: false, reason: err.message }];
  }
  if (uiState.mainMenu) return [409, { ok: false, reason: 'Load a save first: REDnode swaps archives only in a loaded game' }];
  const ok = await editorAllowed(editor, label || names.join(', ').slice(0, 80), ARCHIVES);
  if (ok !== true) return editorRefusal(ok, editor, ARCHIVES, `The player denied ${editor} archive swaps for this session`);
  try {
    const r = await reloadArchives({ editor }, { files });
    const done = r.reloaded.length > 0 && r.failed.length === 0;
    return [done ? 200 : 422, { ok: done, ...(done ? {} : { reason: r.failed[0]?.why ?? 'Nothing was swapped' }), ...r }];
  } catch (err) {
    log(`Editor: ${editor}'s swap of ${names.join(', ')} failed: ${err.message}`);
    return [422, { ok: false, reason: err.message }];
  }
}

function answerEditorAsk(aid, allow) {
  const a = editorAsks.find((x) => x.aid === aid);
  if (!a) throw new Error('That request is no longer waiting');
  finishEditorAsk(a, allow, allow ? 'allowed' : 'denied');
  return true;
}

// TweakDB ids for comparing a list's values: the game answers ids ("0x..."), an editor may send
// names. An id is the name's CRC32 and its length; the bits above 40 are the game's own.
function tweakIdOf(v) {
  const s = String(v);
  if (/^0x[0-9a-f]+$/i.test(s)) return BigInt(s) & ((1n << 40n) - 1n);
  const bytes = Buffer.from(s, 'utf8');
  return (BigInt(bytes.length) << 32n) | BigInt(zlib.crc32(bytes));
}

/** The editor channel's Try Live calls; `editor` names the tool, as the player sees it. */
const tryLive = {
  /** Whether TweakDB has a record, releasing the handle the look-up makes. */
  async recordExists(path) {
    const r = await bridgeCall('tweakdb.record', { path }).catch(() => null);
    if (r && typeof r.$ref === 'number') bridgeCall('rtti.release', { refs: [r.$ref] }).catch(() => {});
    return !!r;
  },
  async ask(editor, label) {
    const ok = await editorAllowed(editor, label);
    if (ok === true) return null;
    return editorRefusal(ok, editor, null, `The player denied ${editor} for this session`);
  },
  async apply(editor, ops) {
    const owner = `editor:${editor}`;
    let applied = 0;
    for (const [index, op] of ops.entries()) {
      try {
        let ok;
        // A record made by an earlier try stays until the game closes (TweakDB cannot remove one), so
        // the same try sent again finds it there: kept as it is, its flats set again by the ops after.
        if (op.clone) ok = (await tryLive.recordExists(String(op.clone))) || (await packageCall(owner, 'tweakdb.clone', { path: String(op.clone), base: String(op.base) }));
        else if (op.create) ok = (await tryLive.recordExists(String(op.create))) || (await packageCall(owner, 'tweakdb.create', { path: String(op.create), type: String(op.type) }));
        else if (op.set) ok = await packageCall(owner, 'tweakdb.set', { path: String(op.set), value: op.value, ...(op.type ? { type: String(op.type) } : {}) });
        else if (op.append) {
          const flat = await bridgeCall('tweakdb.get', { path: String(op.append) });
          if (!flat || !Array.isArray(flat.value)) throw new Error(`${op.append} is not a list flat`);
          const have = new Set(flat.value.map((v) => tweakIdOf(v)));
          const more = (Array.isArray(op.values) ? op.values : []).filter((v) => !have.has(tweakIdOf(v)));
          ok = more.length ? await packageCall(owner, 'tweakdb.set', { path: String(op.append), value: [...flat.value, ...more], type: flat.type }) : true;
        } else throw new Error('An op is { clone, base }, { create, type }, { set, value, type? } or { append, values }');
        if (ok !== true) throw new Error('TweakXL refused it');
        applied += 1;
      } catch (err) {
        log(`Editor: ${editor}'s TweakDB op ${index + 1} failed: ${err.message}`);
        return { ok: false, applied, failed: { index, reason: err.message } };
      }
    }
    log(`Editor: ${editor} applied ${applied} TweakDB op(s)`);
    return { ok: true, applied };
  },
  async reset(editor) {
    const owner = `editor:${editor}`;
    undoTweaks(owner, `${editor} reset it`);
    const done = await undoing.get(owner);
    return { ok: true, restored: done?.restored ?? 0 };
  },
  /** Every editor's changes put back: the host is stopping. */
  resetAll(why) {
    for (const id of [...tweakJournal.keys()]) if (id.startsWith('editor:')) undoTweaks(id, why);
  },
  async withPlayer(fn) {
    const refs = [];
    const call = async (params) => {
      const r = await bridgeCall('rtti.call', params);
      if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
      return r;
    };
    try {
      const v = await call({ fn: 'GetPlayer', args: [{}] });
      if (!v?.$ref) throw new Error('No player: load a save first');
      return await fn(call, v);
    } finally {
      if (refs.length) bridgeCall('rtti.release', { refs }).catch(() => {});
    }
  },
  async refreshQuickhacks() {
    return tryLive.withPlayer(async (call, v) => {
      await call({ class: 'PlayerPuppet', fn: 'ChacheQuickHackListCleanup', args: [{ $ref: v.$ref }] });
      return { ok: true };
    });
  },
  async give(editor, item, count) {
    if (!(await tryLive.recordExists(item))) throw new Error(`No record "${item}" in TweakDB`);
    return tryLive.withPlayer(async (call, v) => {
      const shop = await call({ class: 'GameInstance', fn: 'GetTransactionSystem', args: [{}] });
      const ok = await call({ self: { $ref: shop.$ref }, fn: 'GiveItemByTDBID', args: [{ $ref: v.$ref }, item, count] });
      if (ok !== true) throw new Error(`The game did not give "${item}"`);
      log(`Editor: ${editor} gave V ${count} x ${item}`);
      return { ok: true };
    });
  },
};

function fromEditorAsk(event) {
  const w = windowFor(event.sender);
  if (w?.app.manifest.id !== 'editorask' || !w.app.builtin) throw new Error("Only REDnode's Editor request window answers editor requests");
}

// ---------- Test sessions (#57 step 2, docs/game-tests.md) ----------
//
// REDnode's tools that change the game carry Claude Code's ask flag, so the player answers in
// VS Code before every call. For a test an assistant runs, the player can allow a test session
// instead, once and in the game: for that assistant's token only, for at most 60 minutes. While
// it runs, the MCP tool test_call runs those same tools by name without asking; the tools
// themselves still ask. The check is REDnode's own (Claude Code keeps a tool's ask flag from its
// first tool list, the step 2 spike), so an end counts from the next call. A session ends with
// End in the launcher, at its time, when the assistant's sign-in is revoked, when the game's link
// drops, and with the host.

const TEST_MAX_MINUTES = 60; // what an assistant may ask for
const TEST_PLAYER_MAX_MINUTES = 480; // what the player may set in the Test session window
const TEST_ASK_MS = 2 * 60 * 1000;
const TEST_DENY_MS = 5 * 60 * 1000;
const testSessions = new Map(); // token -> { sid, name, client, why, started, ends, calls, timer, boxes, tools, toolCalls, agentSince }
// The boxes the player may tick in the Test session window (0.106.0), all off at every request.
// look, mods, code, saves and agent open REDnode's own windows to window_input (windowNeed and
// each page's data-rn-guard); tools lets tools on this PC call mods (0.105.3's switch).
const TEST_BOXES = ['look', 'mods', 'code', 'saves', 'agent', 'tools'];
const TEST_AGENT_CAP_USD = 2;
const testAsks = []; // waiting requests, the first one shown
const testDenied = new Map(); // token -> until (ms): a Deny holds new asks off for 5 minutes
let nextTestId = 1;

function testSessionView(s) {
  return { id: s.sid, assistant: s.name, why: s.why, started: s.started, ends: s.ends, leftMs: Math.max(0, s.ends - Date.now()), calls: s.calls, boxes: [...s.boxes], tools: s.tools, toolCalls: s.toolCalls, ...(s.boxes.has('agent') ? { agentCapUSD: TEST_AGENT_CAP_USD } : {}) };
}

/**
 * A running test session the player allowed with "Also let tools on this PC call mods while this
 * runs" (0.105.3), or null: it lets the editor channel's service calls through with no Editor
 * request. Only service calls; a tool's Try Live changes and archive swaps keep their own Allow.
 */
function toolCallSession() {
  const now = Date.now();
  for (const s of testSessions.values()) if (s.tools && s.ends > now) return s;
  return null;
}

function testAskView(a) {
  if (!a) return null;
  return { aid: a.aid, assistant: a.name, minutes: a.minutes, maxMinutes: TEST_PLAYER_MAX_MINUTES, why: a.why, waiting: testAsks.length - 1, boxes: TEST_BOXES, agentCapUSD: TEST_AGENT_CAP_USD };
}

let modeBeforeTestAsk = null; // the overlay's mode when the first waiting request showed
function showTestAsk(answered = false) {
  const entry = apps.get('testask');
  if (!entry) return;
  if (testAsks.length) {
    if (modeBeforeTestAsk === null) modeBeforeTestAsk = mode;
    openApp(entry);
    const w = windowOfApp('testask');
    if (w) toPage(w, { event: 'testask', request: testAskView(testAsks[0]) });
  } else {
    closeApp('testask');
    // Answered in the window: the mode from before it showed. The player pressed F10 to reach its
    // buttons, and closing it again would cycle on to hidden. Only after an answer given in
    // interactive mode: a request left to time out, or a mode the player changed since, stays as
    // the player has it.
    const back = modeBeforeTestAsk;
    modeBeforeTestAsk = null;
    if (!answered || !back || !connected || mode !== 'interactive') return;
    if (pauseHide) {
      // The pause menu is still open: hidden again, and its close gives back its own mode.
      log(`Test session: the overlay hidden again after the answer (the pause menu is open; it gives ${pauseHide.from} back)`);
      hideUnderPause();
      return;
    }
    if (mode !== back) {
      log(`Test session: the overlay back to ${back} after the answer (it was ${mode})`);
      sendJson({ cmd: 'overlay.mode', mode: back });
    }
  }
}

function endTestSession(token, why) {
  const s = testSessions.get(token);
  if (!s) return false;
  clearTimeout(s.timer);
  testSessions.delete(token);
  // A play under way, or the game's menu cursor held by this session's last play, ends with it.
  if (inputPlay?.token === token || pointHeldBy === token) bridgeCall('input.stop', {}).catch(() => {});
  if (pointHeldBy === token) pointHeldBy = undefined;
  log(`Test session: ${s.name}'s session ended (${why}) after ${Math.round((Date.now() - s.started) / 60000)} min and ${s.calls} call${s.calls === 1 ? '' : 's'}`);
  notifyLauncher();
  return true;
}

function finishTestAsk(a, allowed, why, minutes = a.minutes, boxes = []) {
  const i = testAsks.indexOf(a);
  if (i < 0) return;
  testAsks.splice(i, 1);
  clearTimeout(a.timer);
  log(`Test session: ${a.name}'s request for ${a.minutes} min: ${why}${allowed === true && minutes !== a.minutes ? ` for ${minutes} min, set by the player` : ''}${allowed === true ? `, boxes: ${boxes.length ? boxes.join(', ') : 'none'}` : ''}`);
  let answer;
  if (allowed === true) {
    endTestSession(a.token, 'replaced');
    const started = Date.now();
    const set = new Set(boxes);
    const s = { sid: nextTestId++, name: a.name, client: a.client, why: a.why, started, ends: started + minutes * 60000, calls: 0, boxes: set, tools: set.has('tools'), toolCalls: 0, agentSpent: 0 };
    // Found by the session itself at its end, since a renewed sign-in moves it to a new token.
    s.timer = setTimeout(() => {
      for (const [k, x] of testSessions) if (x === s) endTestSession(k, 'its time is up');
    }, minutes * 60000);
    testSessions.set(a.token, s);
    notifyLauncher();
    answer = { allowed: true, session: testSessionView(s) };
    if (minutes !== a.minutes) {
      answer.minutes = minutes;
      answer.note = `You asked for ${a.minutes} min; the player allowed ${minutes} min.`;
    }
    answer.boxes = [...set];
    answer.note = [answer.note, testBoxesNote(set)].filter(Boolean).join(' ');
    if (s.tools) {
      answer.toolsMayCallMods = true;
      // Tools' service calls already waiting in the Editor request window go through now, with no
      // Allow kept past the session.
      for (const e of [...editorAsks]) {
        if (e.package && e.package !== ARCHIVES && editorAnswers.get(editorKey(e.editor, e.package)) !== false) finishEditorAsk(e, true, `allowed by ${a.name}'s test session`, false);
      }
    }
  } else {
    if (allowed === false) testDenied.set(a.token, Date.now() + TEST_DENY_MS);
    answer = { allowed: false, reason: allowed === false ? 'The player denied the test session' : 'No answer in the game within 2 minutes' };
  }
  for (const r of a.waiting) r(answer);
  showTestAsk(allowed === true || allowed === false);
}

/**
 * An assistant asks for a test session: shown in REDnode's Test session window in the game, and
 * answered there only. Resolves { allowed, session } or { allowed: false, reason }.
 */
function askTestSession(ctx, who, minutes, why) {
  const token = testSessionKey(ctx);
  if (!token) return Promise.resolve({ allowed: false, reason: 'This request has no token of its own' });
  const running = testSessions.get(token);
  if (running) return Promise.resolve({ allowed: true, already: true, session: testSessionView(running) });
  const denied = testDenied.get(token);
  if (denied && denied > Date.now()) {
    return Promise.resolve({ allowed: false, reason: `The player denied a test session ${Math.round((Date.now() - (denied - TEST_DENY_MS)) / 60000)} min ago; ask again after ${new Date(denied).toLocaleTimeString()}` });
  }
  const same = testAsks.find((a) => a.token === token);
  if (same) return new Promise((resolve) => same.waiting.push(resolve));
  const mins = Math.min(TEST_MAX_MINUTES, Math.max(1, Math.round(Number(minutes) || 30)));
  const reason = String(why ?? '').trim().slice(0, 300);
  return new Promise((resolve) => {
    const a = { aid: nextTestId++, token, client: ctx.client ?? null, name: who?.name ?? 'An assistant', minutes: mins, why: reason, waiting: [resolve] };
    a.timer = setTimeout(() => finishTestAsk(a, null, 'no answer in 2 minutes'), TEST_ASK_MS);
    testAsks.push(a);
    log(`Test session: ${a.name} asks for ${mins} min${reason ? ` (${reason})` : ''}`);
    showTestAsk();
  });
}

/** For an assistant package: the running test session with the agent box, or null. */
function agentTestSession(id) {
  const entry = id ? apps.get(id) : null;
  if (!entry || !(entry.manifest.provides ?? []).includes('agent')) throw new Error('agent.testSession is for the assistant package (it provides "agent")');
  const s = agentSession();
  return s ? { assistant: s.name, since: s.started, ends: s.ends, capUSD: TEST_AGENT_CAP_USD, spentUSD: Math.round(s.agentSpent * 10000) / 10000 } : null;
}
// The running sessions with the agent box. Spending on the player's key while one runs is counted
// here, in the host, so a restart of the assistant does not reset it: the assistant's own chat
// turns (agent.testSession's spent, below) and mods' agent.ask answers (the broker).
const agentSessions = () => [...testSessions.values()].filter((s) => s.boxes.has('agent') && s.ends > Date.now());
const agentSession = () => agentSessions()[0] ?? null;
function noteAgentSpend(usd) {
  const n = Number(usd);
  if (!(n > 0 && n < 1000)) return;
  for (const s of agentSessions()) s.agentSpent += n;
}
/** Why a new question is refused: a session's cap is spent. Or null. */
function agentCapSpent() {
  const s = agentSessions().find((x) => x.agentSpent >= TEST_AGENT_CAP_USD);
  return s ? `The test session's limit of $${TEST_AGENT_CAP_USD.toFixed(2)} on the player's key is spent ($${s.agentSpent.toFixed(2)}): no new questions until the session ends.` : null;
}

/** What the boxes the player ticked let the assistant do, for the answer to test_session_start. */
function testBoxesNote(set) {
  const words = {
    look: "look round REDnode's windows (open, scroll, filter, select; window_input and window_controls)",
    mods: 'change mods and settings in them',
    code: 'run code (the Console, the Mod Editor, the UI Workbench, debuggers on mods): the Console runs as the player, so what stays refused in windows is reachable through it; the player was told',
    saves: 'use the Save Manager (load, save, delete)',
    agent: `use REDagent and other assistants, up to $${TEST_AGENT_CAP_USD.toFixed(2)} of the player's key this session`,
    tools: "let tools on this PC and you call mods' tools (test_call runs a running mod's tools by name)",
  };
  const on = TEST_BOXES.filter((b) => set.has(b));
  return on.length ? `The player ticked: ${on.map((b) => words[b]).join('; ')}.` : "The player ticked no box: REDnode's own windows stay closed to window_input.";
}

function answerTestAsk(aid, allow, minutes, boxes = []) {
  const a = testAsks.find((x) => x.aid === aid);
  if (!a) throw new Error('That request is no longer waiting');
  let mins = a.minutes;
  if (allow && minutes !== undefined && minutes !== null) {
    // The player's own length, from the window's field: whole minutes, 1 to 480.
    const n = Number(minutes);
    if (!Number.isInteger(n) || n < 1 || n > TEST_PLAYER_MAX_MINUTES) throw new Error(`The length is whole minutes, 1 to ${TEST_PLAYER_MAX_MINUTES}`);
    mins = n;
  }
  // The boxes: only known names, each once; a bare true (0.105.3's switch) is the tools box.
  const list = boxes === true ? ['tools'] : Array.isArray(boxes) ? TEST_BOXES.filter((b) => boxes.includes(b)) : [];
  finishTestAsk(a, allow, allow ? 'allowed' : 'denied', mins, allow ? list : []);
  return true;
}

/** The running session of a token, its call counted, or null. */
function testSessionCall(token, tool, { modTool = false } = {}) {
  const s = token ? testSessions.get(token) : null;
  if (!s || s.ends <= Date.now()) return null;
  s.calls++;
  // A mod's tool run by test_call counts under the tools box too, beside the editor tools' calls.
  if (modTool) s.toolCalls++;
  log(`Test session: ${s.name} ran ${tool}`);
  notifyLauncher();
  return s;
}

// #57 step 3: keys, mouse moves and clicks played into the game for an assistant (MCP game_input),
// in front or not. The plugin plays them on a thread of its own (inject.cpp) and says how the play
// ended; F10 opened, or the test session's end, ends it and lets every key up.
let inputPlay = null; // { token } while one is under way
// overlay_mode (MCP): an assistant sets the overlay's mode, as F10 does, for pictures of pinned
// windows (passive) or of the launcher and windows (interactive). The plugin answers with its
// 'overlay' event; this waits for it, up to 3 s.
const OVERLAY_MODES = ['hidden', 'passive', 'interactive'];
async function setOverlayMode(who, next) {
  if (!OVERLAY_MODES.includes(next)) throw new Error(`The mode is one of ${OVERLAY_MODES.join(', ')}`);
  if (!connected) throw new Error('Not connected to the game');
  const was = mode;
  const name = who?.name ?? 'an assistant';
  if (pauseHide && next === 'hidden') {
    // Hidden while the pause menu is open: its close gives back the mode from before it.
    hideUnderPause();
    if (was === 'hidden') return { mode, was, changed: false };
  } else if (was === next) {
    return { mode, was, changed: false };
  } else {
    sendJson({ cmd: 'overlay.mode', mode: next });
  }
  // The plugin's next 'overlay' event is its answer to this change.
  let waiter;
  const said = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 3000);
    waiter = (m) => {
      clearTimeout(timer);
      resolve(m);
    };
    modeWaiters.add(waiter);
  }).finally(() => modeWaiters.delete(waiter));
  log(`Overlay: ${name} set the mode to ${next} (was ${was})${said === next ? '' : said ? `; the game went to ${said}` : '; no answer from the game'}`);
  if (said === null) throw new Error(`The game did not answer within 3 s (it says ${mode})`);
  if (said !== next) throw new Error(`The game went to ${said}, not ${next}`);
  return { mode: said, was, changed: true };
}

// Whose play holds the game's menu cursor (a point step), so their session's end lets it go.
let pointHeldBy;
async function playInput(ctx, who, { steps, closeOverlay }) {
  if (inputPlay) throw new Error('Another play is under way: wait for its answer');
  const own = (inputPlay = { token: ctx?.token ?? null });
  const reopen = mode === 'interactive' && closeOverlay === true;
  try {
    if (mode === 'interactive' && !reopen) {
      throw new Error("F10's windows are open and take the keys: ask the player to close them, or pass closeOverlay: true to close them for the play");
    }
    if (reopen) sendJson({ cmd: 'overlay.mode', mode: 'passive' });
    const started = await bridgeCall('input.play', { steps });
    log(`Input: ${who?.name ?? 'an assistant'} plays ${steps.length} step(s), ${started.events} event(s) over ${started.ms} ms`);
    // The plugin ends a play by itself: its length, the waits for a game that reads nothing, a second to settle.
    const until = Date.now() + started.ms + 30000;
    await new Promise((r) => setTimeout(r, started.ms));
    let last = null;
    let point = null;
    let trouble = null;
    while (!last && Date.now() < until) {
      const s = await bridgeCall('input.state', {}).catch((err) => void (trouble = err.message));
      if (s && s.playing !== started.play && s.last?.play === started.play) {
        last = s.last;
        point = s.point ?? null;
      }
      else if (!connected) throw new Error('The game went away during the play');
      else await new Promise((r) => setTimeout(r, 100));
    }
    if (!last) {
      bridgeCall('input.stop', {}).catch(() => {});
      throw new Error(`The play did not end in time${trouble ? ` (${trouble})` : ''}: stopped`);
    }
    const complete = last.why === 'done';
    const unread = last.posted - last.readByGame;
    // A wait at the end has no event after it, so the plugin's play ends before it: wait it out here.
    let tail = 0;
    for (let i = steps.length - 1; i >= 0 && steps[i]?.wait !== undefined; i--) tail += Math.max(0, Number(steps[i].wait) || 0);
    if (complete && tail) await new Promise((r) => setTimeout(r, Math.min(tail, 60000)));
    if (point) pointHeldBy = own.token;
    else if (steps.some((s) => s?.point !== undefined)) pointHeldBy = undefined;
    return {
      played: complete,
      ...(complete ? {} : { why: last.why }),
      events: last.events,
      done: last.done,
      ms: last.ms + (complete ? tail : 0),
      inFront: last.inFront,
      ...(unread > 0 ? { note: `The game did not read ${unread} of ${last.posted} events: it was loading, or not taking input` } : {}),
      ...(point
        ? { point: 'held: the game reads its menu cursor there until { point: false }, your session ends, or the player moves the mouse at the game. The player\'s own pointer did not move' }
        : {}),
    };
  } finally {
    if (inputPlay === own) inputPlay = null;
    if (reopen && connected && mode !== 'interactive') sendJson({ cmd: 'overlay.mode', mode: 'interactive' });
  }
}

// A recent call for the Tools Manager, marked as a test session's.
function noteTestCall(who, tool, ok, ms, detail) {
  toolCalls.push({ at: Date.now() - ms, assistant: who.name, kind: 'assistant', tool: `test_call: ${tool}`, pkg: 'rednode', fn: tool, ok, ms, detail: `test session${detail ? ` · ${detail}` : ''}`.slice(0, 200) });
  if (toolCalls.length > 200) toolCalls.shift();
}

function fromTestAsk(event) {
  const w = windowFor(event.sender);
  if (w?.app.manifest.id !== 'testask' || !w.app.builtin) throw new Error("Only REDnode's Test session window answers test session requests");
}

/** The kernel MCP server's address and a token for one package, if the player granted it. */
function mcpFor(id) {
  if (!isGranted(id, 'mcp')) {
    const entry = apps.get(id);
    throw new Error(
      entry?.manifest.permissions.includes('mcp')
        ? `Allow "${entry.manifest.name}" to use REDnode's tools in the REDnode launcher first`
        : 'This package does not ask for the "mcp" permission in its rednode-app.json',
    );
  }
  if (!packageTokens.has(id)) packageTokens.set(id, crypto.randomBytes(24).toString('base64url'));
  const c = mcpConfig();
  mcp.configure(c);
  return { url: `http://127.0.0.1:${c.port}/mcp`, headers: { Authorization: `Bearer ${packageTokens.get(id)}` } };
}

/**
 * REDbridge for one package, if the player allowed it: op "status" says whether it is
 * installed (and fails with how to get it when not); op "call" calls a method.
 */
async function bridgeFor(id, op, method, params) {
  if (!isGranted(id, 'bridge')) {
    const entry = apps.get(id);
    throw new Error(
      entry?.manifest.permissions.includes('bridge')
        ? `Allow "${entry.manifest.name}" to use REDbridge in the Mod Manager first`
        : 'This package does not ask for the "bridge" permission in its rednode-app.json',
    );
  }
  if (op === 'status') {
    const s = redbridge.status();
    if (!s.found) throw new Error(NOT_INSTALLED);
    return { version: s.version, source: s.source, running: s.running };
  }
  // The first call of a session also asks GitHub whether a newer REDbridge is out; the
  // Mod Manager then offers Update REDbridge. Never automatic.
  if (!bridgeLatest) latestBridge().catch((err) => log(`REDbridge: could not ask GitHub for a newer release: ${err.message}`));
  return redbridge.call(String(method), params ?? {});
}

ipcMain.handle('rednode:pkg:bridge', (event, op, method, params) => bridgeFor(packageOf(event), op, method, params));
ipcMain.handle('rednode:pkg:solo', (event, on) => setSolo(packageOf(event), !!on));
ipcMain.handle('rednode:pkg:mouse', (event, on) => takeMouseFor(packageOf(event), !!on));
ipcMain.handle('rednode:pkg:immersive', (event, on) => immersiveFor(packageOf(event), !!on));
ipcMain.handle('rednode:pkg:toggle', (event, on) => toggleFor(packageOf(event), typeof on === 'boolean' ? on : undefined));
ipcMain.handle('rednode:pkg:hidePins', (event, on) => hidePinsFor(packageOf(event), !!on));
// The launcher's End solo button.
ipcMain.handle('rednode:host:end-solo', (event) => {
  fromLauncher(event);
  endSolo('the player ended it');
  return true;
});
// The launcher's End stream button (N2d).
ipcMain.handle('rednode:host:end-stream', async (event) => {
  fromLauncher(event);
  await streamGone(streamHolder, 'the player ended it');
  return true;
});
ipcMain.handle('rednode:pkg:requires', (event) => requirementsOf(packageOf(event)));

// The package a page belongs to: its app, or the mod that built it.
function packageOf(event) {
  const w = windowFor(event.sender);
  if (!w) throw new Error('Unknown window');
  return w.app.built ? built.get(w.app.built)?.modId : w.app.manifest.id;
}

ipcMain.handle('rednode:pkg:secret', (event, op, name, value) => secret(packageOf(event), op, name, value));

// ---------- agent: packages asking the AI assistant (REDagent C5) ----------
//
// A package that asks for the "agent" permission, once the player allows it, can
// ask questions with agent.ask in the rednode package. The host passes each one to
// the package that "provides": ["agent"] and serves (REDagent), and streams its
// answer back to the asker. The provider decides the model, the tools and the
// spending limits.
//   asker -> host:    { op: 'ask', aid, prompt, context, tools?, model? } or { op: 'cancel', aid }
//   host -> asker:    { event: 'agent', aid, type: 'text' | 'done' | 'error', text, cost, error }
//   provider -> host: { op: 'serve' } once, then { op: 'reply', rid, type, text, cost, error }
//   host -> provider: { event: 'agent-request', rid, from: { id, name }, prompt, context, tools, model? }
//                     and { event: 'agent-cancel', rid }

let agentProvider = null; // the package id that serves questions
// #54: a question's limits, refused rather than cut (the rednode package checks the same first).
const AGENT_PROMPT_LIMIT = 20000;
const AGENT_CONTEXT_LIMIT = 65536;

function agentAskRefusal(msg) {
  const prompt = msg.prompt;
  if (typeof prompt !== 'string' || !prompt.trim()) return 'agent.ask needs a question.';
  if (prompt.length > AGENT_PROMPT_LIMIT) return `The question is ${prompt.length} characters; agent.ask takes at most ${AGENT_PROMPT_LIMIT}. Put the data in context.`;
  if (msg.tools !== undefined && typeof msg.tools !== 'boolean') return "agent.ask's tools must be true or false.";
  if (msg.model !== undefined && (typeof msg.model !== 'string' || !/^[a-z0-9-]{1,32}$/.test(msg.model))) {
    return 'agent.ask\'s model must be a model family, such as "sonnet", "opus" or "haiku".';
  }
  if (msg.context !== undefined) {
    let json;
    try {
      json = JSON.stringify(msg.context);
    } catch (err) {
      return `agent.ask's context cannot be sent as JSON: ${err.message}`;
    }
    if (json !== undefined && json.length > AGENT_CONTEXT_LIMIT) {
      return `The context is ${json.length} characters of JSON; agent.ask takes at most ${AGENT_CONTEXT_LIMIT}. Send less, such as only the recent posts.`;
    }
  }
  return null;
}
let nextAgentAsk = 1;
const agentAsks = new Map(); // rid -> { from, aid, send, at }

function onAgent(id, msg, send) {
  const entry = apps.get(id);
  switch (msg?.op) {
    case 'serve':
      if (entry?.manifest.provides.includes('agent')) {
        agentProvider = id;
        log(`${id} answers agent questions`);
      } else {
        log(`${id} tried to answer agent questions, but its manifest does not say "provides": ["agent"]`);
      }
      return;
    case 'ask': {
      const fail = (error) => send({ event: 'agent', aid: msg.aid, type: 'error', error });
      if (!entry?.manifest.permissions.includes('agent')) {
        fail(`"${id}" must ask for the agent permission: "permissions": ["agent"] in its rednode-app.json`);
      } else if (!isGranted(id, 'agent')) {
        fail('The player has not allowed this package to ask the assistant yet. They can allow it in the launcher or the Mod Manager.');
      } else if (!agentProvider || !mods.isEnabled(agentProvider)) {
        fail('No assistant is running. Install REDagent and switch it on.');
      } else if (agentAskRefusal(msg)) {
        fail(agentAskRefusal(msg));
      } else if (agentCapSpent()) {
        fail(agentCapSpent());
      } else {
        const rid = nextAgentAsk++;
        agentAsks.set(rid, { from: id, aid: msg.aid, send, at: Date.now() });
        mods.toMod(agentProvider, {
          event: 'agent-request',
          rid,
          from: { id, name: entry.manifest.name },
          prompt: msg.prompt,
          context: msg.context,
          tools: msg.tools !== false,
          ...(msg.model !== undefined ? { model: msg.model } : {}),
        });
      }
      return;
    }
    case 'cancel':
      for (const [rid, a] of agentAsks) {
        if (a.from === id && a.aid === msg.aid && agentProvider) mods.toMod(agentProvider, { event: 'agent-cancel', rid });
      }
      return;
    case 'reply': {
      if (id !== agentProvider) return;
      const a = agentAsks.get(msg.rid);
      if (!a) return;
      a.send({ event: 'agent', aid: a.aid, type: msg.type, text: msg.text, cost: msg.cost, error: msg.error });
      if (msg.type === 'done') noteAgentSpend(msg.cost);
      if (msg.type !== 'text') agentAsks.delete(msg.rid);
      return;
    }
    default:
      return;
  }
}

// A question the provider never finished (it stopped or crashed) fails after 5 minutes.
setInterval(() => {
  for (const [rid, a] of agentAsks) {
    if (Date.now() - a.at < 5 * 60 * 1000) continue;
    agentAsks.delete(rid);
    a.send({ event: 'agent', aid: a.aid, type: 'error', error: 'The assistant did not answer within 5 minutes.' });
  }
}, 30000);

// From overlay pages: the same messages, answered to the asking window.
ipcMain.on('rednode:agent', (event, msg) => {
  let id;
  try {
    id = packageOf(event);
  } catch {
    return;
  }
  const w = windowFor(event.sender);
  onAgent(id, msg, (m) => {
    if (w && !w.win.isDestroyed()) toPage(w, m);
  });
});

// ---------- services: packages calling each other (SV1, docs/services.md) ----------
//
// From a package's Node mod (through mods.js) or its pages (rednode:service):
//   { op: 'connect', provider }                    -> { id, name, version, functions }
//   { op: 'call', provider, fn, args, cid, timeoutMs } -> the result
//   { op: 'cancel', cid }                           a caller's AbortSignal fired
//   { op: 'emit', name, data }                      a provider's event (Node mods only)
// The router lives in services.js; this ties it to packages.

const callsByCid = new Map(); // `${caller}:${cid}` -> the router's sid, so a caller can cancel

// The JSDoc reader (SV2): the rednode package's describe.js, an ES module, loaded at start.
let describer = null;
const describerReady = import(require('node:url').pathToFileURL(path.join(SDK_DIR, 'describe.js')).href).then(
  (m) => (describer = m),
  (err) => log(`Service descriptions are off: ${err.message}`),
);

// A service's description: service.json beside the manifest when the author wrote one
// (a bundled or TypeScript package, whose built file has lost its comments), else the
// JSDoc in the service file itself.
function describeService(id, functions) {
  const entry = apps.get(id);
  if (!entry?.manifest.service || !describer) return null;
  const json = path.join(entry.dir, 'service.json');
  if (fs.existsSync(json)) {
    const d = JSON.parse(fs.readFileSync(json, 'utf8'));
    if (d?.format !== 1 || typeof d.functions !== 'object') throw new Error('service.json is not format 1 (make it with rednode describe)');
    const warnings = functions.filter((f) => !d.functions[f]).map((f) => `${f} is not in service.json; its calls are not checked`);
    return { ...d, warnings };
  }
  return describer.describeSource(fs.readFileSync(path.join(entry.dir, entry.manifest.service), 'utf8'), functions);
}

// ---------- roles (#20): a service found by what it does, not by its id ----------
//
// A package that says "provides": ["voice"] answers use("voice") with its service file.
// When more than one installed package provides a role, the one the player chose in the
// Mod Manager answers (settings.roles); with no choice, the only one switched on. Else
// use() is refused with their names: a provider may spend the player's money (an AI
// voice service), so the host does not guess.

function providersOf(role) {
  return [...apps.values()].filter((e) => !e.pinned && e.manifest.provides.includes(role));
}

// The package that answers a role now, or throws why none does.
function providerOf(role, callerId) {
  if (role === 'agent') throw new Error('The agent role is reached with agent.ask');
  if (!ROLE_NAME.test(role)) throw new Error('use needs a role name, such as "voice"');
  const all = providersOf(role).filter((e) => e.manifest.id !== callerId);
  if (!all.length) throw new Error(`No installed package provides "${role}"`);
  const chosen = settings.roles?.[role];
  if (chosen && all.some((e) => e.manifest.id === chosen)) return chosen;
  if (all.length === 1) return all[0].manifest.id;
  const on = all.filter((e) => isEnabled(e));
  if (on.length === 1) return on[0].manifest.id;
  const names = all.map((e) => e.manifest.name).sort();
  throw new Error(`${names.slice(0, -1).join(', ')} and ${names.at(-1)} all provide "${role}": choose one in the Mod Manager`);
}

// #58: every package that provides a role, switched on or not, without the caller: for a
// package that draws something for each (EDGEbuilder's Tools), rather than calling one.
function providerList(role, callerId) {
  if (role === 'agent') throw new Error('The agent role is reached with agent.ask');
  if (!ROLE_NAME.test(role)) throw new Error('providers needs a role name, such as "voice"');
  const ready = new Set((services?.providers() ?? []).map((p) => p.id));
  return providersOf(role)
    .filter((e) => e.manifest.id !== callerId)
    .map((e) => ({
      id: e.manifest.id,
      name: e.manifest.name ?? e.manifest.id,
      version: e.manifest.version ?? null,
      dir: e.dir,
      enabled: isEnabled(e),
      running: ready.has(e.manifest.id),
      manifest: manifestAsRead(e),
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)) || a.id.localeCompare(b.id));
}

// A package's rednode-app.json as written, with fields REDnode does not know (a role's own block,
// such as EDGEbuilder's edgebuilderTool); the checked manifest keeps only REDnode's own.
function manifestAsRead(entry) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(entry.dir, 'rednode-app.json'), 'utf8'));
    if (m && typeof m === 'object' && m.id === entry.manifest.id) return m;
  } catch {
    // changed or removed since it was read: the checked copy below
  }
  return JSON.parse(JSON.stringify(entry.manifest));
}

// #58: packages that asked to hear when a role's providers change: role -> Map(package id -> the
// list last sent, as JSON). Checked each second while anyone watches; a package that stops is
// dropped (it asks again when it starts).
const providerWatchers = new Map();
function watchProviders(id, role) {
  const list = providerList(role, id);
  const forRole = providerWatchers.get(role) ?? new Map();
  forRole.set(id, JSON.stringify(list));
  providerWatchers.set(role, forRole);
  return list;
}
setInterval(() => {
  for (const [role, forRole] of providerWatchers) {
    for (const [id, last] of forRole) {
      if (!apps.has(id) || !packageRunning(id)) {
        forRole.delete(id);
        continue;
      }
      let list;
      try {
        list = providerList(role, id);
      } catch {
        continue;
      }
      const now = JSON.stringify(list);
      if (now === last) continue;
      forRole.set(id, now);
      const message = { event: 'service', provider: '$providers', name: role, data: list };
      mods.toMod(id, message);
      for (const w of windowsOfPackage(id)) toPage(w, message);
    }
    if (!forRole.size) providerWatchers.delete(role);
  }
}, 1000);

// What the Mod Manager shows of a package's roles: who else provides each, and whether
// this package is the one that answers.
function rolesOf(m) {
  return m.provides
    .filter((role) => role !== 'agent')
    .map((role) => {
      let answers = null;
      try {
        answers = providerOf(role);
      } catch {
        // several and no choice, or none
      }
      const others = providersOf(role).filter((e) => e.manifest.id !== m.id).map((e) => e.manifest.name);
      return { role, others, answers: answers === m.id, chosen: settings.roles?.[role] === m.id };
    });
}

ipcMain.handle('rednode:apps:role', (event, role, id) => {
  fromLauncher(event);
  // Who answers agent.ask hears every mod's question and context: the player's choice alone.
  assistRefusal(event, role === 'agent' ? 'player' : 'mods', `choose who answers "${role}"`);
  if (!providersOf(role).some((e) => e.manifest.id === id)) throw new Error(`${id} does not provide "${role}"`);
  settings.roles = { ...settings.roles, [role]: id };
  writeJson('settings.json', settings);
  log(`Roles: ${id} answers "${role}" from now on (packages that called use("${role}") before keep theirs until they restart)`);
  return appList();
});

function onService(id, msg, fromPage = false) {
  const entry = apps.get(id);
  if (!entry) throw new Error('Unknown package');
  const caller = { id, name: entry.manifest.name };
  switch (msg?.op) {
    case 'connect':
      return services.connect(id, String(msg.provider ?? ''), { fromPage });
    case 'use': {
      const role = String(msg.role ?? '');
      return services.connect(id, providerOf(role, id)).then((info) => ({ ...info, role }));
    }
    case 'providers': {
      const role = String(msg.role ?? '');
      return msg.watch ? watchProviders(id, role) : providerList(role, id);
    }
    case 'call': {
      const key = `${id}:${msg.cid}`;
      return services
        .call(caller, String(msg.provider ?? ''), msg.fn, msg.args, {
          timeoutMs: msg.timeoutMs,
          onSid: (sid) => callsByCid.set(key, sid),
        })
        .finally(() => callsByCid.delete(key));
    }
    case 'cancel': {
      const sid = callsByCid.get(`${id}:${msg.cid}`);
      if (sid) services.cancel(sid);
      return null;
    }
    case 'emit':
      services.emit(id, msg.name, msg.data);
      return null;
    case 'describe':
      return services.describe(String(msg.provider ?? ''));
    default:
      throw new Error(`Unknown service request "${msg?.op}"`);
  }
}

// Pages call services too; only a Node mod can offer one (emit is refused here).
ipcMain.handle('rednode:service', async (event, msg) => {
  const id = packageOf(event);
  if (msg?.op === 'emit') throw new Error('Only a package\'s Node mod can send service events: emit from its service file or main');
  try {
    return await onService(id, msg, true);
  } catch (err) {
    throw new Error(err.message); // without Electron's remote-method wrapper, which cleanError strips anyway
  }
});

// ---------- the Task Manager (SV1) ----------
//
// Rates are sampled every second over the last 5 seconds, so any number of Task Manager
// windows read the same numbers: game calls and their round trip per package, and
// service calls in and out.

const RATE_SECONDS = 5;
const rateRing = []; // the last RATE_SECONDS samples: { game: { id: { calls, ms } }, svc: { id: { in, out, errors, ms } } }
setInterval(() => {
  rateRing.push({ game: Object.fromEntries(gameCounts), svc: services ? services.takeCounters() : {} });
  gameCounts.clear();
  if (rateRing.length > RATE_SECONDS) rateRing.shift();
}, 1000);

function ratesOf(id) {
  const n = rateRing.length || 1;
  let calls = 0, ms = 0, sin = 0, sout = 0, errors = 0, sms = 0;
  for (const r of rateRing) {
    calls += r.game[id]?.calls ?? 0;
    ms += r.game[id]?.ms ?? 0;
    sin += r.svc[id]?.in ?? 0;
    sout += r.svc[id]?.out ?? 0;
    errors += r.svc[id]?.errors ?? 0;
    sms += r.svc[id]?.ms ?? 0;
  }
  return {
    gameCallsPerSec: Math.round((calls / n) * 10) / 10,
    gameCallMs: calls ? Math.round((ms / calls) * 10) / 10 : null,
    serviceInPerSec: Math.round((sin / n) * 10) / 10,
    serviceOutPerSec: Math.round((sout / n) * 10) / 10,
    serviceErrors: errors,
    serviceMs: sin ? Math.round((sms / sin) * 10) / 10 : null,
  };
}

/** One row per running package: its mod (if any), its windows, its calls. */
async function taskList() {
  const metrics = app.getAppMetrics();
  const byPid = new Map(metrics.map((x) => [x.pid, x]));
  const modRows = new Map((await mods.stats(metrics)).map((r) => [r.id, r]));
  const rows = [];
  for (const entry of apps.values()) {
    const m = entry.manifest;
    if (entry.pinned || entry.prompt || entry.pins) continue; // the launcher, the Connect window, the pins' page
    const mod = modRows.get(m.id) ?? null;
    const wins = windowsOfPackage(m.id).map((w) => {
      let pid = null;
      try {
        pid = w.win.webContents.getOSProcessId();
      } catch {
        // a closing window
      }
      const x = pid && byPid.get(pid);
      return {
        key: w.app.manifest.id,
        title: w.app.manifest.name,
        cpuPercent: x ? Math.round(x.cpu.percentCPUUsage * 10) / 10 : null,
        memoryMB: x ? Math.round(x.memory.workingSetSize / 1024) : null,
      };
    });
    const running = mod?.process || wins.length;
    if (!running && !(mod && (mod.ended || mod.status === 'crashed' || mod.status === 'not-responding'))) continue;
    rows.push({
      id: m.id,
      name: m.name,
      version: m.version,
      builtin: entry.builtin,
      mod,
      windows: wins,
      service: m.service ? { functions: services.offer(m.id)?.functions ?? null } : null,
      ...ratesOf(m.id),
    });
  }
  const host = metrics.filter((x) => x.type === 'Browser' || x.type === 'GPU' || x.type === 'Utility' && !rows.some((r) => r.mod?.pid === x.pid));
  return {
    at: Date.now(),
    rows,
    total: {
      cpuPercent: Math.round(metrics.reduce((n, x) => n + (x.cpu?.percentCPUUsage ?? 0), 0) * 10) / 10,
      memoryMB: Math.round(metrics.reduce((n, x) => n + (x.memory?.workingSetSize ?? 0), 0) / 1024),
      processes: metrics.length,
      hostMB: Math.round(host.reduce((n, x) => n + (x.memory?.workingSetSize ?? 0), 0) / 1024),
    },
  };
}

ipcMain.handle('rednode:tasks:list', async (event) => {
  fromAdmin(event);
  return taskList();
});

ipcMain.handle('rednode:tasks:end', (event, id) => {
  const who = fromAdmin(event);
  const entry = apps.get(id);
  if (!entry || entry.pinned) throw new Error(`No package "${id}"`);
  if (entry.builtin) throw new Error(`${entry.manifest.name} is part of REDnode: close its window instead`);
  log(`End task: ${id}, by ${who}`);
  const ended = isMod(entry.manifest) ? mods.end(id) : false;
  services.removed(id);
  // A page app's window closes; a mod's windows close as it stops (not as the player's
  // closes, so they open again with it).
  if (entry.manifest.entry) closeApp(id);
  return ended || true;
});

ipcMain.handle('rednode:tasks:restart', (event, id) => {
  const who = fromAdmin(event);
  const entry = apps.get(id);
  if (!entry || entry.pinned) throw new Error(`No package "${id}"`);
  if (isMod(entry.manifest)) {
    if (!mods.isEnabled(id)) throw new Error(`${entry.manifest.name} is switched off: switch it on in the Mod Manager`);
    mods.restart(id, `Restarted by ${who}`);
  }
  // An open page reloads (the Mod Editor's Save runs a page app's change, with hot reload off).
  const page = windowOfApp(id);
  if (page && !page.win.isDestroyed()) page.win.webContents.reloadIgnoringCache();
  else if (entry.manifest.entry && settings.apps[id]?.open !== false) openApp(entry);
  return true;
});

// Switches a package on or off, as the launcher's switch does: the UI Workbench's Run and Stop
// of a project (UT3a). REDnode's own apps are refused. A package in a folder made a moment ago
// may not be found yet: the caller asks again.
ipcMain.handle('rednode:tasks:set-open', (event, id, open) => {
  const who = fromAdmin(event);
  const entry = apps.get(id);
  if (!entry || entry.pinned) throw new Error(`No package "${id}" yet`);
  if (entry.builtin) throw new Error(`${entry.manifest.name} is part of REDnode`);
  setPackageOpen(id, !!open);
  log(`${open ? 'Switched on' : 'Switched off'}: ${id}, by ${who}`);
  notifyLauncher();
  return { id, open: !!open, running: isMod(entry.manifest) ? mods.isEnabled(id) : !!open };
});

// A folder of the player's own under Documents\REDnode, made if needed and watched as a
// development folder (#16), so the packages in it are found, started and hot reloaded: the
// UI Workbench's projects (UT3a). The name is a single folder name.
ipcMain.handle('rednode:tasks:projects-folder', (event, name) => {
  const who = fromAdmin(event);
  const leaf = String(name ?? '').trim();
  if (!leaf || /[\\/:*?"<>|]|^\.+$/.test(leaf)) throw new Error('Give a folder name, such as "UI projects"');
  // REDNODE_DOCUMENTS stands in for Documents in the mock game's checks, which must not make
  // folders in the player's own.
  const dir = path.join(process.env.REDNODE_DOCUMENTS || app.getPath('documents'), 'REDnode', leaf);
  fs.mkdirSync(dir, { recursive: true });
  if (!devFolders().includes(dir)) {
    try {
      changeDevFolders('add', dir);
      log(`Projects folder ${dir} watched, for ${who}`);
    } catch (err) {
      if (!/already watches/.test(err.message)) throw err; // inside a folder already watched
    }
  }
  return dir;
});

// The Mod Editor's calls (ME1, docs/mod-editor.md), for admin packages: every package with its
// folder, a package's Debug switch and debuggers, and its log lines.
ipcMain.handle('rednode:tasks:packages', (event) => {
  fromAdmin(event);
  return [...apps.values()]
    .filter((e) => !e.pinned && !e.prompt && !e.pins)
    .map((e) => {
      const m = e.manifest;
      return {
        id: m.id,
        name: m.name ?? m.id,
        version: m.version ?? null,
        author: m.author ?? null,
        kind: m.kind ?? null,
        builtin: !!e.builtin,
        dev: !!e.dev,
        dir: e.builtin ? null : e.dir,
        entry: m.entry ?? null,
        main: m.main ?? null,
        service: m.service ?? null,
        enabled: isEnabled(e),
        debug: isMod(m) && mods.has(m.id) ? !!mods.info(m.id, []).debug : false,
      };
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)) || a.id.localeCompare(b.id));
});

ipcMain.handle('rednode:tasks:debug', (event, id, on) => {
  const who = fromAdmin(event);
  assistRefusal(event, strongPackage(apps.get(String(id))) ? 'player' : 'code', `debug ${id}`);
  const entry = apps.get(String(id));
  if (!entry || entry.pinned) throw new Error(`No package "${id}"`);
  if (entry.builtin) throw new Error(`${entry.manifest.name} is part of REDnode`);
  if (!isMod(entry.manifest) || !mods.has(entry.manifest.id)) throw new Error(`${entry.manifest.name} has no Node mod to debug`);
  mods.setDebug(entry.manifest.id, !!on);
  if (!on) closeApp(nodeDebuggerKey(entry.manifest.id));
  log(`Debug ${on ? 'on' : 'off'}: ${entry.manifest.id}, by ${who}`);
  notifyLauncher();
  return { id: entry.manifest.id, debug: !!on };
});

// what: 'mod' opens the Node debugger of a mod running with Debug on, 'page' Chromium's DevTools
// for its window; where: 'overlay' (in the game, default) or 'desktop'.
ipcMain.handle('rednode:tasks:inspect', (event, id, what, where) => {
  fromAdmin(event);
  assistRefusal(event, strongPackage(apps.get(String(id))) ? 'player' : 'code', `open a debugger on ${id}`);
  const entry = apps.get(String(id));
  if (!entry || entry.pinned) throw new Error(`No package "${id}"`);
  const place = where === 'desktop' ? 'desktop' : 'overlay';
  if (what === 'mod') openNodeDebugger(entry.manifest.id, place);
  else debugPackage(entry.manifest.id, place);
  return true;
});

// The newest mod log lines, of one package or all; with watch, this page gets each new line too,
// as { event: 'mod-log', entries }, as the built-in Mod log does.
ipcMain.handle('rednode:tasks:log', (event, id, watch) => {
  fromAdmin(event);
  const w = windowFor(event.sender);
  if (w && typeof watch === 'boolean') w.watchLog = watch;
  const all = mods.recentLog();
  return id ? all.filter((e) => e.id === id) : all;
});

// The channel between a package's pages and its own Node mod (channel in the rednode package).
ipcMain.on('rednode:pkg:post', (event, data) => {
  let id;
  try {
    id = packageOf(event);
  } catch {
    return;
  }
  mods?.toMod(id, { event: 'channel', data });
});
function postToPages(id, data) {
  for (const w of windows.values()) {
    const owner = w.app.built ? built.get(w.app.built)?.modId : w.app.manifest.id;
    if (owner === id) toPage(w, { event: 'channel', data });
  }
}
ipcMain.handle('rednode:pkg:mcp', (event) => mcpFor(packageOf(event)));

ipcMain.handle('rednode:apps:grant', (event, id, permission, granted) => {
  fromLauncher(event);
  assistRefusal(event, permissionNeed(permission, id), `change the permission ${permission}`);
  const entry = apps.get(id);
  if (!entry || typeof permission !== 'string' || !asksFor(entry.manifest, permission)) throw new Error(`"${id}" does not ask for ${permission}`);
  const list = new Set(settings.apps[id]?.granted ?? []);
  if (granted) list.add(permission);
  else list.delete(permission);
  settings.apps[id] = { ...settings.apps[id], granted: [...list] };
  writeJson('settings.json', settings);
  log(`${granted ? 'Granted' : 'Withdrew'} ${permission} for ${id}`);
  mcp.configure(mcpConfig());
  if (permission === 'front' && connected) {
    for (const w of windowsOfPackage(id)) sendJson({ cmd: 'window.layer', window: w.id, layer: windowLayer(w) });
    applySolo();
  }
  if (permission === 'solo' && !granted && soloOwner === id) endSolo('the player withdrew the permission');
  if (permission === 'immersive' && !granted && immersiveOwner === id) endImmersive('the player withdrew the permission');
  if (permission === 'stream' && !granted && streamHolder === id) streamGone(id, 'the player withdrew the permission');
  return appList();
});

// The command that adds this server to Claude Code, for every project on this PC.
function mcpCommand() {
  const c = mcpConfig();
  return `claude mcp add --transport http --scope user rednode http://127.0.0.1:${c.port}/mcp --header "Authorization: Bearer ${c.token}"`;
}

// ---------- pictures of the game ----------

// The plugin copies the game's frame on the GPU and sends it back scaled down,
// as BGRA in base64: {"event":"capture","capture":id,...}.
let nextCapture = 1;
const captures = new Map(); // id -> { resolve, reject, timer }

/** A picture of the game: { image (nativeImage), width, height, sourceWidth, sourceHeight, hdr }. */
function captureGame({ overlay = false, maxWidth = 1280 } = {}) {
  if (!connected) return Promise.reject(new Error('The game is not linked to REDnode.'));
  const id = nextCapture++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      captures.delete(id);
      reject(new Error('The game sent no picture within 5 seconds. It may be loading, paused in the background or minimized.'));
    }, 5000);
    captures.set(id, { resolve, reject, timer });
    sendJson({ cmd: 'capture', id, overlay: !!overlay, maxWidth: Math.round(maxWidth) });
  });
}

function onCapture(m) {
  const c = captures.get(m.capture);
  if (!c) return;
  captures.delete(m.capture);
  clearTimeout(c.timer);
  if (m.error) {
    c.reject(new Error(`No picture: ${m.error}`));
    return;
  }
  const image = nativeImage.createFromBitmap(Buffer.from(m.bgra, 'base64'), { width: m.width, height: m.height });
  if (image.isEmpty()) {
    c.reject(new Error('The picture from the game was empty.'));
    return;
  }
  c.resolve({ image, width: m.width, height: m.height, sourceWidth: m.sourceWidth, sourceHeight: m.sourceHeight, overlay: !!m.overlay, hdr: !!m.hdr });
}

// ---------- assistants and packages' tools (SV3, docs/services.md) ----------
//
// A package's @tool functions are MCP tools, named <package>__<function>. The player switches
// tools off in the Tools Manager; settings.mcpTools keeps { off: [keys], offPackages: [ids],
// newOff, known: [package ids seen with tools] }. Keys: "rednode:<tool>" for REDnode's own,
// "<package>:<function>" for a package's.

const mcpToolSettings = () => {
  const t = settings.mcpTools ?? {};
  return { off: new Set(t.off ?? []), offPackages: new Set(t.offPackages ?? []), newOff: !!t.newOff, known: new Set(t.known ?? []) };
};
function saveToolSettings(t) {
  settings.mcpTools = { ...settings.mcpTools, off: [...t.off], offPackages: [...t.offPackages], newOff: t.newOff, known: [...t.known] };
  writeJson('settings.json', settings);
}
const toolKeyOff = (key, t = mcpToolSettings()) => t.off.has(key) || t.offPackages.has(key.slice(0, key.indexOf(':')));

// #22: calls from other packages ("mods") to a package's @tool functions, beside the switch for
// assistants. Per tool, else per package, the player picks "on" (any package may call it),
// "allowed" (only packages that list it in their manifest's "calls" and that the player allowed
// in the Mod Manager) or "off". Defaults: @readonly tools on, the rest allowed. Exports not
// marked @tool are not switched. Kept in settings.mcpTools.mods { tools: { key: mode },
// packages: { id: mode }, newOff }.
const MOD_MODES = ['on', 'allowed', 'off'];
const modToolSettings = () => {
  const m = settings.mcpTools?.mods ?? {};
  return { tools: { ...m.tools }, packages: { ...m.packages }, newOff: !!m.newOff };
};
function saveModToolSettings(m) {
  settings.mcpTools = { ...settings.mcpTools, mods: m };
  writeJson('settings.json', settings);
}
const modDefault = (readonly) => (readonly ? 'on' : 'allowed');
const modModeOf = (pkg, fn, readonly, m = modToolSettings()) => m.tools[`${pkg}:${fn}`] ?? m.packages[pkg] ?? modDefault(readonly);

// The names a caller may list for a provider's function: "<package>.<fn>", or "<role>.<fn>" for a role it provides.
function callNamesFor(provider, fn) {
  const pm = apps.get(provider)?.manifest;
  return [`${provider}.${fn}`, ...(pm?.provides ?? []).filter((r) => r !== 'agent').map((r) => `${r}.${fn}`)];
}

// Why a package may not call another package's function now (#22), in the player's words, or
// null when it may. Assistants have their own switch (callModTool); a package's pages reach its
// own service freely.
function callRefusal(caller, provider, fn, described) {
  if (!caller.id || caller.id === provider || !described?.tool) return null;
  const mode = modModeOf(provider, fn, !!described.readonly);
  if (mode === 'on') return null;
  const what = `${apps.get(provider)?.manifest.name ?? provider}'s ${fn}`;
  if (mode === 'off') return `${what} is switched off for mods: the player can switch it on in the Tools Manager`;
  const cm = apps.get(caller.id)?.manifest;
  const listed = callNamesFor(provider, fn).filter((n) => cm?.calls.includes(n));
  if (!listed.length) {
    return `${cm?.name ?? caller.id} does not list ${provider}.${fn} in its manifest's "calls", so the player cannot allow it; its author must add it`;
  }
  if (listed.some((n) => isGranted(caller.id, `call:${n}`))) return null;
  return `${listed[0]} is not allowed for ${cm.name}. Allow it in the Mod Manager`;
}

// What the Mod Manager shows of one "calls" entry: who answers it and whether it needs the player's OK.
function callSummary(id, name) {
  const dot = name.lastIndexOf('.');
  const target = name.slice(0, dot);
  const fn = name.slice(dot + 1);
  let provider = apps.has(target) ? target : null;
  if (!provider && ROLE_NAME.test(target)) {
    try {
      provider = providerOf(target, id);
    } catch {
      // no provider, or several and no choice
    }
  }
  const described = provider ? services?.offer(provider)?.descriptor?.functions?.[fn] : null;
  const providerName = provider ? apps.get(provider)?.manifest.name ?? provider : null;
  let state;
  if (!provider) state = apps.has(target) || providersOf(target).length ? 'unresolved' : 'missing';
  else if (!services?.offer(provider)) state = 'not-ready';
  else if (!described) state = 'unknown-function';
  else if (!described.tool) state = 'open';
  else state = modModeOf(provider, fn, !!described.readonly);
  return { name, provider, providerName, fn, state, granted: isGranted(id, `call:${name}`) };
}

// Every package tool, switched on or not: [{ pkg, pkgName, fn (its descriptor), key, off }].
function allModTools() {
  const t = mcpToolSettings();
  const out = [];
  let learned = false;
  let modsLearned = null;
  for (const { id } of services.providers()) {
    const entry = apps.get(id);
    const d = services.offer(id)?.descriptor;
    const fns = Object.values(d?.functions ?? {}).filter((f) => f.tool);
    if (!entry || !fns.length) continue;
    // The first time a package's tools show, "Off for new packages" switches them off,
    // for assistants and (#22) for mods, each by its own switch.
    if (!t.known.has(id)) {
      t.known.add(id);
      if (t.newOff) t.offPackages.add(id);
      learned = true;
      const m = modsLearned ?? modToolSettings();
      if (m.newOff && !m.packages[id]) {
        m.packages[id] = 'off';
        modsLearned = m;
      }
    }
    for (const fn of fns) out.push({ pkg: id, pkgName: entry.manifest.name, fn, key: `${id}:${fn.name}`, off: toolKeyOff(`${id}:${fn.name}`, t) });
  }
  // The MCP servers REDnode runs (E1), once started: switched like a package, by their id.
  for (const a of ATTACHED) {
    if (apps.has(a.id)) continue; // a package with the same id wins
    const fns = a.functions();
    if (!fns.length) continue;
    if (!t.known.has(a.id)) {
      t.known.add(a.id);
      if (t.newOff) t.offPackages.add(a.id);
      learned = true;
    }
    for (const fn of fns) out.push({ pkg: a.id, pkgName: a.name, fn, key: `${a.id}:${fn.name}`, off: toolKeyOff(`${a.id}:${fn.name}`, t), attached: a });
  }
  if (learned) saveToolSettings(t);
  if (modsLearned) saveModToolSettings(modsLearned);
  return out;
}

// Which assistant a token belongs to: the desktop token (Claude Code or another MCP client,
// named by its initialize request) or a package's, such as REDagent's.
const assistants = new Map(); // token -> { name, kind, lastSeen }
function seenToken(token, clientName) {
  let a = assistants.get(token);
  if (!a) {
    const pkg = [...packageTokens].find(([, t]) => t === token)?.[0];
    a = pkg ? { name: apps.get(pkg)?.manifest.name ?? pkg, kind: 'package', pkg } : { name: 'Desktop assistant', kind: 'desktop' };
    assistants.set(token, a);
  }
  if (clientName && a.kind === 'desktop') a.name = clientName;
  a.lastSeen = Date.now();
  return a;
}

const toolCalls = []; // the newest 200 assistant calls of packages' tools, for the Tools Manager
async function callModTool(who, pkg, fn, input) {
  const t = allModTools().find((x) => x.pkg === pkg && x.fn.name === fn);
  if (!t) throw new Error(`${pkg} offers no tool "${fn}" now`);
  if (t.off) throw new Error(`The player switched ${t.pkgName}'s ${fn} off for assistants (Tools Manager)`);
  if (t.attached && !seesAttached(who, t.attached)) throw new Error(`${t.pkgName}'s tools are for in-game assistants`);
  const started = Date.now();
  const record = { at: started, assistant: who.name, kind: 'assistant', tool: `${pkg}__${fn}`, pkg, fn, ok: false, ms: 0, detail: '' };
  toolCalls.push(record);
  if (toolCalls.length > 200) toolCalls.shift();
  // An attached server's tool takes its arguments by name and answers as MCP: passed on as it is.
  if (t.attached) {
    log(`${who.name} called ${t.pkgName}'s ${fn}`);
    try {
      const result = await t.attached.call(fn, input ?? {});
      record.ok = !result.isError;
      record.detail = (result.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join(' ').slice(0, 200);
      return { [Symbol.for('rednode.mcpResult')]: result }; // a mod's answer, cloned from its worker, cannot carry a symbol
    } catch (err) {
      record.detail = err.message;
      throw err;
    } finally {
      record.ms = Date.now() - started;
    }
  }
  // MCP passes arguments by name; the function takes them in order.
  const args = t.fn.params.map((p) => input?.[p.name]);
  while (args.length && args[args.length - 1] === undefined) args.pop();
  mods.log(pkg, 'info', `${who.name} called ${fn} as a tool`);
  try {
    const result = await services.call({ assistant: who.name }, pkg, fn, args);
    record.ok = true;
    record.detail = JSON.stringify(result)?.slice(0, 200) ?? 'undefined';
    return result === undefined ? 'Done.' : result;
  } catch (err) {
    record.detail = err.message;
    throw err;
  } finally {
    record.ms = Date.now() - started;
  }
}

/** What the Tools Manager shows: every tool by where it comes from, the assistants, the recent calls. */
// #22: the packages whose manifest lists a provider's function in "calls", and whether the player allowed each.
function callersOf(provider, fn) {
  const names = callNamesFor(provider, fn);
  const out = [];
  for (const e of apps.values()) {
    const listed = names.filter((n) => e.manifest.calls?.includes(n));
    if (!listed.length || e.manifest.id === provider) continue;
    out.push({ id: e.manifest.id, name: e.manifest.name, as: listed[0], granted: listed.some((n) => isGranted(e.manifest.id, `call:${n}`)) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function toolsList() {
  const t = mcpToolSettings();
  const m = modToolSettings();
  const own = mcp.ownTools().map((x) => ({ key: `rednode:${x.name}`, name: x.name, title: x.title, description: x.description, input: x.input, readonly: x.readonly, asks: x.asks, off: t.off.has(`rednode:${x.name}`) }));
  const groups = [{ id: 'rednode', name: 'REDnode', builtin: true, off: false, tools: own }];
  const byPkg = new Map();
  for (const x of allModTools()) {
    if (!byPkg.has(x.pkg)) {
      byPkg.set(x.pkg, { id: x.pkg, name: x.pkgName, builtin: false, off: t.offPackages.has(x.pkg), mods: x.attached ? null : m.packages[x.pkg] ?? null, tools: [] });
    }
    byPkg.get(x.pkg).tools.push({
      key: x.key,
      name: `${x.pkg}__${x.fn.name}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 64),
      title: x.fn.name,
      description: x.fn.description,
      params: x.fn.params.map((p) => ({ name: p.name, type: p.type, optional: p.optional, description: p.description })),
      readonly: x.fn.readonly,
      asks: !x.fn.readonly,
      off: x.off,
      // #22: calls from other packages. An attached server's tools are for assistants only.
      mods: x.attached ? null : modModeOf(x.pkg, x.fn.name, !!x.fn.readonly, m),
      modsDefault: x.attached ? null : modDefault(!!x.fn.readonly),
      modsSet: !x.attached && x.key in m.tools,
      callers: x.attached ? [] : callersOf(x.pkg, x.fn.name),
    });
  }
  groups.push(...[...byPkg.values()].sort((a, b) => a.name.localeCompare(b.name)));
  return {
    mcp: mcp.status(),
    newOff: t.newOff,
    modsNewOff: m.newOff,
    groups,
    assistants: [...assistants.values()].map((a) => ({ name: a.name, kind: a.kind, lastSeenMs: Date.now() - a.lastSeen })).sort((a, b) => a.lastSeenMs - b.lastSeenMs),
    recent: toolCalls.slice(-50).reverse(),
  };
}

ipcMain.handle('rednode:tools:list', async (event) => {
  fromAdmin(event);
  // The servers REDnode runs list their tools only once started: the Tools Manager starts them,
  // so their groups show before any assistant has asked (E1's test found them missing).
  await Promise.all(ATTACHED.filter((a) => !apps.has(a.id)).map((a) => a.ready()));
  return toolsList();
});

// A switch: one tool (key), or a whole package (group), or "Off for new packages".
ipcMain.handle('rednode:tools:set', (event, what, id, on) => {
  const who = fromAdmin(event);
  // Which tools assistants and mods have: never changed by an assistant's own input.
  assistRefusal(event, 'player', "switch assistants' and mods' tools");
  const t = mcpToolSettings();
  if (what === 'tool') {
    if (on) {
      t.off.delete(id);
      // A tool switched on in a package that is off as a whole: the package goes on, its other tools off.
      const pkg = id.slice(0, id.indexOf(':'));
      if (pkg !== 'rednode' && t.offPackages.has(pkg)) {
        t.offPackages.delete(pkg);
        for (const x of allModTools()) if (x.pkg === pkg && x.key !== id) t.off.add(x.key);
      }
    } else t.off.add(id);
  } else if (what === 'group') {
    if (id === 'rednode') {
      for (const x of mcp.ownTools()) (on ? t.off.delete(`rednode:${x.name}`) : t.off.add(`rednode:${x.name}`));
    } else if (on) {
      t.offPackages.delete(id);
      for (const k of [...t.off]) if (k.startsWith(`${id}:`)) t.off.delete(k);
    } else t.offPackages.add(id);
  } else if (what === 'new-off') t.newOff = !!on;
  else if (what === 'mods-tool' || what === 'mods-group' || what === 'mods-new-off') {
    // #22: the switch for calls from other packages. on is a mode (on, allowed, off), or null for the default.
    const m = modToolSettings();
    if (what === 'mods-new-off') m.newOff = !!on;
    else {
      if (on !== null && !MOD_MODES.includes(on)) throw new Error(`A mods switch is ${MOD_MODES.join(', ')} or null`);
      if (what === 'mods-tool') {
        if (on === null) delete m.tools[id];
        else m.tools[id] = on;
      } else {
        if (on === null) delete m.packages[id];
        else m.packages[id] = on;
        for (const k of Object.keys(m.tools)) if (k.startsWith(`${id}:`)) delete m.tools[k];
      }
    }
    saveModToolSettings(m);
    log(`Tools: ${what} ${id ?? ''} ${on}, by ${who}`);
    return toolsList();
  } else throw new Error(`Unknown switch "${what}"`);
  saveToolSettings(t);
  log(`Tools: ${what} ${id ?? ''} ${on ? 'on' : 'off'}, by ${who}`);
  return toolsList();
});

function mcpHost() {
  const lookup = createLookup(TYPES_FILE, NOTES_DIR);
  return {
    log,
    version: VERSION,
    // SV3: packages' tools that are switched on, their calls, REDnode's own switches, the assistants.
    modTools: (who) => allModTools().filter((x) => !x.off && (!x.attached || seesAttached(who, x.attached))),
    callModTool,
    // Before a request is answered: an assistant that sees the attached servers' tools waits
    // for them to start, the first time, so its tool list has them (E1).
    prepare: async (who) => {
      await Promise.all(ATTACHED.filter((a) => seesAttached(who, a)).map((a) => a.ready()));
    },
    toolOff: (key) => toolKeyOff(key),
    seen: seenToken,
    // #57 step 2: test sessions, allowed by the player in the game.
    testSession: {
      ask: askTestSession,
      end: (ctx) => endTestSession(testSessionKey(ctx), 'the assistant ended it'),
      call: (ctx, tool, opts) => testSessionCall(testSessionKey(ctx), tool, opts),
      note: noteTestCall,
      boxes: (ctx) => [...sessionBoxes(ctx)],
    },
    playInput,
    setOverlayMode,
    logs: () => mods.recentLog(),
    apps: () =>
      packageList().map((a) => ({
        ...a,
        windows: [...windows.values()]
          .filter((w) => w.app.manifest.id === a.id || w.app.manifest.id.startsWith(`${a.id}~`))
          .map((w) => w.app.manifest.id),
      })),
    setOpen: setPackageOpen,
    setPin,
    captureGame,
    restart: (id) => {
      if (!mods.has(id)) throw new Error(`No mod "${id}"`);
      mods.restart(id);
    },
    state: () => ({ ...hostState(), theme: undefined }),
    perf: () => {
      const metrics = app.getAppMetrics();
      return {
        game: lastGamePerf,
        host: {
          memoryMB: Math.round(metrics.reduce((n, p) => n + (p.memory?.workingSetSize ?? 0), 0) / 1024),
          cpuPercent: Math.round(metrics.reduce((n, p) => n + (p.cpu?.percentCPUUsage ?? 0), 0)),
          processes: metrics.length,
          renderPath,
        },
        modProcesses: mods.memorySummary(metrics) || 'none',
      };
    },
    lookup,
    webContentsOf: (id) => {
      const w = windowOfApp(id);
      return w && !w.win.isDestroyed() ? w.win.webContents : null;
    },
    consoleOf: (id) => windowOfApp(id)?.console ?? null,
    soundTrace: soundTraceForAgent,
    windowInput: (who, id, steps, ctx) => windowInputs.input(who, id, steps, () => sessionBoxes(ctx)),
    windowControls: (id, ctx) => windowInputs.controls(id, sessionBoxes(ctx)),
    windowPlaces,
    call: bridgeCall,
    reloadArchives: (files, refresh, preview) => reloadArchives({ mcp: true }, { files, refresh, preview }),
    // H2c-b: the world near V, and spawns made by assistants.
    worldSpawned: spawnedList,
    worldSpawn: spawnForAgent,
    worldRemove: removeForAgent,
    worldAnimate: animateForAgent,
    // #46: the weather, held by no package when an assistant sets it.
    weather: (method, params) => weatherCall(null, method, params),
    worldLoad: loadSceneForAgent,
    // N2c (#24): the world node registry for assistants; their hides belong to no package.
    nodes: (method, params) => nodesCall(null, method, params),
    worldUnload: unloadSceneForAgent,
    // #63: places by node reference or journal path.
    findPlace,
    teleportToPlace,
    // #57 (57b): the game's saves, and loading one.
    listSaves: (params) => saves.list(params),
    loadSave: (params) => saves.load(params, 'an agent (MCP)'),
    // #43: world pins dropped by assistants belong to no package.
    pins: pinsHost,
    // #19: OAuth sign-in for MCP clients.
    oauth: oauthFor(),
  };
}

ipcMain.handle('rednode:host:mcp', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean') assistRefusal(event, 'player', 'switch the MCP server');
  if (typeof on === 'boolean') {
    settings.mcp = { ...settings.mcp, enabled: on };
    writeJson('settings.json', settings);
    mcp.configure(mcpConfig());
  }
  return mcpConfig().external;
});

// The MCP server's state for the launcher's Settings: running, or waiting for its port (and who holds it).
ipcMain.handle('rednode:host:mcp-status', (event) => {
  fromLauncher(event);
  return mcp.status();
});

ipcMain.handle('rednode:host:mcp-command', (event) => {
  fromLauncher(event);
  assistRefusal(event, 'player', "copy the MCP server's setup");
  clipboard.writeText(mcpCommand());
  return true;
});

// ---------- MCP sign-in (#19) ----------
//
// An MCP client signs in through OAuth (oauth.js); while it waits, the built-in Connect
// window shows its name and code over the game, with Allow and Deny. It shows without F10,
// so the player sees it; clicking needs F10, as for every window.

let oauth = null;
function oauthFor() {
  oauth ??= createOAuth({
    file: dataFile('mcp-clients.json'),
    log,
    changed: () => notifyLauncher(),
    onPending: (request) => {
      const entry = apps.get('connect');
      if (!entry) return;
      if (request) {
        openApp(entry);
        const w = windowOfApp('connect');
        if (w) toPage(w, { event: 'connect', request });
      } else {
        closeApp('connect');
      }
    },
  });
  return oauth;
}

ipcMain.handle('rednode:connect:pending', (event) => {
  if (windowFor(event.sender)?.app.manifest.id !== 'connect' || !windowFor(event.sender)?.app.builtin) throw new Error('Only REDnode\'s Connect window answers sign-ins');
  return oauthFor().pending();
});

ipcMain.handle('rednode:connect:answer', (event, allow) => {
  if (windowFor(event.sender)?.app.manifest.id !== 'connect' || !windowFor(event.sender)?.app.builtin) throw new Error('Only REDnode\'s Connect window answers sign-ins');
  return oauthFor().answer(allow === true);
});

// The Key request window (#23, K3): REDnode's own, never a package's.
function fromKeyAsk(event) {
  const w = windowFor(event.sender);
  if (w?.app.manifest.id !== 'keyask' || !w.app.builtin) throw new Error("Only REDnode's Key request window answers key requests");
}
ipcMain.handle('rednode:testask:pending', (event) => {
  fromTestAsk(event);
  return testAskView(testAsks[0]);
});
ipcMain.handle('rednode:testask:answer', (event, aid, allow, minutes, boxes) => {
  fromTestAsk(event);
  return answerTestAsk(Number(aid), allow === true, minutes, boxes);
});
// The launcher's line for each running test session, with End.
ipcMain.handle('rednode:tests:list', (event) => {
  fromLauncher(event);
  return [...testSessions.values()].map(testSessionView);
});
ipcMain.handle('rednode:tests:end', (event, id) => {
  fromLauncher(event);
  for (const [token, s] of testSessions) if (s.sid === Number(id)) endTestSession(token, 'the player pressed End');
  return [...testSessions.values()].map(testSessionView);
});
ipcMain.handle('rednode:editorask:pending', (event) => {
  fromEditorAsk(event);
  return editorAskView(editorAsks[0]);
});
ipcMain.handle('rednode:editorask:answer', (event, aid, allow) => {
  fromEditorAsk(event);
  return answerEditorAsk(Number(aid), allow === true);
});
ipcMain.handle('rednode:keyask:pending', (event) => {
  fromKeyAsk(event);
  return keyAskView(keyAsks[0]);
});
ipcMain.handle('rednode:keyask:answer', (event, aid, allow, how, typed) => {
  fromKeyAsk(event);
  return answerKeyAsk(Number(aid), allow === true, how, typed);
});

ipcMain.handle('rednode:connect:clients', (event) => {
  fromLauncher(event);
  return oauthFor().clients();
});

ipcMain.handle('rednode:connect:revoke', (event, id) => {
  fromLauncher(event);
  assistRefusal(event, 'player', "revoke an assistant's sign-in");
  oauthFor().revoke(String(id));
  for (const [token, s] of testSessions) if (s.client && s.client === String(id)) endTestSession(token, 'its sign-in was revoked');
  return oauthFor().clients();
});

ipcMain.handle('rednode:mods:set-shared', (event, id, shared) => {
  fromLauncher(event);
  if (!mods.has(id)) throw new Error(`No mod "${id}"`);
  mods.setShared(id, !!shared);
  settings.apps[id] = { ...settings.apps[id], shared: !!shared };
  writeJson('settings.json', settings);
  return appList();
});

ipcMain.handle('rednode:mods:restart', (event, id) => {
  fromLauncher(event);
  if (!mods.has(id)) throw new Error(`No mod "${id}"`);
  mods.restart(id);
  return appList();
});

ipcMain.handle('rednode:host:theme', (event, name) => {
  fromLauncher(event);
  name = themeName(name);
  if (THEMES.includes(name) && name !== theme()) {
    settings.theme = name;
    writeJson('settings.json', settings);
    log(`Theme: ${name}`);
    toAllPages({ event: 'theme', theme: name });
    for (const w of windows.values()) if (w.app.debugger) themeDebuggerBar(w);
  }
  return theme();
});

ipcMain.handle('rednode:host:hot-reload', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean') {
    settings.hotReload = on;
    writeJson('settings.json', settings);
    setHotReload(on);
  }
  return hotReload;
});

// Development folders (#16): the list, or add and remove one. The launcher's Settings drawer.
ipcMain.handle('rednode:host:dev-folders', (event, op, dir) => {
  fromLauncher(event);
  if (op !== 'list') assistRefusal(event, 'code', 'change the development folders');
  return changeDevFolders(op, dir);
});

// Hide in the pause menu (0.67.2): on by default; the launcher's switch.
ipcMain.handle('rednode:host:hide-pause-menu', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean' && on !== (settings.hidePauseMenu !== false)) {
    settings.hidePauseMenu = on;
    writeJson('settings.json', settings);
    log(`Hide in the pause menu: ${on ? 'on' : 'off'}`);
  }
  return settings.hidePauseMenu !== false;
});

// Hide on a click in the game (0.69.0): off by default; the launcher's switch.
ipcMain.handle('rednode:host:hide-on-click-away', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean' && on !== (settings.hideOnClickAway === true)) {
    settings.hideOnClickAway = on;
    writeJson('settings.json', settings);
    log(`Hide on a click in the game: ${on ? 'on' : 'off'}`);
    sendClickAway();
  }
  return settings.hideOnClickAway === true;
});

// Load modded saves without the mod check (0.75.0): off by default; the launcher's switch.
ipcMain.handle('rednode:host:plain-modded-load', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean' && on !== (settings.plainModdedLoad === true)) {
    settings.plainModdedLoad = on;
    writeJson('settings.json', settings);
    log(`Load modded saves without the mod check: ${on ? 'on' : 'off'}`);
    sendPlainModdedLoad();
  }
  return settings.plainModdedLoad === true;
});

// Tooltips (the UI kit's, for title attributes): on by default; the launcher's switch
// turns them off in every window, for players who know REDnode.
ipcMain.handle('rednode:host:tooltips', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean' && on !== (settings.tooltips !== false)) {
    settings.tooltips = on;
    writeJson('settings.json', settings);
    log(`Tooltips: ${on ? 'on' : 'off'}`);
    toAllPages({ event: 'tooltips', on });
  }
  return settings.tooltips !== false;
});

// Versions in title bars (0.68.2): each app's version, dimmed beside its title; on by default.
ipcMain.handle('rednode:host:title-versions', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean' && on !== (settings.titleVersions !== false)) {
    settings.titleVersions = on;
    writeJson('settings.json', settings);
    log(`Versions in title bars: ${on ? 'on' : 'off'}`);
    for (const w of windows.values()) toPage(w, { event: 'window-info', info: windowInfo(w) });
  }
  return settings.titleVersions !== false;
});

// Shared keys (#23, K2): the player's AI service keys in %APPDATA%\Edgemodders\keys, read by
// every EDGE tool through tools/keys/keys.mjs. The launcher's Keys view sets them; a key goes in
// and only keyInfo comes out (the last 4 characters, never the key). docs/keys.md.
const KEYS_LIB = app.isPackaged ? path.join(process.resourcesPath, 'keys', 'keys.mjs') : path.join(__dirname, '..', '..', 'tools', 'keys', 'keys.mjs');
let keysLib = null;
function sharedKeys() {
  keysLib ??= import(require('node:url').pathToFileURL(KEYS_LIB).href);
  return keysLib;
}
async function keysList() {
  const k = await sharedKeys();
  return Promise.all(
    k.listServices().map(async (id) => ({ ...(await k.promises.keyInfo(id)), known: !!k.SERVICES[id], prefix: k.SERVICES[id]?.prefix ?? null })),
  );
}

// op 'list', 'set' (with the key) or 'remove'. Answers the list as it is now.
// A key typed where a service id goes: it would become a file name and a log line.
function keyLikeId(id) {
  return id.length > 24 || /^(sk-|sk_|aiza)/i.test(id) || /\d{6}/.test(id) || (/[a-z]/.test(id) && /[A-Z]/.test(id) && /\d/.test(id));
}

ipcMain.handle('rednode:host:keys', async (event, op, service, key) => {
  fromLauncher(event);
  assistRefusal(event, 'player', 'use the keys');
  const k = await sharedKeys();
  if (op === 'set' && !k.SERVICES[service] && keyLikeId(String(service ?? ''))) {
    throw new Error('That looks like a key, not a service id');
  }
  if (op === 'set') {
    const wrong = k.checkKey(service, key);
    if (wrong) throw new Error(wrong);
    await k.promises.setKey(service, key);
    log(`Keys: ${service} set`);
  } else if (op === 'remove') {
    if (await k.promises.removeKey(service)) log(`Keys: ${service} removed`);
  } else if (op !== 'list') {
    throw new Error(`Unknown keys operation ${op}`);
  }
  return keysList();
});

ipcMain.handle('rednode:host:open-at-start', (event, on) => {
  fromLauncher(event);
  if (typeof on === 'boolean' && on !== (settings.openAtStart !== false)) {
    settings.openAtStart = on;
    writeJson('settings.json', settings);
    log(`Open at start: ${on ? 'on' : 'off'}`);
  }
  return settings.openAtStart !== false;
});

ipcMain.handle('rednode:host:render-path', (event, path) => {
  fromLauncher(event);
  if (path === 'gpu' || path === 'cpu') setRenderPath(path);
  return renderPath;
});

let launcherQueued = false;
function notifyLauncher() {
  if (launcherQueued) return;
  launcherQueued = true;
  setImmediate(() => {
    launcherQueued = false;
    for (const w of windows.values()) if (w.app.pinned || w.app.manager) toPage(w, { event: 'apps' });
    if (immersiveOwner) updateImmersiveMark();
  });
}

// ---------- the mod log feed (built-in apps only) ----------

function fromBuiltin(event) {
  const w = windowFor(event.sender);
  if (!w?.app.builtin) throw new Error('Only apps built into REDnode can read the mod log');
}

// New lines go to built-in pages in batches, so a chatty mod cannot flood them.
let logBatch = [];
function onModLog(entry) {
  logBatch.push(entry);
  if (logBatch.length > 1) return;
  setTimeout(() => {
    const entries = logBatch;
    logBatch = [];
    for (const w of windows.values()) if (w.app.builtin || w.watchLog) toPage(w, { event: 'mod-log', entries });
  }, 100);
}

ipcMain.handle('rednode:logs:recent', (event) => {
  fromBuiltin(event);
  return { entries: mods.recentLog(), file: modLogFile() };
});

ipcMain.handle('rednode:logs:copy', (event, text) => {
  fromBuiltin(event);
  clipboard.writeText(String(text));
  return true;
});

// The Console's Stop (O12): what runs there may never end, so its mod starts again.
ipcMain.handle('rednode:console:stop', (event) => {
  const w = windowFor(event.sender);
  if (!w?.app.builtin || w.app.manifest.id !== 'console') throw new Error("Only REDnode's Console can stop the Console");
  if (!mods.isEnabled('console')) throw new Error('The Console is switched off');
  mods.restart('console', 'Stopped from its window');
  return true;
});

// ---------- windows built by Node mods (rednode's ui builder) ----------

const builtKey = (modId, win) => `${modId}~${win}`;
// Mod windows the player closed with their close button while the mod runs on.
// The launcher offers to show them again. key -> { modId, win }
const playerClosed = new Map();

// The same, kept across restarts in settings.closedWindows: a mod opens its windows at
// every start, and one the player closed stays closed until Show, or until the player
// switches the mod off and on again.
const closedForGood = (key) => (settings.closedWindows ?? []).includes(key);
function rememberClosed(key, closed) {
  const list = new Set(settings.closedWindows ?? []);
  if (closed ? list.has(key) : !list.has(key)) return;
  if (closed) list.add(key);
  else list.delete(key);
  settings.closedWindows = [...list];
  writeJson('settings.json', settings);
}

// ui.image (#37): a picture in the package's folder or its data folder, served to the builder
// page at rednode://image/<token>. A token stands for one checked file, so the page reaches no
// other; the address changes with the file's time and size, so a picture written over shows.
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,/;
const MAX_DATA_IMAGE = 16 * 1024 * 1024;
const imageFiles = new Map(); // token -> { file, key }
const imageTokens = new Map(); // "<window key>|<node>" -> token

// Sets an image node's url (a rednode://image address, or null for a data: URL, which the page
// shows as it is) and error (why it cannot be shown). The error goes to the Mod log too.
function resolveImage(modId, key, spec) {
  const src = String(spec.props.src ?? '');
  spec.props.url = null;
  spec.props.error = null;
  try {
    if (!src) throw new Error('ui.image needs a src: a file or a data: URL');
    if (src.startsWith('data:')) {
      if (!DATA_IMAGE.test(src)) throw new Error('a data: URL must be a base64 PNG, JPEG, WebP or GIF (data:image/png;base64,...)');
      if (src.length > MAX_DATA_IMAGE) throw new Error('the data: URL is over 16 MB: write the picture to pkg.dataDir and give its path');
      return;
    }
    const entry = apps.get(modId);
    if (!entry) throw new Error('only a package can show pictures');
    const { file, where } = packageFile(entry, src);
    const type = IMAGE_TYPES[path.extname(file).toLowerCase()];
    if (!type) throw new Error(`${src}: ui.image shows .png, .jpg, .webp and .gif files`);
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      throw new Error(`${src} was not found in ${where}`);
    }
    const at = `${key}|${spec.id}`;
    let token = imageTokens.get(at);
    if (!token) imageTokens.set(at, (token = crypto.randomBytes(12).toString('hex')));
    imageFiles.set(token, { file, key });
    spec.props.url = `rednode://image/${token}?v=${Math.floor(stat.mtimeMs)}-${stat.size}-${Number(spec.props.version) || 0}`;
  } catch (err) {
    spec.props.error = err.message;
    mods.log(modId, 'warn', `ui.image: ${err.message}`);
  }
}

function resolveImages(modId, key, spec) {
  if (spec.type === 'image') resolveImage(modId, key, spec);
  for (const c of spec.children ?? []) resolveImages(modId, key, c);
}

function forgetImages(key) {
  for (const [at, token] of imageTokens) {
    if (!at.startsWith(`${key}|`)) continue;
    imageTokens.delete(at);
    imageFiles.delete(token);
  }
}

function findNode(spec, id) {
  if (spec.id === id) return spec;
  for (const c of spec.children ?? []) {
    const found = findNode(c, id);
    if (found) return found;
  }
  return null;
}

// A ui-builder window's title-bar buttons (#38), as the page gets them: at most eight, each
// with an id and a label.
function titleButtonsOf(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((b) => b && b.id != null && String(b.id) !== '')
    .slice(0, 8)
    .map((b) => ({
      id: String(b.id).slice(0, 64),
      label: String(b.label ?? b.id).slice(0, 80),
      icon: typeof b.icon === 'string' ? b.icon.slice(0, 32) : null,
      on: !!b.on,
    }));
}

const ui = {
  open(modId, win, spec) {
    if (spec?.props) spec.props.titleButtons = titleButtonsOf(spec.props.titleButtons);
    const key = builtKey(modId, win);
    if (closedForGood(key)) {
      // Kept closed: the mod sees it closed, as if the player had just closed it.
      built.set(key, { modId, win, spec });
      playerClosed.set(key, { modId, win });
      mods.toMod(modId, { event: 'ui', window: win, type: 'close' });
      log(`Kept ${key} closed, as the player left it`);
      notifyLauncher();
      return;
    }
    closeApp(key);
    if (playerClosed.delete(key)) notifyLauncher();
    forgetImages(key);
    resolveImages(modId, key, spec);
    built.set(key, { modId, win, spec });
    const p = spec?.props ?? {};
    const size = (v, d) => (Number.isInteger(v) && v >= 1 && v <= 4096 ? v : d);
    openApp({
      dir: BUILDER_DIR,
      builtin: false,
      built: key,
      manifest: {
        id: key,
        name: String(p.title ?? win),
        entry: 'index.html',
        kind: 'window',
        width: size(p.width, 360),
        height: size(p.height, 320),
        anchor: ANCHORS.includes(p.anchor) ? p.anchor : 'center',
        x: Number(p.x) || 0,
        y: Number(p.y) || 0,
        hideWith: [],
      },
    });
  },
  update(modId, win, node, props) {
    const b = built.get(builtKey(modId, win));
    const target = b && findNode(b.spec, node);
    if (!target) return;
    if (target === b.spec) {
      // The window itself (#38): win.set({ title, titleButtons, children }) changes it in
      // place, with the same overlay window, place and size.
      const key = builtKey(modId, win);
      const next = {};
      if ('title' in props) next.title = target.props.title = String(props.title ?? '');
      if ('titleButtons' in props) next.titleButtons = target.props.titleButtons = titleButtonsOf(props.titleButtons);
      if (Array.isArray(props.children)) {
        target.children = props.children;
        forgetImages(key);
        resolveImages(modId, key, target);
        next.children = target.children;
      }
      const w = windowOfApp(key);
      if (w && 'title' in next) w.app.manifest.name = next.title || win;
      if (w) toPage(w, { event: 'builder', op: 'update', node, props: next });
      if ('title' in next) notifyLauncher();
      return;
    }
    const { push, ...rest } = props;
    Object.assign(target.props, rest);
    if (Array.isArray(push) && target.type === 'list') {
      // ui.list's push: only the new lines travel; the kept copy drops the oldest past "keep".
      const keep = Math.min(5000, Math.max(1, Number(target.props.keep) || 500));
      target.props.lines = [...(target.props.lines ?? []), ...push.map(String)].slice(-keep);
    }
    if (target.type === 'image' && ('src' in rest || 'version' in rest)) {
      // A new picture, or the same file again: a new address, so the page loads it afresh.
      resolveImage(modId, builtKey(modId, win), target);
      props = { ...props, src: target.props.src, url: target.props.url, error: target.props.error };
    }
    const w = windowOfApp(builtKey(modId, win));
    if (w) toPage(w, { event: 'builder', op: 'update', node, props });
  },
  close(modId, win) {
    const key = builtKey(modId, win);
    built.delete(key);
    forgetImages(key);
    closeApp(key);
  },
  closeAll(modId) {
    for (const [key, b] of built) if (b.modId === modId) ui.close(modId, b.win);
    for (const [key, c] of playerClosed) if (c.modId === modId) playerClosed.delete(key);
  },
};

function builtFor(event) {
  const w = windowFor(event.sender);
  const b = w?.app.built && built.get(w.app.built);
  if (!b) throw new Error('Only the REDnode builder page can use this');
  return b;
}

ipcMain.handle('rednode:builder:spec', (event) => builtFor(event).spec);

ipcMain.on('rednode:builder:event', (event, e) => {
  let b;
  try {
    b = builtFor(event);
  } catch {
    return;
  }
  if (e?.type === 'close') {
    ui.close(b.modId, b.win);
    playerClosed.set(builtKey(b.modId, b.win), { modId: b.modId, win: b.win });
    rememberClosed(builtKey(b.modId, b.win), true);
    mods.toMod(b.modId, { event: 'ui', window: b.win, type: 'close' });
    notifyLauncher();
  } else {
    mods.toMod(b.modId, { event: 'ui', window: b.win, node: e?.node, type: e?.type, value: e?.value });
  }
});

// ---------- hot reload ----------

function watchPackage(entry) {
  const id = entry.manifest.id;
  if (watchers.has(id)) return;
  let timer = null;
  try {
    const watcher = fs.watch(entry.dir, { recursive: true }, (_type, file) => {
      if (file && /(^|[\\/])node_modules([\\/]|$)/.test(file) && !isMod(entry.manifest)) return;
      if (file && /(^|[\\/])\./.test(file)) return; // dot folders and files belong to tools, not to the package
      if (file && /(^|[\\/])rednode-app\.json$/.test(file)) return; // a manifest change: rescanApps applies it
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (watchers.get(id) !== watcher || apps.get(id) !== entry) return; // the package was removed or replaced
        log(`Changed: ${id}${file ? ` (${file})` : ''}. Reloading.`);
        if (isMod(entry.manifest) && mods.has(id)) mods.restart(id);
        const w = windowOfApp(id);
        if (w && !w.win.isDestroyed()) w.win.webContents.reloadIgnoringCache();
      }, 400);
    });
    watcher.on('error', () => watchers.delete(id));
    watchers.set(id, watcher);
  } catch (err) {
    log(`Cannot watch ${entry.dir}: ${err.message}`);
  }
}

function setHotReload(on) {
  hotReload = on;
  for (const w of watchers.values()) w.close();
  watchers.clear();
  if (on) for (const entry of apps.values()) if (!entry.builtin) watchPackage(entry);
  log(`Hot reload ${on ? 'on' : 'off'}`);
}

// ---------- windows ----------

function openApp(entry) {
  if (!entry.manifest.entry || windowOfApp(entry.manifest.id)) return;
  const m = entry.manifest;
  const id = nextWindowId++;
  const size = savedSize(m);
  const first = m.fill === 'screen' ? fillSize(m) : size;
  const win = new BrowserWindow({
    width: first?.width ?? m.width,
    height: first?.height ?? m.height,
    x: windowed ? 60 + windows.size * 80 : undefined,
    y: windowed ? 60 + windows.size * 80 : undefined,
    show: windowed, // never show an off-screen window: that would take OS focus from the game
    frame: windowed,
    transparent: !windowed,
    backgroundColor: windowed ? '#08090d' : '#00000000',
    useContentSize: true,
    title: m.name,
    webPreferences: {
      offscreen: windowed ? false : renderPath === 'gpu' ? { useSharedTexture: true } : true,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  const w = { id, app: entry, win, dragRegions: [], console: [], size };
  windows.set(id, w);
  windowStats.set(id, { frames: 0 });
  // A page reloaded while an assistant's window_input runs in it starts with no input guard: send it again.
  win.webContents.on('dom-ready', () => {
    if (w.assistInput && w.assistBoxes) win.webContents.send('rednode:assist-guard', { id: 0, on: true, boxes: [...w.assistBoxes] });
  });

  if (!windowed) {
    win.webContents.setFrameRate(FPS);
    win.webContents.on('paint', (event, dirty, image) => {
      if (event.texture) sendShared(id, event.texture);
      else sendFrame(id, image, dirty);
    });
  }
  win.on('closed', () => {
    // The Key binding window closed by its ✕: the apps' keys work again.
    if (entry.builtin && m.id === 'keybind' && bindAsk) {
      bindAsk = null;
      sendAppKeys();
    }
    windows.get(id)?.frames?.dispose();
    windows.delete(id);
    windowStats.delete(id);
  });
  win.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    if (entry.debugger) return; // DevTools' own messages, not the app's
    if (level === 'error') log(`[${m.id}] page error: ${message}`);
    // The last 200 messages, for the MCP server's window_console tool.
    w.console.push({ time: Date.now(), level, message, line: lineNumber, source: sourceId });
    if (w.console.length > 200) w.console.shift();
  });
  // A page whose renderer ended (a crash, or out of memory) is loaded again, up to 3 times a
  // minute. With fewer processes on, the pages share a renderer, so one crash ends them all
  // and each reloads into a new one.
  const gone = [];
  win.webContents.on('render-process-gone', (event, details) => {
    if (details.reason === 'clean-exit' || win.isDestroyed()) return;
    const now = Date.now();
    while (gone.length && now - gone[0] > 60_000) gone.shift();
    gone.push(now);
    if (gone.length > 3) {
      log(`[${m.id}] page's renderer ended (${details.reason}) ${gone.length} times in a minute: left as it is`);
      return;
    }
    log(`[${m.id}] page's renderer ended (${details.reason}, exit code ${details.exitCode}): loading it again`);
    setTimeout(() => {
      if (!win.isDestroyed()) win.webContents.reload();
    }, 500);
  });
  if (entry.debugTarget) attachDevTools(w);
  else if (entry.inspector) {
    dressDebugger(w);
    win.loadURL(nodeDevToolsUrl(entry.inspector));
  } else win.loadFile(path.join(entry.dir, m.entry), entry.query ? { query: entry.query } : undefined);
  placeInSpace(w);
  if (connected) openInGame(w);
  log(`Opened ${m.id}`);
  notifyLauncher();
}

function closeApp(appId) {
  const w = windowOfApp(appId);
  if (!w) return;
  // A window's debugger goes with it; a debugger closes its target's DevTools.
  const debuggerOf = windowOfApp(`debugger~${w.id}`);
  if (debuggerOf) closeApp(debuggerOf.app.manifest.id);
  if (w.app.debugTarget) {
    const target = windows.get(w.app.debugTarget);
    if (target && !target.win.isDestroyed() && target.win.webContents.isDevToolsOpened()) target.win.webContents.closeDevTools();
  }
  sendJson({ cmd: 'window.close', window: w.id });
  w.frames?.dispose();
  windows.delete(w.id);
  windowStats.delete(w.id);
  pendingFrames.delete(w.id);
  if (!w.win.isDestroyed()) w.win.destroy();
  log(`Closed ${appId}`);
  notifyLauncher();
  checkSolo();
}

// ---------- start ----------

app.whenReady().then(() => {
  // rednode://ui/  the UI kit; rednode://sdk/  the rednode package, as ES modules.
  protocol.handle('rednode', async (request) => {
    const url = new URL(request.url);
    // rednode://image/<token>  a picture a mod window shows (ui.image), read at each load.
    if (url.host === 'image') {
      const img = imageFiles.get(url.pathname.slice(1));
      if (!img) return new Response('Not found', { status: 404 });
      try {
        const body = await fs.promises.readFile(img.file);
        return new Response(body, { headers: { 'content-type': IMAGE_TYPES[path.extname(img.file).toLowerCase()], 'cache-control': 'no-store' } });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    }
    const root = { ui: UI_DIR, sdk: SDK_DIR }[url.host];
    const file = root && path.join(root, decodeURIComponent(url.pathname));
    if (!root || !file.startsWith(root + path.sep) || !fs.existsSync(file)) {
      return new Response('Not found', { status: 404 });
    }
    // Read directly rather than fetch a file:// URL: packaged, the kit is inside app.asar.
    // Apps are file:// pages, so module imports from here need a CORS header.
    const type = file.endsWith('.css') ? 'text/css' : 'text/javascript';
    return new Response(fs.readFileSync(file), {
      headers: { 'content-type': `${type}; charset=utf-8`, 'access-control-allow-origin': '*' },
    });
  });

  log(`REDnode overlay host ${VERSION}${app.isPackaged ? ' (packaged)' : ''}`);
  positions = readJson('window-positions.json', {});
  settings = { apps: {}, ...readJson('settings.json', {}) };
  setRoots();
  if (devFolders().length) log(`Development folders: ${devFolders().join('; ')}`);
  renderPath = ['gpu', 'cpu'].includes(renderArg) ? renderArg : settings.renderPath === 'cpu' ? 'cpu' : 'gpu';
  log(`Render path: ${renderPath}`);
  log(
    fewProcesses
      ? `Fewer processes (${FEW_PROCESSES_SETTING === 'on' ? 'set on' : 'under Wine'}): app pages share one renderer, the network service runs in the host, and Node mods share one process unless set apart`
      : `A process per app page and per Node mod${FEW_PROCESSES_SETTING === 'off' ? ' (fewer processes set off)' : ''}`,
  );
  // Never hold a shared texture long: Chromium has only a few.
  setInterval(() => {
    const n = releaseSharedFrames((f) => Date.now() - f.at > 1000);
    if (n) log(`Released ${n} shared frame(s) the game did not answer`);
  }, 500);
  discoverApps();
  seedPins();
  pinSets.start();
  // A token is made once and kept, so Claude Code's saved setup keeps working.
  if (!settings.mcp?.token) {
    settings.mcp = { ...settings.mcp, token: crypto.randomBytes(24).toString('base64url') };
    writeJson('settings.json', settings);
  }
  mcp = createMcp(mcpHost());
  mcp.configure(mcpConfig());
  // The editor channel (#17): tools on this PC, such as EDGEwave, play game sounds through
  // it. "editorChannel": "off" in settings.json turns it off.
  if (settings.editorChannel !== 'off') {
    editor = createEditor({ log, version: VERSION, connected: () => connected, bridgeCall, tryLive, serviceCall: serviceCallFromEditor, swapArchives: swapFromEditor, playerPlace: placeFromEditor });
    editor.start();
  } else log('Editor channel: off in settings');
  // Mods start below; one may ask for the kernel's tools at once (mcpFor).
  services = createServices({
    entry: (id) => apps.get(id),
    describe: describeService,
    checkArgs: (fn, args) => describer?.checkArgs(fn, args) ?? null,
    modState: (id) => mods.state(id),
    toWorker: (id, message) => mods.toWorker(id, message),
    toPackage: (id, message) => {
      mods.toMod(id, message);
      for (const w of windowsOfPackage(id)) toPage(w, message);
    },
    modLog: (id, level, text) => mods.log(id, level, text),
    refuse: callRefusal,
    noted: ({ caller, provider, fn, ok, ms, detail }) => {
      toolCalls.push({ at: Date.now() - ms, assistant: caller.name ?? caller.id, kind: 'mod', tool: `${provider}__${fn}`, pkg: provider, fn, ok, ms, detail: String(detail ?? '').slice(0, 200) });
      if (toolCalls.length > 200) toolCalls.shift();
    },
  });
  mods = createMods({
    app,
    utilityProcess,
    services,
    service: (id, msg) => onService(id, msg),
    log,
    logFile: modLogFile(),
    runner: path.join(RUNTIME_DIR, 'runner.js'),
    sdk: path.join(SDK_DIR, 'index.js'),
    call: (method, params, id) => packageCall(id, method, params),
    state: hostState,
    dataDir: dataDirOf,
    get appsDirs() {
      return APP_ROOTS.filter((r) => !r.builtin).map((r) => r.dir);
    },
    // The same folders with what each is, so REDagent puts a new mod in the game's apps folder,
    // never a tool's development folder (EDGEweb's run, 2026-12-29: it chose EDGEmat's).
    get appsFolders() {
      return APP_ROOTS.filter((r) => !r.builtin).map((r) => ({ dir: r.dir, kind: r.dev ? 'dev' : r.own ? 'own' : 'game' }));
    },
    secret,
    mcpFor,
    bridgeFor,
    requirementsOf,
    missingOf,
    post: postToPages,
    agent: (id, msg) => onAgent(id, msg, (m) => mods.toMod(id, m)),
    ui,
    changed: () => {
      notifyLauncher();
      syncNodeDebuggers();
      checkSolo();
    },
    soloFor: setSolo,
    mouseFor: takeMouseFor,
    immersiveFor,
    toggleFor,
    hidePinsFor,
    // A mod's TweakDB changes are undone each time it stops, restarts and hot reloads included.
    // Its sounds stop too.
    stopped: (id) => {
      services.gone(id);
      undoTweaks(id, 'the mod stopped');
      dropKeyAsks(id);
      // V out of the package's workspot before its device (one of its spawns) goes.
      Promise.resolve(actorGone(id, 'the mod stopped')).finally(() => removeSpawns(id, 'the mod stopped'));
      releaseQuickhacks(id, 'the mod stopped');
      effectsGone(id, 'the mod stopped');
      // Its keys, unless its page is still open (that page may have asked for them).
      if (!windowsOfPackage(id).length) packageKeysGone(id, 'the mod stopped');
      worldNodesGone(id, 'the mod stopped');
      weatherGone(id, 'the mod stopped');
      stopSounds(id);
      clearInk(id);
      pinsHost.gone(id, 'the mod stopped');
      if (tracers.delete(id) && !tracers.size) Promise.resolve(stopTrace(`${id} stopped`)).catch(() => {});
    },
    onLog: onModLog,
  });
  if (!fs.existsSync(path.join(SDK_DIR, 'index.js'))) {
    log(`The rednode package is missing at ${SDK_DIR}. Build it with: npm run build --workspace rednode`);
  }
  for (const entry of apps.values()) {
    if (shouldOpen(entry)) openApp(entry);
  }
  // Node mods start once the JSDoc reader has loaded (a few ms), so the first services are described.
  describerReady.finally(() => {
    for (const entry of apps.values()) {
      if (isMod(entry.manifest)) mods.add(entry, { enabled: shouldOpen(entry), shared: modShared(entry.manifest.id) });
    }
  });
  setHotReload(hotReloadArg ? hotReloadArg !== 'off' : app.isPackaged ? !!settings.hotReload : true);
  watchAppRoots();
  // Mod memory, for comparing a process per mod with the shared group.
  setInterval(() => {
    const line = mods.memorySummary(app.getAppMetrics());
    if (line) log(`Mod processes: ${line}`);
  }, 10000);

  if (!windowed) {
    connect();
    setInterval(() => {
      if (frames) log(`${frames} frames, ${(bytes / 1048576).toFixed(1)} MB sent in the last 10 s`);
      frames = 0;
    }, 10000);
  }

  // Started by the game: exit with it. The plugin also puts the host in a job
  // object, so Windows ends it if the game crashes.
  if (parentPid) {
    setInterval(() => {
      try {
        process.kill(parentPid, 0);
      } catch {
        log('The game has exited. Closing.');
        app.quit();
      }
    }, 1000);
  }
  log(windowed ? 'Window mode: apps run on the desktop, not in the game' : `Waiting for the game on ${PIPE}`);
});

app.on('window-all-closed', () => {
  if (windowed) app.quit();
});

app.on('will-quit', () => {
  mods?.stopAll();
  mcp?.stop();
  tryLive.resetAll('REDnode stopped');
  editor?.stop();
  redbridge.stop();
  for (const a of ATTACHED) a.stop();
});
