// window_input and window_controls (MCP, REDnode 0.101.5): an assistant clicks, moves, drags,
// scrolls and types in an overlay window, for pictures and tests, and reads the controls a window
// shows with their text and boxes. Asked for by EDGEweb on 2026-12-20 for its wiki pictures (apps
// open on their start state, and nothing pressed a button in a page).
//
// Points are in the window's own pixels: the space of window_image's picture and of a panel's
// box in window_places, measured from the window's top-left corner. A target is a point
// { x, y }, the visible text of a control { text, nth?, exact? }, or a CSS selector
// { selector, nth? } that looks inside open shadow roots too.
//
// Input goes to the page as the plugin's own does (webContents.sendInputEvent), so it does not
// move the game's cursor, change the overlay's mode or need the game in front.
//
// Never clicked or typed into: REDnode's own question windows (Test session, Connect, Key
// request, Editor request), the Key binding window, the Tools Manager, and any control in a page
// marked data-rn-guard (the Allowed switches of the Mod Manager and the launcher, the launcher's
// MCP server setting with Copy setup and Revoke, Developer mode with its folders, and Keys).
// A test session must never let an assistant allow itself more.

'use strict';

const MAX_STEPS = 60;
const MAX_WAIT_MS = 10000;
const MAX_TOTAL_MS = 60000;
const MAX_TEXT = 2000;

