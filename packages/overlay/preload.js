// Gives overlay apps window.rednode, and reports the page's drag handles.
// The cursor is drawn by the REDnode plugin in the game, so it moves at the
// game's frame rate. Dragging is done by the plugin too.

'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

// The Node debugger (a mod with its Debug switch on) is Chromium's DevTools page talking
// to the mod's worker over a WebSocket. Loading an ES module makes Node add a context
// named "internal", and DevTools picks it for the console, where the mod's globals are
// missing. Hide it before DevTools connects, so the console starts in the mod's context.
if (location.protocol === 'devtools:' && /[?&]ws=/.test(location.search)) {
  webFrame.executeJavaScript(`(() => {
    const Base = window.WebSocket;
    const hidden = new Set();
    const keep = (data) => {
      try {
        const m = JSON.parse(data);
        if (m.method === 'Runtime.executionContextCreated' && m.params.context.name === 'internal') {
          hidden.add(m.params.context.id);
          return false;
        }
        if (m.method === 'Runtime.executionContextDestroyed') return !hidden.has(m.params.executionContextId);
      } catch {}
      return true;
    };
    window.WebSocket = class extends Base {
      set onmessage(fn) {
        super.onmessage = fn && ((e) => keep(e.data) && fn.call(this, e));
      }
      get onmessage() {
        return super.onmessage;
      }
    };
  })()`);
}

const listeners = new Set();
ipcRenderer.on('rednode:event', (_event, message) => {
  for (const fn of listeners) fn(message);
});

// The input guard (0.106.0): while an assistant's window_input runs in this window, the host turns
// it on with the test session's boxes (look, mods, code, saves, agent), and every press, click and
// key that arrives is checked against the innermost data-rn-guard over its target, here in the
// page and as the event arrives, so a page that changed after the host's own check still refuses
// it. "player" (or a guard with no value) is refused in any session. The state lives in this
// isolated world, out of the page's reach; it ends with the host's off, or by itself after 75 s.
// The player's own input in the same moment is checked too: they are not at the PC in a test.
let assistGuard = null; // { boxes: Set, until }
ipcRenderer.on('rednode:assist-guard', (_event, m) => {
  assistGuard = m && m.on ? { boxes: new Set(m.boxes || []), until: Date.now() + 75000 } : null;
  ipcRenderer.send('rednode:assist-guard-ack', m && m.id);
});
// An element may also name a box for one kind of event only, which comes first at that element:
// data-rn-guard-dblclick (a double-click), data-rn-guard-key (keys typed while it or something in it
// has focus), data-rn-guard-drop (where a drag ends: the element under the pointer at the release,
// when the pointer moved since the press). The Save Manager loads a save on a double-click or Enter,
// with no question at the main menu, and moves saves by dragging, while a single click only selects.
// A label changes its control: both guards count, joined with "+", as window-input.js does.
const guardUp = (el) => el.parentElement || (el.parentNode && el.parentNode.host) || null;
const guardKind = (type) => (type === 'dblclick' ? 'data-rn-guard-dblclick' : /^key|^beforeinput$|^paste$/.test(type) ? 'data-rn-guard-key' : null);
const guardAt = (e, kind) => {
  if (!e.hasAttribute) return null;
  if (kind && e.hasAttribute(kind)) return e.getAttribute(kind) || 'player';
  if (e.hasAttribute('data-rn-guard')) return e.getAttribute('data-rn-guard') || 'player';
  return null;
};
const guardNeedUp = (el, kind = null) => {
  for (let e = el; e; e = guardUp(e)) {
    const n = guardAt(e, kind);
    if (n) return n;
  }
  return null;
};
function guardNeed(path, type) {
  const kind = guardKind(type);
  const needs = new Set();
  let own = null;
  for (const e of path) {
    if (!own) own = guardAt(e, kind);
    if (e.tagName === 'LABEL' && e.control) {
      const c = guardNeedUp(e.control);
      if (c) needs.add(c);
    }
  }
  if (own) needs.add(own);
  if (needs.size > 1) needs.delete('look');
  return [...needs];
}
const guardAtPoint = (x, y) => {
  let el = document.elementFromPoint(x, y);
  while (el && el.shadowRoot) {
    const inner = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  return el;
};
let guardPress = null; // where the last press was, to tell a drag's release from a click's
function guardCheck(event) {
  if (event.type === 'pointerdown' || event.type === 'mousedown') guardPress = { x: event.clientX, y: event.clientY };
  if (!assistGuard) return;
  if (Date.now() > assistGuard.until) {
    assistGuard = null;
    return;
  }
  const needs = guardNeed(event.composedPath(), event.type);
  // The release of a drag: where it lands needs that place's drop box too.
  if ((event.type === 'pointerup' || event.type === 'mouseup') && guardPress && Math.hypot(event.clientX - guardPress.x, event.clientY - guardPress.y) > 4) {
    const land = guardNeedUp(guardAtPoint(event.clientX, event.clientY), 'data-rn-guard-drop');
    if (land) needs.push(land);
  }
  if (event.type === 'drop') {
    const land = guardNeedUp(guardAtPoint(event.clientX, event.clientY), 'data-rn-guard-drop');
    if (land) needs.push(land);
  }
  const refused = needs.find((n) => n !== 'look' ? n === 'player' || !assistGuard.boxes.has(n) : !assistGuard.boxes.has('look'));
  if (!refused) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  // A refused release ends the drag it would have ended: the page hears a cancel, so a drag left
  // half done cannot complete on the next plain click.
  if (event.type === 'pointerup') {
    try {
      event.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, composed: true, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY }));
    } catch {
      // nothing to cancel
    }
  }
  console.warn(`[rn-guard] ${event.type} refused: the control needs ${refused === 'player' ? 'the player' : `the test session's "${refused}" box`}`);
}
for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'keydown', 'keypress', 'keyup', 'beforeinput', 'paste', 'drop']) {
  window.addEventListener(type, guardCheck, true);
}

