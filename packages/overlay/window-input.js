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
// request, Editor request). A control in a page may carry data-rn-guard="<box>": the test session
// box it needs (0.106.0): look, mods, code, saves or agent; "player" (or no value) is the player's
// alone in any session (the MCP server and sign-ins, Keys). The innermost guard over a control
// counts, so a box's area may hold a control that needs a stronger one, or one marked "look".
// Outside a test session no box is given, so every guarded control is refused. The check runs
// twice: here, before each event is sent, and in the page itself (preload.js) as each event
// arrives, so a page that changed between the two still refuses it.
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
// The box the innermost data-rn-guard over an element names ("" is "player"), or null. kind
// "dblclick" or "key" first reads data-rn-guard-dblclick or data-rn-guard-key at each element.
const rnNeedUp = (el, kind) => {
  const k = kind ? 'data-rn-guard-' + kind : null;
  for (let e = el; e; e = rnUp(e)) {
    if (!e.hasAttribute) continue;
    if (k && e.hasAttribute(k)) return e.getAttribute(k) || 'player';
    if (e.hasAttribute('data-rn-guard')) return e.getAttribute('data-rn-guard') || 'player';
  }
  return null;
};
// A label (or anything inside one) whose control is guarded needs that control's box too, since
// a click on it changes that control: both boxes, joined with "+" (refusal() checks each).
const rnNeed = (el, kind) => {
  const needs = new Set();
  const own = rnNeedUp(el, kind);
  if (own) needs.add(own);
  for (let e = el; e; e = rnUp(e)) if (e.tagName === 'LABEL' && e.control) { const c = rnNeedUp(e.control); if (c) needs.add(c); }
  if (needs.size > 1) needs.delete('look');
  return needs.size ? [...needs].join('+') : null;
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
  if (el.matches('input,textarea') && (el.type === 'password' || String(rnNeed(el) ?? '').split('+').includes('player'))) return el.value ? '(hidden, ' + el.value.length + ' characters)' : (el.placeholder || '');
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
  const need = rnNeed(el);
  if (need && need !== 'look') d.guarded = need;
  const drop = rnNeedUp(el, 'drop');
  if (drop && drop !== need) d.drop = drop;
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
function resolveScript(target, kind = null) {
  return `(() => {${PAGE_HELPERS}
  const t = ${JSON.stringify(target)};
  const kind = ${JSON.stringify(kind)};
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
  return { x, y, count, at: rnDescribe(el, r), need: rnNeed(el, kind) };
})()`;
}

const FOCUS_SCRIPT = `(() => {${PAGE_HELPERS}
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  if (!el || el === document.body) return { none: true, need: rnNeed(document.body, 'key') };
  return { at: rnDescribe(el, el.getBoundingClientRect()), need: rnNeed(el, 'key') };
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

// What each box covers, for the words of a refusal.
const BOX_WORDS = {
  look: 'Look round REDnode',
  mods: 'Change mods and settings',
  code: 'Run code',
  saves: 'Saves',
  agent: 'REDagent and other assistants',
};
/** Why a control (or a window) that needs `need` ("mods", or "mods+code") is refused with `boxes`, or null when allowed. */
function refusal(need, boxes) {
  if (!need) return null;
  for (const n of String(need).split('+')) {
    if (n === 'player' || !BOX_WORDS[n]) return "only the player may change it, in any test session (the MCP server, an assistant's sign-in, a key, or what decides an assistant's own reach)";
    if (!boxes.has(n)) return `it needs the test session's "${BOX_WORDS[n]}" box, which the player did not tick${boxes.size ? '' : ' (no test session runs for you: test_session_start asks for one)'}`;
  }
  return null;
}

/**
 * Makes window_input and window_controls for the host.
 * deps: { windowOfApp(id), log(text), policy(w, boxes) -> { deny?, need? }, guard(w, boxes, on) -> Promise<boolean> }
 * boxes: the test session's boxes for the caller (a Set; empty with no session).
 */