// Runs in the page: every element, through open shadow roots, and the helpers below.
const PAGE_HELPERS = `
const rnAll = () => {
  const out = [];
  const walk = (root) => { for (const el of root.querySelectorAll('*')) { out.push(el); if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(document);
  return out;
};
const rnUp = (el) => el.parentElement || (el.parentNode && el.parentNode.host) || null;
const rnGuardedUp = (el) => { for (let e = el; e; e = rnUp(e)) if (e.hasAttribute && e.hasAttribute('data-rn-guard')) return true; return false; };
// Guarded too: a label (or anything inside one) whose control is guarded, since a click on it
// changes that control.
const rnGuarded = (el) => {
  if (rnGuardedUp(el)) return true;
  for (let e = el; e; e = rnUp(e)) if (e.tagName === 'LABEL' && e.control && rnGuardedUp(e.control)) return true;
  return false;
};
const rnAt = (x, y) => {
  let el = document.elementFromPoint(x, y);
  while (el && el.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; }
  return el;
};
const rnShown = (el) => {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return null;
  const s = getComputedStyle(el);
  if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return null;
  return r;
};
const RN_KIND = /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY|LABEL|RN-BUTTON|RN-TOGGLE|RN-SELECT|RN-OPTION|RN-INPUT|RN-SLIDER|RN-TABS|RN-TAB)$/;
const RN_ROLE = /^(button|tab|option|checkbox|switch|menuitem|menuitemcheckbox|menuitemradio|link|radio|treeitem|row|gridcell|slider|textbox|combobox|listbox|spinbutton|searchbox|scrollbar)$/;
const rnText = (el) => {
  if (el.tagName === 'SELECT') return String(el.selectedOptions[0]?.text ?? '').replace(/\\s+/g, ' ').trim().slice(0, 120);
  // A password, or a field only the player may change: its value is never read back.
  if (el.matches('input,textarea') && (el.type === 'password' || rnGuarded(el))) return el.value ? '(hidden, ' + el.value.length + ' characters)' : (el.placeholder || '');
  const t = el.getAttribute('aria-label') || (el.matches('input,textarea') ? (el.value || el.placeholder || '') : '') ||
    el.getAttribute('label') || (el.innerText || el.textContent || '') || el.getAttribute('title') || '';
  return String(t).replace(/\\s+/g, ' ').trim().slice(0, 120);
};
const rnControls = () => {
  const out = [];
  const seen = new Set();
  const listedAbove = (el) => { for (let e = rnUp(el); e; e = rnUp(e)) if (seen.has(e)) return e; return null; };
  for (const el of rnAll()) {
    if (el instanceof SVGElement) continue; // the parts of an icon
    const role = el.getAttribute('role') || '';
    const own = RN_KIND.test(el.tagName) || RN_ROLE.test(role) || el.hasAttribute('onclick') || (el.tabIndex >= 0 && el.hasAttribute('tabindex'));
    const clicky = own || getComputedStyle(el).cursor === 'pointer';
    if (!clicky) continue;
    const r = rnShown(el);
    if (!r) continue;
    // One entry per control: the parts inside a listed control (a UI kit control's inner button
    // and label, or anything that only inherits its pointer cursor) are not listed again.
    const above = listedAbove(el);
    if (above && (!own || above.tagName.startsWith('RN-'))) continue;
    seen.add(el);
    out.push({ el, r });
  }
  return out;
};
const rnBox = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) });
const rnDescribe = (el, r) => {
  const d = { tag: el.tagName.toLowerCase(), text: rnText(el), box: rnBox(r) };
  if (el.id) d.id = el.id;
  const role = el.getAttribute('role'); if (role) d.role = role;
  if (el.disabled || el.hasAttribute('disabled')) d.disabled = true;
  if (el.tagName === 'RN-TOGGLE' || (el.tagName === 'INPUT' && /^(checkbox|radio)$/.test(el.type))) d.checked = !!el.checked;
  else if (/^(switch|checkbox)$/.test(role || '')) d.checked = el.getAttribute('aria-checked') === 'true';
  if (el.tagName === 'SELECT') d.value = el.value;
  if (rnGuarded(el)) d.guarded = true;
  return d;
};
const rnFind = (t) => {
  if (t.selector) {
    const hits = [];
    const walk = (root) => { for (const e of root.querySelectorAll(t.selector)) hits.push(e); for (const e of root.querySelectorAll('*')) if (e.shadowRoot) walk(e.shadowRoot); };
    try { walk(document); } catch (err) { return { error: 'Bad selector: ' + err.message }; }
    const shown = hits.map((el) => ({ el, r: rnShown(el) })).filter((h) => h.r);
    const h = shown[t.nth || 0];
    if (!h) return { error: shown.length ? 'Only ' + shown.length + ' shown match' + (shown.length === 1 ? 'es' : '') + ' the selector' : 'No shown element matches the selector' };
    return { hit: h, count: shown.length };
  }
  const want = String(t.text).replace(/\\s+/g, ' ').trim().toLowerCase();
  const all = rnControls().map((c) => ({ ...c, tx: rnText(c.el).toLowerCase() }));
  let hits = all.filter((c) => c.tx === want);
  if (!hits.length && !t.exact) hits = all.filter((c) => c.tx.includes(want));
  hits.sort((a, b) => ((b.tx === want) - (a.tx === want)) || (a.r.width * a.r.height - b.r.width * b.r.height));
  const h = hits[t.nth || 0];
  if (!h) return { error: hits.length ? 'Only ' + hits.length + ' controls match "' + t.text + '"' : 'No shown control has the text "' + t.text + '". window_controls lists them' };
  return { hit: h, count: hits.length };
};
`;

// A target in the page: its point, what is there, and whether it is guarded.
function resolveScript(target) {
  return `(() => {${PAGE_HELPERS}
  const t = ${JSON.stringify(target)};
  let x, y, count = 1, el;
  if (t.x !== undefined) {
    x = t.x; y = t.y;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return { error: 'The point ' + x + ', ' + y + ' is outside the window (' + innerWidth + ' x ' + innerHeight + ')' };
  } else {
    const f = rnFind(t);
    if (f.error) return { error: f.error };
    const r = f.hit.r;
    count = f.count;
    x = Math.round(r.left + r.width / 2); y = Math.round(r.top + r.height / 2);
  }
  el = rnAt(x, y);
  if (!el) return { x, y, count, at: null };
  const r = el.getBoundingClientRect();
  return { x, y, count, at: rnDescribe(el, r), guarded: rnGuarded(el) };
})()`;
}

const FOCUS_SCRIPT = `(() => {${PAGE_HELPERS}
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  if (!el || el === document.body) return { none: true };
  return { at: rnDescribe(el, el.getBoundingClientRect()), guarded: rnGuarded(el) };
})()`;