contextBridge.exposeInMainWorld('rednode', {
  /** Calls a game method through the bridge. Resolves with its result. */
  call: (method, params) => ipcRenderer.invoke('rednode:call', method, params),
  /** Subscribes to messages from the game. Returns an unsubscribe function. */
  on: (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Connection and game state: { connected, mode, windowed, version, game, theme, developer, solo, tooltips }. */
  state: () => ipcRenderer.invoke('rednode:state'),
  /** Closes this app, as switching it off in the launcher does. The UI kit's window close button uses it. */
  close: () => ipcRenderer.send('rednode:app:close'),
  /** Opens the debugger for this window. Only in Developer mode; the UI kit's window debug button uses it. */
  debug: () => ipcRenderer.invoke('rednode:app:debug'),
  /** What this window's title bar may offer: { spaces: {names, current}, space, tool, onHud, canPin, canReset, resizable, size, minSize }. Changes arrive as {event: 'window-info', info}. */
  windowInfo: () => ipcRenderer.invoke('rednode:app:info'),
  /** Asks the plugin to hold the cursor for this window (true) or let it go (false); used by the page's Pointer Lock API. */
  pointerLock: (on) => ipcRenderer.invoke('rednode:app:pointer-lock', !!on),
  /** Asks the plugin for Esc (true): it then goes to this page instead of leaving interactive mode; used by the page's Keyboard Lock API (#34). */
  keyboardLock: (on) => ipcRenderer.invoke('rednode:app:keyboard-lock', !!on),
  /** A title-bar action on this window: 'space' (to a space's name or '*'), 'pin-hud' (true or false), 'reset', 'size' ({ width, height }, a resizable window only), 'fit' ({ height }, REDnode's own question windows only: as tall as their content), 'app-key' (asks the player for the app's key; 'clear' removes it). Answers the window info. */
  windowAction: (action, arg) => ipcRenderer.invoke('rednode:app:action', action, arg),
  /** Installed apps and mods. Only the built-in launcher and Mod Manager may use these; other apps get an error. */
  apps: {
    list: () => ipcRenderer.invoke('rednode:apps:list'),
    setOpen: (id, open) => ipcRenderer.invoke('rednode:apps:set-open', id, open),
    /** Moves a Node mod into the shared mod process, or back to its own. */
    setShared: (id, shared) => ipcRenderer.invoke('rednode:mods:set-shared', id, shared),
    /** Runs a Node mod with Node's inspector on, in its own process, or back to normal. Restarts it. */
    setDebug: (id, on) => ipcRenderer.invoke('rednode:mods:debug', id, on),
    /** Opens the Node debugger for a mod running with the debugger: in the game ("overlay", default) or on the desktop. */
    inspectMod: (id, where) => ipcRenderer.invoke('rednode:mods:inspect', id, where),
    /** Copies a debugged mod's inspector address, for VS Code or REDcode. */
    copyInspector: (id) => ipcRenderer.invoke('rednode:mods:copy-inspector', id),
    /** Spaces: op 'list', 'switch' (name), 'create' (name), 'rename' (from, to), 'delete' (name), 'move' (window key or package id, space or '*'). Answers { names, current }. */
    spaces: (op, a, b) => ipcRenderer.invoke('rednode:spaces', op, a, b),
    /** Ends a package's solo mode: the launcher's End solo button. */
    endSolo: () => ipcRenderer.invoke('rednode:host:end-solo'),
    endStream: () => ipcRenderer.invoke('rednode:host:end-stream'),
    /** Gets Developer mode, or turns it on or off. On, window title bars show a debug button. */
    developer: (on) => ipcRenderer.invoke('rednode:host:developer', on),
    /** Restarts a Node mod. */
    restart: (id) => ipcRenderer.invoke('rednode:mods:restart', id),
    /** Pins a package to the launcher (where "launcher") or its windows to the HUD (where "hud"), or unpins it. */
    pin: (id, where, on) => ipcRenderer.invoke('rednode:apps:pin', id, where, on),
    /** Marks packages as seen in the Mod Manager, so they no longer count as new. */
    seen: (ids) => ipcRenderer.invoke('rednode:apps:seen', ids),
    /** Opens the debugger for a package's window: in the game ("overlay", default) or on the desktop. */
    inspect: (id, where) => ipcRenderer.invoke('rednode:apps:inspect', id, where),
    /** Opens a package in the editor that provides the "mod-editor" role (the Mod Manager's Edit). */
    edit: (id) => ipcRenderer.invoke('rednode:apps:edit', id),
    /** Shows a Node mod's window that the player closed. */
    showWindow: (id, win) => ipcRenderer.invoke('rednode:apps:show-window', id, win),
    /** Gets the render path, or sets it to 'gpu' (GPU sharing) or 'cpu'. */
    renderPath: (path) => ipcRenderer.invoke('rednode:host:render-path', path),
    /** Gets hot reload, or turns it on or off. */
    hotReload: (on) => ipcRenderer.invoke('rednode:host:hot-reload', on),
    /** Development folders (#16): op 'list', 'add' or 'remove', with a folder's full path. Answers the list as it is now. */
    devFolders: (op, dir) => ipcRenderer.invoke('rednode:host:dev-folders', op ?? 'list', dir),
    /** Gets Open at start, or turns it on or off. Off: the game starts with only HUD widgets showing, until F10. */
    openAtStart: (on) => ipcRenderer.invoke('rednode:host:open-at-start', on),
    /**
     * Shared keys (#23): op 'list', 'set' (service, key) or 'remove' (service). Answers each
     * service's keyInfo (last 4 characters, never the key), with `known` and `prefix`.
     */
    keys: (op, service, key) => ipcRenderer.invoke('rednode:host:keys', op ?? 'list', service, key),
    /** Gets the Tooltips switch, or turns it on or off for every window. */
    tooltips: (on) => ipcRenderer.invoke('rednode:host:tooltips', on),
    /** Gets Hide in the pause menu, or turns it on or off (on by default; 0.67.2). */
    hidePauseMenu: (on) => ipcRenderer.invoke('rednode:host:hide-pause-menu', on),
    /** Gets Hide on a click in the game, or turns it on or off (off by default; 0.69.0). */
    hideOnClickAway: (on) => ipcRenderer.invoke('rednode:host:hide-on-click-away', on),
    /** Gets Load modded saves without the mod check, or turns it on or off (off by default; 0.75.0). */
    plainModdedLoad: (on) => ipcRenderer.invoke('rednode:host:plain-modded-load', on),
    /** Gets Versions in title bars, or turns it on or off for every window (on by default; 0.68.2). */
    titleVersions: (on) => ipcRenderer.invoke('rednode:host:title-versions', on),
    /** Gets REDbridge, and .NET 10 for this Windows user if missing (W3). Progress arrives with the apps list. */
    getBridge: () => ipcRenderer.invoke('rednode:apps:get-bridge'),
    /** Gets or updates REDagent from its GitHub releases, into REDnode's own apps folder. */
    getAgent: () => ipcRenderer.invoke('rednode:apps:get-agent'),
    /** Removes the copy of REDagent REDnode installed (never one in the game's apps folder). */
    removeAgent: () => ipcRenderer.invoke('rednode:apps:remove-agent'),
    /** Gets the theme every window follows, or sets it: 'rednode', 'hud' (HUD red) or 'edge' (EDGE). */
    theme: (name) => ipcRenderer.invoke('rednode:host:theme', name),
    /** Grants or withdraws a permission a package asks for, such as 'mcp'. */
    grant: (id, permission, granted) => ipcRenderer.invoke('rednode:apps:grant', id, permission, granted),
    role: (role, id) => ipcRenderer.invoke('rednode:apps:role', role, id),
    /** An app's key (title-bar Key binding): op 'ask' opens the Key binding window for it, 'clear' removes its key. */
    appKey: (id, op) => ipcRenderer.invoke('rednode:apps:app-key', id, op),
    /** A package's own key (#77, ui.hotkey): 'ask' opens the Key binding window, 'clear' leaves it with none, 'default' goes back to the package's. */
    hotkey: (id, hotkey, op) => ipcRenderer.invoke('rednode:apps:hotkey', id, hotkey, op),
    /** Gets the kernel MCP server's switch, or turns it on or off. */
    mcp: (on) => ipcRenderer.invoke('rednode:host:mcp', on),
    mcpStatus: () => ipcRenderer.invoke('rednode:host:mcp-status'),
    /** Copies the command that adds the MCP server to Claude Code. */
    copyMcpCommand: () => ipcRenderer.invoke('rednode:host:mcp-command'),
    /** MCP clients signed in through OAuth (#19), for the launcher: [{ id, name, lastUsed }]. */
    mcpClients: () => ipcRenderer.invoke('rednode:connect:clients'),
    /** Revokes a signed-in MCP client: its tokens stop working. */
    revokeMcpClient: (id) => ipcRenderer.invoke('rednode:connect:revoke', id),
    /** Running test sessions (#57 step 2): [{ id, assistant, why, ends, leftMs, calls }]. */
    testSessions: () => ipcRenderer.invoke('rednode:tests:list'),
    /** Ends a test session at once: the assistant's next test_call is refused. */
    endTestSession: (id) => ipcRenderer.invoke('rednode:tests:end', id),
  },
  /** The Connect window (#19): the MCP sign-in waiting for the player, and the answer. Built-in only. */
  connect: {
    pending: () => ipcRenderer.invoke('rednode:connect:pending'),
    answer: (allow) => ipcRenderer.invoke('rednode:connect:answer', allow),
  },
  /** The Key request window (#23, K3): a package's ask for a shared key, and the player's answer. Built-in only. */
  /** The world pins' page (#43, built in): the labels to draw, and where it drew each piece. */
  /** The Pins window (#43, WP3, built in): every pin, Drop a pin here, Go there, the player's sets. */
  pinWindow: {
    state: () => ipcRenderer.invoke('rednode:pinwindow:state'),
    drop: (o) => ipcRenderer.invoke('rednode:pinwindow:drop', o),
    /** Drop where I click: answers when the player has clicked, or stopped ({ dropped, cancelled?, error? }). */
    place: (o) => ipcRenderer.invoke('rednode:pinwindow:place', o),
    go: (id) => ipcRenderer.invoke('rednode:pinwindow:go', id),
    remove: (id) => ipcRenderer.invoke('rednode:pinwindow:remove', id),
    sets: (op, a, b) => ipcRenderer.invoke('rednode:pinwindow:sets', op, a, b),
  },
  pins: {
    current: () => ipcRenderer.invoke('rednode:pins:current'),
    layout: (l) => ipcRenderer.invoke('rednode:pins:layout', l),
  },
  keyask: {
    pending: () => ipcRenderer.invoke('rednode:keyask:pending'),
    answer: (aid, allow, how, key) => ipcRenderer.invoke('rednode:keyask:answer', aid, allow, how, key),
  },
  /** REDnode's Key binding window only: the app it asks about, the key pressed, Save, Clear and Cancel. */
  keybind: {
    state: () => ipcRenderer.invoke('rednode:keybind:state'),
    save: () => ipcRenderer.invoke('rednode:keybind:save'),
    clear: () => ipcRenderer.invoke('rednode:keybind:clear'),
    cancel: () => ipcRenderer.invoke('rednode:keybind:cancel'),
  },
  /** REDnode's Editor request window only (#44): the waiting request, and the player's answer. */
  editorask: {
    pending: () => ipcRenderer.invoke('rednode:editorask:pending'),
    answer: (aid, allow) => ipcRenderer.invoke('rednode:editorask:answer', aid, allow),
  },
  /** REDnode's Test session window only (#57 step 2): the waiting request, and the player's answer. */
  testask: {
    pending: () => ipcRenderer.invoke('rednode:testask:pending'),
    answer: (aid, allow, minutes, boxes) => ipcRenderer.invoke('rednode:testask:answer', aid, allow, minutes, boxes),
  },
  /** The mod log, for apps built into REDnode. Other apps get an error. New lines arrive as {event: 'mod-log', entries}. */
  logs: {
    recent: () => ipcRenderer.invoke('rednode:logs:recent'),
    copy: (text) => ipcRenderer.invoke('rednode:logs:copy', text),
  },
  /** The Console's window (O12): Stop starts its mod again. Built-in only. */
  console: {
    stop: () => ipcRenderer.invoke('rednode:console:stop'),
  },
  /** This app's own secrets and the kernel's tools; used by `secrets` and `kernel` in the rednode package. */
  pkg: {
    secret: (op, name, value) => ipcRenderer.invoke('rednode:pkg:secret', op, name, value),
    mcp: () => ipcRenderer.invoke('rednode:pkg:mcp'),
    bridge: (op, method, params) => ipcRenderer.invoke('rednode:pkg:bridge', op, method, params),
    requires: () => ipcRenderer.invoke('rednode:pkg:requires'),
    solo: (on) => ipcRenderer.invoke('rednode:pkg:solo', on),
    /** #73: the mouse, keys and Esc for this package's windows (true), or given back (false). Needs the solo permission. */
    takeMouse: (on) => ipcRenderer.invoke('rednode:pkg:mouse', on),
    immersive: (on) => ipcRenderer.invoke('rednode:pkg:immersive', on),
    toggle: (on) => ipcRenderer.invoke('rednode:pkg:toggle', on),
    /** #75: every world pin but this package's hidden while it holds solo mode (true), or shown again (false). */
    hidePins: (on) => ipcRenderer.invoke('rednode:pkg:hidePins', on),
    post: (data) => ipcRenderer.send('rednode:pkg:post', data),
  },
  /** Questions to the AI assistant; used by `agent` in the rednode package. Answers arrive as {event: 'agent'}. */
  agent: (msg) => ipcRenderer.send('rednode:agent', msg),
  /** Other packages' services (SV1); used by `service` in the rednode package. Events arrive as {event: 'service', provider, name, data}. */
  service: (msg) => ipcRenderer.invoke('rednode:service', msg),
  /** The Tools Manager's calls (SV3): every MCP tool, the player's switches, the assistants. Packages with the admin permission, the launcher and the Mod Manager. */
  tools: {
    list: () => ipcRenderer.invoke('rednode:tools:list'),
    /** what: 'tool' (id is its key), 'group' (a package id, or 'rednode'), or 'new-off'. */
    set: (what, id, on) => ipcRenderer.invoke('rednode:tools:set', what, id, on),
  },
  /** The Task Manager's calls: every running package's costs, End task, Restart. Packages with the admin permission, the launcher and the Mod Manager. */
  tasks: {
    list: () => ipcRenderer.invoke('rednode:tasks:list'),
    end: (id) => ipcRenderer.invoke('rednode:tasks:end', id),
    restart: (id) => ipcRenderer.invoke('rednode:tasks:restart', id),
    /** Switches a package on or off, as the launcher does (the UI Workbench's Run and Stop). */
    setOpen: (id, open) => ipcRenderer.invoke('rednode:tasks:set-open', id, open),
    /** A folder under Documents\REDnode, made and watched as a development folder. */
    projectsFolder: (name) => ipcRenderer.invoke('rednode:tasks:projects-folder', name),
    /** Every package with its folder (the Mod Editor). */
    packages: () => ipcRenderer.invoke('rednode:tasks:packages'),
    /** A package's Debug switch: its mod restarts with Node's inspector on, or without. */
    debug: (id, on) => ipcRenderer.invoke('rednode:tasks:debug', id, on),
    /** Opens a package's debugger: what 'mod' (Node) or 'page' (its window); where 'overlay' or 'desktop'. */
    inspect: (id, what, where) => ipcRenderer.invoke('rednode:tasks:inspect', id, what, where),
    /** The newest mod log lines (of one package, or all); watch true sends each new one as {event: 'mod-log'}. */
    log: (id, watch) => ipcRenderer.invoke('rednode:tasks:log', id, watch),
  },
  /** For the host's builder page, which shows windows built by Node mods. Other pages get an error. */
  builder: {
    spec: () => ipcRenderer.invoke('rednode:builder:spec'),
    send: (event) => ipcRenderer.send('rednode:builder:event', event),
  },
});

// Elements marked data-rednode-drag are drag handles: pressing on one moves the
// window instead of clicking the page. Their rectangles are sent to the plugin
// whenever the layout changes. Handles inside open shadow roots count too, so
// components like <rn-window> can provide their own title bar.
window.addEventListener('DOMContentLoaded', () => {
  let last = '';
  let queued = false;

  const report = () => {
    queued = false;
    const regions = [];
    const collect = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.hasAttribute('data-rednode-drag')) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) regions.push(r.left, r.top, r.width, r.height);
        }
        if (el.shadowRoot) collect(el.shadowRoot);
      }
    };
    collect(document);
    const key = regions.map(Math.round).join(',');
    if (key !== last) {
      last = key;
      ipcRenderer.send('rednode:drag-regions', regions);
    }
  };
  const schedule = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(report);
    }
  };

  const resize = new ResizeObserver(schedule);
  const watch = () => {
    resize.disconnect();
    resize.observe(document.documentElement);
    document.querySelectorAll('[data-rednode-drag]').forEach((el) => resize.observe(el));
    schedule();
  };
  new MutationObserver(watch).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-rednode-drag', 'class', 'style', 'hidden'],
  });
  window.addEventListener('resize', schedule);
  document.fonts?.addEventListener?.('loadingdone', schedule);
  setInterval(schedule, 1000); // shadow DOM changes are not observed above; this catches them
  watch();
});