function createWindowInput(deps) {
  const { windowOfApp, log } = deps;
  const policy = deps.policy ?? (() => ({}));

  function windowFor(id, boxes) {
    const w = windowOfApp(String(id ?? ''));
    if (!w || w.win.isDestroyed()) throw new Error(`No open window "${id}". apps and window_places list them.`);
    if (w.app.prompt) throw new Error(`"${id}" is one of REDnode's own question windows: only the player answers it.`);
    const p = policy(w, boxes) ?? {};
    if (p.deny) throw new Error(p.deny);
    const why = refusal(p.need, boxes);
    if (why) throw new Error(`"${p.name ?? id}": ${why}.`);
    return w;
  }

  async function controls(id, boxesNow = new Set()) {
    const boxes = typeof boxesNow === 'function' ? boxesNow() : boxesNow;
    const w = windowFor(id, boxes);
    return w.win.webContents.executeJavaScript(CONTROLS_SCRIPT, true);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // boxes: a Set, or a function answering the caller's boxes now (read again before each step, so
  // a session that ends during a call ends its reach at the next step).
  async function input(who, id, steps, boxesNow = new Set()) {
    const getBoxes = typeof boxesNow === 'function' ? boxesNow : () => boxesNow;
    let boxes = getBoxes();
    const w = windowFor(id, boxes);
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
      if (s.key !== undefined && isClipboardKey(s)) throw new Error(`step ${i + 1}: clipboard keys (copy, cut, paste) are not sent: the clipboard is the player's`);
    }
    if (waited > MAX_TOTAL_MS) throw new Error(`The waits add up to more than ${MAX_TOTAL_MS / 1000} s`);

    const name = who?.name ?? 'an assistant';
    const results = [];
    // One call at a time per window: the page's guard holds one set of boxes.
    if (w.assistBusy) throw new Error(`Another window_input runs in "${id}": wait for its answer`);
    w.assistBusy = true;
    // While it runs (and a moment after), the window's title-bar Debug and Edit are refused, and the
    // host refuses changes the call's boxes do not cover (main.js reads assistInput and assistBoxes).
    w.assistInput = (w.assistInput || 0) + 1;
    w.assistBoxes = boxes;
    // The page's own guard (preload.js) checks every event as it arrives, for the same boxes.
    let guarded = false;
    let guardAt = 0;
    const guardOn = async () => {
      guarded = deps.guard ? await deps.guard(w, boxes, true) : true;
      if (!guarded) throw new Error('The window did not take its input guard: nothing more was sent. Try again in a moment');
      guardAt = Date.now();
    };
    try {
      await guardOn();
      return await run();
    } finally {
      w.assistBusy = false;
      // A moment after the last event, so that events still on their way are checked too.
      setTimeout(() => {
        w.assistInput = Math.max(0, (w.assistInput || 1) - 1);
        if (!w.assistInput) w.assistBoxes = null;
        if (guarded && deps.guard && !w.assistInput) deps.guard(w, boxes, false).catch(() => {});
      }, 500);
    }
    async function run() {
    // guard: refuse a target only the player may change (clicks and drags; a hover or the wheel changes nothing).
    const resolve = async (target, i, guard = true, kind = null) => {
      if (!target || typeof target !== 'object') throw new Error(`step ${i + 1}: no target (a point { x, y }, { text } or { selector })`);
      const r = await wc.executeJavaScript(resolveScript(target, kind), true);
      if (r.error) throw new Error(`step ${i + 1}: ${r.error}`);
      const why = guard ? refusal(r.need, boxes) : null;
      if (why) throw new Error(`step ${i + 1}: ${r.at?.text ? `"${r.at.text}"` : 'that control'} is refused: ${why}`);
      return r;
    };
    const mods = (s) => [s.ctrl && 'control', s.shift && 'shift', s.alt && 'alt'].filter(Boolean);
    // An event over a frame in another process goes through the window's router, as the
    // player's own do (deps.route, main.js); true then, so the step's answer can say so.
    const held = new Set();
    let stepFramed = false;
    const send = async (e) => {
      if (w.win.isDestroyed()) throw new Error('The window closed');
      if (e.type === 'mouseDown') held.add(e.button);
      else if (e.type === 'mouseUp') held.delete(e.button);
      if (deps.route && (await deps.route(w, e, held))) {
        stepFramed = true;
        return true;
      }
      if (w.win.isDestroyed()) throw new Error('The window closed');
      wc.sendInputEvent(e);
      return false;
    };

    for (const [i, s] of steps.entries()) {
      if (w.win.isDestroyed()) throw new Error(`step ${i + 1}: the window closed`);
      stepFramed = false;
      // The session may have ended, or changed, since the last step.
      const nowBoxes = getBoxes();
      if (nowBoxes.size !== boxes.size || [...nowBoxes].some((b) => !boxes.has(b))) {
        boxes = nowBoxes;
        w.assistBoxes = boxes;
        windowFor(id, boxes);
        await guardOn();
      }
      if (Date.now() - guardAt > 45000) await guardOn();
      if (s.wait !== undefined) {
        await sleep(Number(s.wait));
        results.push({ step: i + 1, waited: Number(s.wait) });
      } else if (s.click || s.hover || s.scroll) {
        const target = s.click ?? s.hover ?? s.scroll;
        const r = await resolve(target, i, !!s.click, s.click && s.double ? 'dblclick' : null);
        const m = mods(s);
        await send({ type: 'mouseMove', x: r.x, y: r.y, modifiers: m });
        if (s.click) {
          const button = s.button === 'right' ? 'right' : s.button === 'middle' ? 'middle' : 'left';
          const times = s.double ? 2 : 1;
          for (let n = 1; n <= times; n++) {
            // The first click may have moved things: check the point again before the second.
            if (n > 1) {
              const again = await wc.executeJavaScript(resolveScript({ x: r.x, y: r.y }, 'dblclick'), true);
              const why = refusal(again.need, boxes);
              if (why) throw new Error(`step ${i + 1}: after the first click, the point is on a control that is refused: ${why}`);
            }
            await send({ type: 'mouseDown', x: r.x, y: r.y, button, clickCount: n, modifiers: [...m, `${button}ButtonDown`] });
            await send({ type: 'mouseUp', x: r.x, y: r.y, button, clickCount: n, modifiers: m });
          }
          results.push({ step: i + 1, clicked: { x: r.x, y: r.y }, button, ...(s.double ? { double: true } : {}), at: r.at, ...(r.count > 1 ? { matches: r.count } : {}) });
        } else if (s.scroll) {
          const delta = Number(s.delta ?? s.scroll?.delta ?? s.scroll?.dy ?? -120);
          await send({ type: 'mouseWheel', x: r.x, y: r.y, deltaX: 0, deltaY: delta, modifiers: m });
          results.push({ step: i + 1, scrolled: { x: r.x, y: r.y, delta }, at: r.at });
        } else {
          results.push({ step: i + 1, hovered: { x: r.x, y: r.y }, at: r.at });
        }
      } else if (s.drag) {
        const from = await resolve(s.drag.from, i);
        const to = await resolve(s.drag.to, i, true, 'drop');
        const m = mods(s);
        const n = Math.max(2, Math.min(60, Number(s.drag.steps) || 12));
        await send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: m });
        await send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [...m, 'leftButtonDown'] });
        for (let k = 1; k <= n; k++) {
          const x = Math.round(from.x + ((to.x - from.x) * k) / n);
          const y = Math.round(from.y + ((to.y - from.y) * k) / n);
          await send({ type: 'mouseMove', x, y, modifiers: [...m, 'leftButtonDown'] });
          await sleep(16);
        }
        await send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: m });
        results.push({ step: i + 1, dragged: { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } }, at: from.at });
      } else if (s.type !== undefined || s.key !== undefined) {
        // Keys go to the focused element: never a guarded one (a key field, say).
        const f = await wc.executeJavaScript(FOCUS_SCRIPT, true);
        const why = refusal(f.need, boxes);
        if (why) throw new Error(`step ${i + 1}: the focused field is refused: ${why}`);
        w.win.focusOnWebView();
        if (s.type !== undefined) {
          for (const ch of String(s.type)) await send({ type: 'char', keyCode: ch });
          results.push({ step: i + 1, typed: String(s.type).length, into: f.none ? null : f.at });
        } else {
          const keyCode = keyCodeOf(s.key);
          if (!keyCode) throw new Error(`step ${i + 1}: unknown key "${s.key}" (Enter, Tab, Esc, Backspace, Delete, Space, the arrows, Home, End, PageUp, PageDown, F1 to F24, or one character)`);
          const m = mods(s);
          await send({ type: 'keyDown', keyCode, modifiers: m });
          // A printable key without Ctrl or Alt types its character too, as a keyboard does.
          if (keyCode.length === 1 && !s.ctrl && !s.alt) await send({ type: 'char', keyCode: s.shift ? keyCode.toUpperCase() : keyCode, modifiers: m });
          if (keyCode === 'Space' && !s.ctrl && !s.alt) await send({ type: 'char', keyCode: ' ', modifiers: m });
          // Enter presses a focused button and submits a form on its character, as a keyboard sends.
          if (keyCode === 'Enter' && !s.ctrl && !s.alt) await send({ type: 'char', keyCode: '\r', modifiers: m });
          await send({ type: 'keyUp', keyCode, modifiers: m });
          results.push({ step: i + 1, key: [...m, keyCode].join('+'), into: f.none ? null : f.at });
        }
      } else {
        throw new Error(`step ${i + 1}: one of click, hover, scroll, drag, type, key or wait`);
      }
      if (Date.now() - started > MAX_TOTAL_MS + 5000) throw new Error(`step ${i + 1}: the steps took over a minute`);
      // The step reached a page inside a frame (an <iframe> from another address).
      if (stepFramed && results.length) results[results.length - 1].inFrame = true;
      await sleep(30); // let the page react before the next step reads it
    }
    log(`Window input: ${name} sent ${steps.length} step${steps.length === 1 ? '' : 's'} to ${id}${boxes.size ? ` (test session boxes: ${[...boxes].join(', ')})` : ''}`);
    return { window: id, steps: results, ms: Date.now() - started };
    }
  }

  return { input, controls };
}

module.exports = { createWindowInput, keyCodeOf, refusal, BOX_WORDS };