const CONTROLS_SCRIPT = `(() => {${PAGE_HELPERS}
  const list = rnControls().slice(0, 400).map((c) => rnDescribe(c.el, c.r));
  let focus = document.activeElement;
  while (focus && focus.shadowRoot && focus.shadowRoot.activeElement) focus = focus.shadowRoot.activeElement;
  return { size: { width: innerWidth, height: innerHeight }, focused: focus && focus !== document.body ? rnText(focus) || focus.tagName.toLowerCase() : null, controls: list };
})()`;

// Electron's names for keys (accelerator names), by the names an assistant is likely to use.
const KEY_NAMES = {
  enter: 'Enter', return: 'Enter', tab: 'Tab', esc: 'Escape', escape: 'Escape', backspace: 'Backspace', delete: 'Delete', del: 'Delete',
  space: 'Space', up: 'Up', down: 'Down', left: 'Left', right: 'Right', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
  home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert',
};
function keyCodeOf(name) {
  const s = String(name ?? '');
  const k = KEY_NAMES[s.toLowerCase()];
  if (k) return k;
  if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(s)) return s.toUpperCase();
  if (s.length === 1) return s; // a letter, digit or punctuation mark
  return null;
}

// A target is exactly one of: a point with finite x and y, a non-empty text, or a selector.
function checkTarget(t, i) {
  if (!t || typeof t !== 'object') throw new Error(`step ${i + 1}: a target is { x, y }, { text } or { selector }`);
  const point = t.x !== undefined || t.y !== undefined;
  const kinds = [point, t.text !== undefined, t.selector !== undefined].filter(Boolean).length;
  if (kinds !== 1) throw new Error(`step ${i + 1}: a target is one of { x, y }, { text } or { selector }`);
  if (point && !(Number.isFinite(t.x) && Number.isFinite(t.y))) throw new Error(`step ${i + 1}: a point needs both x and y, as numbers`);
  if (t.text !== undefined && !String(t.text).trim()) throw new Error(`step ${i + 1}: an empty text matches nothing`);
  if (t.selector !== undefined && !String(t.selector).trim()) throw new Error(`step ${i + 1}: an empty selector matches nothing`);
}

// Copy, cut and paste by keys (Ctrl+C, X, V, Shift+Insert, Ctrl+Insert, Shift+Delete).
function isClipboardKey(s) {
  const k = String(s.key ?? '').toLowerCase();
  if (s.ctrl && (k === 'c' || k === 'x' || k === 'v' || k === 'insert')) return true;
  if (s.shift && (k === 'insert' || k === 'delete' || k === 'del')) return true;
  return false;
}

/**
 * Makes window_input and window_controls for the host.
 * deps: { windowOfApp(id), log(text), policy(w) -> { deny?, noKeys? } }
 */