// The web's Pointer Lock API, for overlay pages (request #11). Chromium drawn off screen
// cannot hold a real cursor, so the REDnode plugin does: it stops and hides its cursor and
// sends the mouse's raw movement. Chromium drops movementX and movementY from injected
// moves, so this code dispatches the pointermove and mousemove itself, on the locked
// element, with the movement in movementX and movementY, as a browser does.
// requestPointerLock, exitPointerLock, document.pointerLockElement and the
// pointerlockchange and pointerlockerror events work as in a browser. Esc, leaving
// interactive mode (F10) or the window closing ends the lock.
if (location.protocol !== 'devtools:') {
  webFrame.executeJavaScript(`(() => {
    const api = window.rednode;
    if (!api || !api.pointerLock) return;
    let locked = null;
    let pending = null; // { element, resolve, reject }
    const fire = (type) => document.dispatchEvent(new Event(type));
    let buttons = 0; // which buttons are held, for the moves made here
    let x = 0;
    let y = 0;
    for (const t of ['pointerdown', 'pointerup']) addEventListener(t, (e) => (buttons = e.buttons), true);
    addEventListener('pointermove', (e) => {
      if (e.isTrusted) {
        x = e.clientX;
        y = e.clientY;
      }
    }, true);
    api.on((m) => {
      if (m.event === 'pointer-move' && locked) {
        const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX: x, screenY: y,
          movementX: m.dx, movementY: m.dy, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true };
        locked.dispatchEvent(new PointerEvent('pointermove', init));
        locked.dispatchEvent(new MouseEvent('mousemove', init));
        return;
      }
      if (m.event !== 'pointer-lock') return;
      if (m.locked && pending) {
        locked = pending.element;
        pending.resolve();
        pending = null;
        fire('pointerlockchange');
      } else if (!m.locked && pending) {
        pending.reject(new DOMException(m.why || 'Pointer lock was refused', 'NotAllowedError'));
        pending = null;
        fire('pointerlockerror');
      } else if (!m.locked && locked) {
        locked = null;
        fire('pointerlockchange');
      }
    });
    Element.prototype.requestPointerLock = function () {
      return new Promise((resolve, reject) => {
        pending = { element: this, resolve, reject };
        api.pointerLock(true).catch((err) => {
          pending = null;
          reject(err);
          fire('pointerlockerror');
        });
      });
    };
    Document.prototype.exitPointerLock = function () {
      if (locked || pending) api.pointerLock(false).catch(() => {});
    };
    Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => locked });

    // The web's Keyboard Lock API (#34): navigator.keyboard.lock(['Escape']), or lock() with
    // no list, asks for Esc; unlock() gives it back. While asked, Esc goes to this page as a
    // key when it has focus, instead of leaving interactive mode. F10 always leaves. Other keys
    // reach the page anyway. A page load gives Esc back.
    if (api.keyboardLock) {
      const kb = navigator.keyboard ?? {};
      const proto = navigator.keyboard ? Object.getPrototypeOf(navigator.keyboard) : kb;
      proto.lock = function (codes) {
        if (codes !== undefined && !Array.isArray(codes)) return Promise.reject(new TypeError('keyboard.lock takes a list of key codes'));
        return api.keyboardLock(codes === undefined || codes.includes('Escape')).then(() => undefined);
      };
      proto.unlock = function () {
        api.keyboardLock(false).catch(() => {});
      };
      if (!navigator.keyboard) Object.defineProperty(Navigator.prototype, 'keyboard', { configurable: true, get: () => kb });
    }
  })()`);
}