function createWindowInput(deps) {
  const { windowOfApp, log } = deps;
  const policy = deps.policy ?? (() => ({}));

  function windowFor(id) {
    const w = windowOfApp(String(id ?? ''));
    if (!w || w.win.isDestroyed()) throw new Error(`No open window "${id}". apps and window_places list them.`);
    if (w.app.prompt || w.app.manifest.id === 'keybind') throw new Error(`"${id}" is one of REDnode's own question windows: only the player answers it.`);
    // The Tools Manager turns tools on and off for assistants and mods: only the player uses it.
    if (w.app.manifest.id === 'toolsmanager') throw new Error('The Tools Manager is for the player only: it decides which tools assistants have.');
    const p = policy(w) ?? {};
    if (p.deny) throw new Error(p.deny);
    w.inputNoKeys = p.noKeys ?? null;
    return w;
  }

  async function controls(id) {
    const w = windowFor(id);
    return w.win.webContents.executeJavaScript(CONTROLS_SCRIPT, true);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function input(who, id, steps) {
    const w = windowFor(id);
    const wc = w.win.webContents;
    if (!Array.isArray(steps) || !steps.length) throw new Error('steps: at least one');
    if (steps.length > MAX_STEPS) throw new Error(`steps: at most ${MAX_STEPS}`);
    const started = Date.now();
    let waited = 0;
    for (const [i, s] of steps.entries()) {
      if (s?.wait !== undefined) {
        const ms = Number(s.wait);
        if (!(ms >= 0 && ms <= MAX_WAIT_MS)) throw new Error(`step ${i + 1}: a wait is 0 to ${MAX_WAIT_MS} ms`);
        waited += ms;
      }
      if (!s || typeof s !== 'object') throw new Error(`step ${i + 1}: not a step`);
      const actions = ['click', 'hover', 'scroll', 'drag', 'type', 'key', 'wait'].filter((k) => s[k] !== undefined);
      if (actions.length !== 1) throw new Error(`step ${i + 1}: one of click, hover, scroll, drag, type, key or wait (${actions.length ? `it has ${actions.join(' and ')}` : 'it has none'})`);
      for (const t of [s.click, s.hover, s.scroll, s.drag?.from, s.drag?.to]) if (t !== undefined) checkTarget(t, i);
      if (s.drag && (s.drag.from === undefined || s.drag.to === undefined)) throw new Error(`step ${i + 1}: a drag has from and to`);
      if (s.type !== undefined) {
        const text = String(s.type);
        if (text.length > MAX_TEXT) throw new Error(`step ${i + 1}: at most ${MAX_TEXT} characters to type`);
        if (/[\u0000-\u001f\u007f]/.test(text)) throw new Error(`step ${i + 1}: type takes printable text: use { key: "Enter" } or { key: "Tab" } for those keys`);
      }
      if ((s.type !== undefined || s.key !== undefined) && w.inputNoKeys) throw new Error(`step ${i + 1}: ${w.inputNoKeys}`);
      if (s.key !== undefined && isClipboardKey(s)) throw new Error(`step ${i + 1}: clipboard keys (copy, cut, paste) are not sent: the clipboard is the player's`);
    }
    if (waited > MAX_TOTAL_MS) throw new Error(`The waits add up to more than ${MAX_TOTAL_MS / 1000} s`);

    const name = who?.name ?? 'an assistant';
    const results = [];
    // While it runs (and a moment after), the window's title-bar Debug and Edit are refused (main.js).
    w.assistInput = (w.assistInput || 0) + 1;
    try {
      return await run();
    } finally {
      setTimeout(() => {
        w.assistInput = Math.max(0, (w.assistInput || 1) - 1);
      }, 500);
    }
    async function run() {
    // guard: refuse a target only the player may change (clicks and drags; a hover or the wheel changes nothing).
    const resolve = async (target, i, guard = true) => {
      if (!target || typeof target !== 'object') throw new Error(`step ${i + 1}: no target (a point { x, y }, { text } or { selector })`);
      const r = await wc.executeJavaScript(resolveScript(target), true);
      if (r.error) throw new Error(`step ${i + 1}: ${r.error}`);
      if (guard && r.guarded) throw new Error(`step ${i + 1}: ${r.at?.text ? `"${r.at.text}"` : 'that control'} is one only the player may change (a permission, the MCP server, an assistant's sign-in or a key)`);
      return r;
    };
    const mods = (s) => [s.ctrl && 'control', s.shift && 'shift', s.alt && 'alt'].filter(Boolean);
    const send = (e) => {
      if (w.win.isDestroyed()) throw new Error('The window closed');
      wc.sendInputEvent(e);
    };

    for (const [i, s] of steps.entries()) {
      if (w.win.isDestroyed()) throw new Error(`step ${i + 1}: the window closed`);
      if (s.wait !== undefined) {
        await sleep(Number(s.wait));
        results.push({ step: i + 1, waited: Number(s.wait) });
      } else if (s.click || s.hover || s.scroll) {
        const target = s.click ?? s.hover ?? s.scroll;
        const r = await resolve(target, i, !!s.click);
        const m = mods(s);
        send({ type: 'mouseMove', x: r.x, y: r.y, modifiers: m });
        if (s.click) {
          const button = s.button === 'right' ? 'right' : s.button === 'middle' ? 'middle' : 'left';
          const times = s.double ? 2 : 1;
          for (let n = 1; n <= times; n++) {
            // The first click may have moved things: check the point again before the second.
            if (n > 1) {
              const again = await wc.executeJavaScript(resolveScript({ x: r.x, y: r.y }), true);
              if (again.guarded) throw new Error(`step ${i + 1}: after the first click, the point is on a control only the player may change`);
            }
            send({ type: 'mouseDown', x: r.x, y: r.y, button, clickCount: n, modifiers: [...m, `${button}ButtonDown`] });
            send({ type: 'mouseUp', x: r.x, y: r.y, button, clickCount: n, modifiers: m });
          }
          results.push({ step: i + 1, clicked: { x: r.x, y: r.y }, button, ...(s.double ? { double: true } : {}), at: r.at, ...(r.count > 1 ? { matches: r.count } : {}) });
        } else if (s.scroll) {
          const delta = Number(s.delta ?? -120);
          send({ type: 'mouseWheel', x: r.x, y: r.y, deltaX: 0, deltaY: delta, modifiers: m });
          results.push({ step: i + 1, scrolled: { x: r.x, y: r.y, delta }, at: r.at });
        } else {
          results.push({ step: i + 1, hovered: { x: r.x, y: r.y }, at: r.at });
        }
      } else if (s.drag) {
        const from = await resolve(s.drag.from, i);
        const to = await resolve(s.drag.to, i, false);
        const m = mods(s);
        const n = Math.max(2, Math.min(60, Number(s.drag.steps) || 12));
        send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: m });
        send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [...m, 'leftButtonDown'] });
        for (let k = 1; k <= n; k++) {
          const x = Math.round(from.x + ((to.x - from.x) * k) / n);
          const y = Math.round(from.y + ((to.y - from.y) * k) / n);
          send({ type: 'mouseMove', x, y, modifiers: [...m, 'leftButtonDown'] });
          await sleep(16);
        }
        send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: m });
        results.push({ step: i + 1, dragged: { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } }, at: from.at });
      } else if (s.type !== undefined || s.key !== undefined) {
        // Keys go to the focused element: never a guarded one (a key field, say).
        const f = await wc.executeJavaScript(FOCUS_SCRIPT, true);
        if (f.guarded) throw new Error(`step ${i + 1}: the focused field is one only the player may change`);
        w.win.focusOnWebView();
        if (s.type !== undefined) {
          for (const ch of String(s.type)) send({ type: 'char', keyCode: ch });
          results.push({ step: i + 1, typed: String(s.type).length, into: f.none ? null : f.at });
        } else {
          const keyCode = keyCodeOf(s.key);
          if (!keyCode) throw new Error(`step ${i + 1}: unknown key "${s.key}" (Enter, Tab, Esc, Backspace, Delete, Space, the arrows, Home, End, PageUp, PageDown, F1 to F24, or one character)`);
          const m = mods(s);
          send({ type: 'keyDown', keyCode, modifiers: m });
          // A printable key without Ctrl or Alt types its character too, as a keyboard does.
          if (keyCode.length === 1 && !s.ctrl && !s.alt) send({ type: 'char', keyCode: s.shift ? keyCode.toUpperCase() : keyCode, modifiers: m });
          if (keyCode === 'Space' && !s.ctrl && !s.alt) send({ type: 'char', keyCode: ' ', modifiers: m });
          // Enter presses a focused button and submits a form on its character, as a keyboard sends.
          if (keyCode === 'Enter' && !s.ctrl && !s.alt) send({ type: 'char', keyCode: '\r', modifiers: m });
          send({ type: 'keyUp', keyCode, modifiers: m });
          results.push({ step: i + 1, key: [...m, keyCode].join('+'), into: f.none ? null : f.at });
        }
      } else {
        throw new Error(`step ${i + 1}: one of click, hover, scroll, drag, type, key or wait`);
      }
      if (Date.now() - started > MAX_TOTAL_MS + 5000) throw new Error(`step ${i + 1}: the steps took over a minute`);
      await sleep(30); // let the page react before the next step reads it
    }
    log(`Window input: ${name} sent ${steps.length} step${steps.length === 1 ? '' : 's'} to ${id}`);
    return { window: id, steps: results, ms: Date.now() - started };
    }
  }

  return { input, controls };
}

module.exports = { createWindowInput, keyCodeOf };
