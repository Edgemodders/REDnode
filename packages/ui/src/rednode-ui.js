/*
 * @rednode/ui: web components for REDnode overlay apps.
 *
 * Load it with a classic script tag. The overlay host serves it to every app:
 *   <script src="rednode://ui/rednode-ui.js"></script>
 *
 * Then write UI as markup:
 *   <rn-window title="Weather control" draggable>
 *     <rn-toggle label="Freeze time"></rn-toggle>
 *     <rn-button sound="ui_menu_onpress">Apply</rn-button>
 *   </rn-window>
 *
 * Themes: put theme="rednode" (the default), theme="hud" (HUD red) or
 * theme="edge" (EDGE, solid yellow title bars) on any element; everything inside
 * it follows. The old names "game" and "yellow" still work. Themes are CSS custom properties
 * named --rn-*. The player picks a theme for every window in the launcher; an
 * app's own theme attribute wins inside its element.
 *
 * Every component uses an open shadow root, so app CSS cannot break it, and the
 * overlay host can find drag handles inside it. See packages/ui/README.md.
 */
(() => {
  'use strict';
  if (window.RednodeUI) return;

  // ---------- themes and fonts ----------

  const THEMES = `
:root, [theme="rednode"] {
  --rn-bg: rgba(8, 9, 13, .9);
  --rn-panel: rgba(16, 19, 27, .92);
  --rn-panel-2: rgba(21, 25, 37, .96);
  --rn-line: #262c3d;
  --rn-fg: #e3e6ee;
  --rn-dim: #8a93a8;
  --rn-accent: #fcee0a;
  --rn-accent-2: #19f3ff;
  --rn-on-accent: #08090d;
  --rn-danger: #ff2a52;
  --rn-ok: #5dffa1;
  --rn-display: "Chakra Petch", "Arial Narrow", sans-serif;
  --rn-body: "Rajdhani", "Segoe UI", sans-serif;
  --rn-mono: "JetBrains Mono", "Consolas", monospace;
  --rn-cut: 12px;
  --rn-glow: none;
  --rn-title-case: uppercase;
  /* Window title bars: a tint of the accent, normal text. */
  --rn-title-bg: linear-gradient(90deg, color-mix(in srgb, var(--rn-accent) 14%, transparent), transparent 60%);
  --rn-title-bg-dim: var(--rn-title-bg);
  --rn-title-fg: var(--rn-fg);
  --rn-title-dim: var(--rn-dim);
  --rn-title-ok: var(--rn-ok);
  --rn-title-mark: var(--rn-accent);
  --rn-title-line: var(--rn-line);
  --rn-title-hover-bg: var(--rn-accent);
  --rn-title-hover-fg: var(--rn-on-accent);
  /* Scrollbars: thin, a quiet thumb that lights up on hover. */
  --rn-scroll-thumb: color-mix(in srgb, var(--rn-dim) 40%, transparent);
  --rn-scroll-thumb-hover: var(--rn-accent-2);
}
[theme="hud"], [theme="game"] {
  --rn-bg: rgba(12, 6, 8, .86);
  --rn-panel: rgba(24, 9, 11, .88);
  --rn-panel-2: rgba(48, 14, 17, .92);
  --rn-line: rgba(255, 97, 88, .38);
  --rn-fg: #f2e4e2;
  --rn-dim: #c97670;
  --rn-accent: #ff6158;
  --rn-accent-2: #5ef6ff;
  --rn-on-accent: #160708;
  --rn-danger: #ff2a52;
  --rn-ok: #5ef6ff;
  --rn-display: "Rajdhani", "Arial Narrow", sans-serif;
  --rn-body: "Rajdhani", "Segoe UI", sans-serif;
  --rn-mono: "JetBrains Mono", "Consolas", monospace;
  --rn-cut: 8px;
  --rn-glow: 0 0 12px rgba(255, 97, 88, .45);
  --rn-title-case: uppercase;
  /* Window title bars: a tint of the accent, normal text. */
  --rn-title-bg: linear-gradient(90deg, color-mix(in srgb, var(--rn-accent) 14%, transparent), transparent 60%);
  --rn-title-bg-dim: var(--rn-title-bg);
  --rn-title-fg: var(--rn-fg);
  --rn-title-dim: var(--rn-dim);
  --rn-title-ok: var(--rn-ok);
  --rn-title-mark: var(--rn-accent);
  --rn-title-line: var(--rn-line);
  --rn-title-hover-bg: var(--rn-accent);
  --rn-title-hover-fg: var(--rn-on-accent);
  --rn-scroll-thumb: color-mix(in srgb, var(--rn-accent) 40%, transparent);
  --rn-scroll-thumb-hover: var(--rn-accent);
}
[theme="edge"], [theme="yellow"] {
  --rn-bg: rgba(8, 9, 13, .9);
  --rn-panel: rgba(16, 19, 27, .92);
  --rn-panel-2: rgba(21, 25, 37, .96);
  --rn-line: #262c3d;
  --rn-fg: #e3e6ee;
  --rn-dim: #8a93a8;
  --rn-accent: #fcee0a;
  --rn-accent-2: #19f3ff;
  --rn-on-accent: #08090d;
  --rn-danger: #ff2a52;
  --rn-ok: #5dffa1;
  --rn-display: "Chakra Petch", "Arial Narrow", sans-serif;
  --rn-body: "Rajdhani", "Segoe UI", sans-serif;
  --rn-mono: "JetBrains Mono", "Consolas", monospace;
  --rn-cut: 12px;
  --rn-glow: none;
  --rn-title-case: uppercase;
  /* Window title bars: solid yellow with dark text. */
  --rn-title-bg: #fcee0a;
  --rn-title-bg-dim: #8f8710;
  --rn-title-fg: #08090d;
  --rn-title-dim: rgba(8, 9, 13, .62);
  --rn-title-ok: #08090d;
  --rn-title-mark: #08090d;
  --rn-title-line: rgba(8, 9, 13, .4);
  --rn-title-hover-bg: #08090d;
  --rn-title-hover-fg: #fcee0a;
  --rn-scroll-thumb: color-mix(in srgb, var(--rn-accent) 45%, transparent);
  --rn-scroll-thumb-hover: var(--rn-accent);
}
/* Every scrollbar on the page, not only those inside the kit's components. */
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--rn-scroll-thumb); }
::-webkit-scrollbar-thumb:hover { background: var(--rn-scroll-thumb-hover); }
::-webkit-scrollbar-button { display: none; }
/* A window title bar's menu (rn-window): the overflow and the list of spaces.
   It floats over the page, so a short window does not cut it off. */
.rn-window-menu { position: fixed; z-index: 2147483000; min-width: 190px; max-height: calc(100vh - 8px); overflow: auto;
  padding: 4px; box-sizing: border-box; background: var(--rn-panel-2); border: 1px solid var(--rn-accent);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .5); font: 500 15px var(--rn-body); color: var(--rn-fg); }
.rn-window-menu button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 10px; width: 100%;
  padding: 6px 8px; cursor: pointer; }
.rn-window-menu button:hover, .rn-window-menu button:focus-visible { background: color-mix(in srgb, var(--rn-accent) 18%, transparent); }
.rn-window-menu svg { width: 13px; height: 13px; flex: none; color: var(--rn-dim); }
.rn-window-menu .rn-head { padding: 6px 8px 4px; font: 500 11px var(--rn-mono); letter-spacing: .14em; text-transform: uppercase; color: var(--rn-dim); }
.rn-window-menu .rn-on { margin-left: auto; color: var(--rn-accent); font: 12px var(--rn-mono); }
.rn-window-menu hr { border: 0; border-top: 1px solid var(--rn-line); margin: 4px 0; }
/* rn-select's list. It floats over the page, like the title-bar menu, since a page's own <select>
   draws its list as a pop-up of its own, which pages drawn offscreen do not show. */
rn-option { display: none; }
.rn-select-list { position: fixed; z-index: 2147483000; overflow-y: auto; padding: 3px 0; box-sizing: border-box;
  background: var(--rn-panel-2); border: 1px solid var(--rn-accent); box-shadow: 0 8px 24px rgba(0, 0, 0, .5);
  font: 500 15px var(--rn-body); color: var(--rn-fg); }
.rn-select-list .rn-opt { display: flex; align-items: center; gap: 8px; box-sizing: border-box; min-height: 30px; padding: 4px 10px;
  border-left: 3px solid transparent; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rn-select-list .rn-opt[data-active] { background: color-mix(in srgb, var(--rn-accent-2) 16%, transparent); }
.rn-select-list .rn-opt[aria-selected="true"] { border-left-color: var(--rn-accent); color: var(--rn-accent); }
.rn-select-list .rn-opt[aria-disabled="true"] { opacity: .4; cursor: default; }`;

  // Icons for a window's title-bar actions.
  const ACTION_ICONS = {
    space: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="4.5" width="9" height="9"/><path d="M5.5 4.5V1.5h9v9h-4"/></svg>',
    rollup: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 10l5-5 5 5"/></svg>',
    rolldown: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 6l5 5 5-5"/></svg>',
    pin: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6 1.5h4l-.5 5 2.5 2.5H4L6.5 6.5z M8 9v5.5"/></svg>',
    reset: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="5"/><path d="M8 1v3M8 12v3M1 8h3M12 8h3"/></svg>',
    debug: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="5" y="5" width="6" height="8" rx="3"/><path d="M6 5V3.5h4V5M5 8H2m12 0h-3M5 11H2.5m11 0H11M5.5 6 3 4m7.5 2L13 4M8 7v6"/></svg>',
    more: '<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>',
    // For an app's own title-bar buttons (rn-window's titleButtons).
    key: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="5" cy="8" r="3"/><path d="M8 8h6.5M12 8v2.5M14.5 8v2"/></svg>',
    settings: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/></svg>',
    back: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 3L5 8l5 5"/></svg>',
    refresh: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3"/></svg>',
    help: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6"/><path d="M6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1V10"/><circle cx="8" cy="12" r=".4" fill="currentColor"/></svg>',
    info: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6"/><path d="M8 7v4.5"/><circle cx="8" cy="4.8" r=".4" fill="currentColor"/></svg>',
    add: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 2.5v11M2.5 8h11"/></svg>',
    edit: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 13.5l.6-3L10.5 3l2.5 2.5-7.4 7.4zM9 4.5L11.5 7"/></svg>',
    search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="7" cy="7" r="4.5"/><path d="M10.3 10.3L14 14"/></svg>',
    list: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5.5 4h8.5M5.5 8h8.5M5.5 12h8.5M2 4h1M2 8h1M2 12h1"/></svg>',
    home: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 7.5L8 2.5l6 5M3.5 6.5v7h9v-7"/></svg>',
  };
  // The icons an app may name for its own title-bar buttons.
  const BUTTON_ICONS = ['key', 'settings', 'back', 'refresh', 'help', 'info', 'add', 'edit', 'search', 'list', 'home', 'pin', 'reset', 'space'];

  function installGlobals() {
    if (document.getElementById('rn-ui-globals')) return;
    const fonts = document.createElement('link');
    fonts.rel = 'stylesheet';
    fonts.href =
      'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=Rajdhani:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap';
    const style = document.createElement('style');
    style.id = 'rn-ui-globals';
    style.textContent = THEMES;
    document.head.append(fonts, style);
  }
  installGlobals();

  // The player's theme, chosen in the REDnode launcher, applies to the whole page.
  // An app that sets theme="..." on its <html> keeps its own; theme on an inner
  // element, such as <body>, still wins inside that element.
  const appTheme = document.documentElement.getAttribute('theme');
  function applyPlayerTheme(theme) {
    if (!appTheme && typeof theme === 'string' && theme) document.documentElement.setAttribute('theme', theme);
  }
  // Developer mode (the launcher's switch) shows a debug button on every rn-window.
  function applyDeveloper(on) {
    document.documentElement.toggleAttribute('rn-developer', !!on && !!window.rednode?.debug);
  }
  // Tooltips (the launcher's switch): off, the kit draws none for title attributes.
  function applyTooltips(on) {
    document.documentElement.toggleAttribute('rn-no-tips', on === false);
    if (on === false) hideTip();
  }
  window.rednode?.state?.().then((s) => {
    applyPlayerTheme(s?.theme);
    applyDeveloper(s?.developer);
    applyTooltips(s?.tooltips);
  }, () => {});
  window.rednode?.on?.((m) => {
    if (m.event === 'theme') applyPlayerTheme(m.theme);
    if (m.event === 'developer') applyDeveloper(m.on);
    if (m.event === 'tooltips') applyTooltips(m.on);
  });

  // ---------- shared helpers ----------

  const BASE = `
:host { box-sizing: border-box; color: var(--rn-fg); font-family: var(--rn-body); font-size: 16px; }
:host([hidden]) { display: none !important; }
*, *::before, *::after { box-sizing: border-box; }
:focus { outline: none; }
:focus-visible { outline: 2px solid var(--rn-accent-2); outline-offset: 2px; }
.label { font: 600 12px var(--rn-mono); letter-spacing: .12em; text-transform: uppercase; color: var(--rn-dim); }
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--rn-scroll-thumb); }
::-webkit-scrollbar-thumb:hover { background: var(--rn-scroll-thumb-hover); }
::-webkit-scrollbar-button { display: none; }`;

  /** Plays a UI sound through the game, if the app runs in the overlay host. Never throws. */
  function playSound(name) {
    if (!name || !window.rednode?.call) return;
    window.rednode.call('audio.play', { name }).catch(() => {});
  }

  function soundFor(el, kind) {
    return el.getAttribute(kind === 'hover' ? 'hover-sound' : 'sound') || RednodeUI.sounds[kind] || null;
  }

  class Base extends HTMLElement {
    constructor(css, html) {
      super();
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${BASE}${css}</style>${html}`;
    }
    $(sel) {
      return this.shadowRoot.querySelector(sel);
    }
    emit(type, detail) {
      this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    }
    bool(name) {
      return this.hasAttribute(name) && this.getAttribute(name) !== 'false';
    }
    num(name, fallback) {
      const v = parseFloat(this.getAttribute(name));
      return Number.isFinite(v) ? v : fallback;
    }
  }

  // ---------- rn-window ----------

  class RnWindow extends Base {
    static observedAttributes = ['title', 'draggable', 'closable', 'no-rollup', 'no-debug', 'no-space', 'drawer'];
    constructor() {
      super(
        `
:host { display: flex; flex-direction: column; position: relative; min-width: 160px;
  background: var(--rn-bg); border: 1px solid color-mix(in srgb, var(--rn-accent) 55%, transparent);
  box-shadow: var(--rn-glow);
  clip-path: polygon(0 0, calc(100% - var(--rn-cut)) 0, 100% var(--rn-cut), 100% 100%, var(--rn-cut) 100%, 0 calc(100% - var(--rn-cut))); }
:host(.unfocused) { border-color: color-mix(in srgb, var(--rn-accent) 20%, transparent); }
header { display: flex; align-items: center; gap: 10px; padding: 9px 12px 8px 14px;
  border-bottom: 1px solid var(--rn-line); background: var(--rn-title-bg); color: var(--rn-title-fg);
  /* Status text in the title bar (the status slot) follows the title colors. */
  --rn-dim: var(--rn-title-dim); --rn-ok: var(--rn-title-ok); }
:host(.unfocused) header { background: var(--rn-title-bg-dim); }
/* Only the title area is the drag handle, so controls in the status slot stay clickable. */
.grip { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; align-self: stretch; }
.grip[data-rednode-drag], .grip.moves { cursor: move; }
.mark { width: 8px; height: 8px; background: var(--rn-title-mark); flex: none; }
:host(.unfocused) .mark { background: var(--rn-dim); }
h1 { margin: 0; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 700 15px var(--rn-display); letter-spacing: .1em; text-transform: var(--rn-title-case); }
/* The app's version, dimmed beside the title (the launcher's Versions in title bars). */
.ver { flex: none; margin-left: -2px; font: 11px var(--rn-mono); letter-spacing: .04em; color: var(--rn-title-dim); opacity: .7; white-space: nowrap; }
.ver[hidden] { display: none; }
.close, .act { width: 22px; height: 22px; display: grid; place-items: center; padding: 0; flex: none; border: 1px solid var(--rn-title-line);
  background: transparent; color: var(--rn-title-dim); font: 14px var(--rn-mono); cursor: pointer; }
.close[hidden] { display: none; }
.close:hover, .act:hover, .act[aria-expanded="true"] { color: var(--rn-title-hover-fg); background: var(--rn-title-hover-bg); border-color: var(--rn-title-hover-bg); }
.act.on { color: var(--rn-title-mark); }
.act svg { width: 13px; height: 13px; }
/* An app's title-bar button with no icon: its label, short. */
.act.text { width: auto; max-width: 120px; padding: 0 7px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font: 600 12px var(--rn-display); letter-spacing: .08em; text-transform: uppercase; }
/* Close and up to three actions, right to left; more than three: the overflow on the far left. */
.actions { display: flex; align-items: center; gap: 6px; }
.actions:empty { display: none; }
.body { flex: 1; min-height: 0; overflow: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
footer:empty { display: none; }
/* Rolled up: only the title bar shows; the rest of the page is transparent and clicks through. */
:host([rolled]) .body, :host([rolled]) footer { display: none; }
/* Pages often stretch a window to the page (inset: 0); rolled up it takes only its title's height. */
:host([rolled]) { bottom: auto !important; height: auto !important; min-height: 0 !important; }
:host([rolled]) header { border-bottom: 0; }
:host([rolled]) .mark { background: transparent; box-shadow: inset 0 0 0 2px var(--rn-title-mark); }
/* A resizable window's grip, in the corner the frame does not cut. */
.resize { position: absolute; right: 0; bottom: 0; width: 18px; height: 18px; z-index: 2; cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 0 55%, var(--rn-dim) 55% 61%, transparent 61% 72%, var(--rn-dim) 72% 78%, transparent 78% 89%, var(--rn-dim) 89% 95%, transparent 95%); }
.resize:hover, .resize.on { background: linear-gradient(135deg, transparent 0 55%, var(--rn-accent) 55% 61%, transparent 61% 72%, var(--rn-accent) 72% 78%, transparent 78% 89%, var(--rn-accent) 89% 95%, transparent 95%); }
.resize[hidden], :host([rolled]) .resize { display: none; }
/* Hidden by the app's key on a page that fills the screen: the page's own view stays (0.67.1). */
:host([key-hidden]) { display: none !important; }`,
        `<header part="titlebar"><span class="grip"><span class="mark"></span><h1></h1><span class="ver" hidden></span></span><slot name="status"></slot><span class="actions"></span><button class="close" hidden aria-label="Close">✕</button></header>
<div class="body" part="body"><slot></slot></div><footer><slot name="footer"></slot></footer><div class="resize" part="resize" hidden title="Drag to resize"></div>`,
      );
      this.setupResize();
      this.setupMove();
      this.$('.close').addEventListener('click', () => {
        playSound(soundFor(this, 'press'));
        const ev = new CustomEvent('close', { cancelable: true, bubbles: true, composed: true });
        if (!this.dispatchEvent(ev)) return; // the app handles it
        // The page's only window: close the app, as the launcher's switch does, so the
        // launcher shows it off and can open it again. Otherwise (a drawer, or one of
        // several windows) hide this window.
        if (window.rednode?.close && this.isMain()) window.rednode.close();
        else this.hidden = true;
      });
      // Title-bar actions (move to space, roll up, pin to HUD, reset position, debug) need
      // what the overlay host knows about this window; they follow its changes.
      this._info = null;
      window.rednode?.windowInfo?.().then(
        (info) => {
          this._info = info;
          this.updateGrip();
          this.updateVersion();
          this.renderActions();
        },
        () => {},
      );
      // Dim the title when the overlay window loses focus. A double-click on the
      // title bar rolls the window up to its title bar; the REDnode plugin sees
      // presses on drag handles first and reports the double-click.
      window.rednode?.on?.((m) => {
        if (m.event === 'focus') this.classList.toggle('unfocused', !m.focused);
        if (m.event === 'window-info') {
          this._info = m.info;
          this.updateGrip();
          this.updateVersion();
          this.renderActions();
        }
        if (m.event === 'developer') this.renderActions();
        if (m.event === 'title-dblclick') {
          const r = this.$('header').getBoundingClientRect();
          if (m.x >= r.left && m.x < r.right && m.y >= r.top && m.y < r.bottom) this.toggleRollup();
        }
      });
      // Outside the game (the host's --window mode), a real double-click does the same.
      this.$('header').addEventListener('dblclick', (e) => {
        if (!e.target.closest?.('.close, .act')) this.toggleRollup();
      });
    }
    connectedCallback() {
      this.restoreRollup();
      this.renderActions();
    }
    disconnectedCallback() {
      this.closeMenu();
    }

    // Whether this is the page's only window. A drawer (the `drawer` attribute: a panel that
    // belongs to the main window, such as a settings drawer beside it) does not count.
    // The app's version beside the title, on the page's first window only (not drawers, nor
    // the other panels of a full-screen page), unless the launcher's switch is off.
    updateVersion() {
      const ver = this.$('.ver');
      const v = this._info?.version;
      const first = !this.hasAttribute('drawer') && document.querySelector('rn-window:not([drawer])') === this;
      ver.hidden = !(v && first && this._info.showVersion !== false);
      ver.textContent = v ? `v${v}` : '';
    }
    isMain() {
      return !this.hasAttribute('drawer') && document.querySelectorAll('rn-window:not([drawer])').length === 1;
    }

    // The app's own title-bar buttons: [{ id, label, icon?, on?, onClick }], the first next to
    // close. `icon` names one of the kit's icons (BUTTON_ICONS); without one the label shows.
    // They count toward the three beside close, so the window's own actions move into ⋯.
    get titleButtons() {
      return this._titleButtons ?? [];
    }
    set titleButtons(list) {
      this._titleButtons = (Array.isArray(list) ? list : [])
        .filter((b) => b && b.id != null)
        .map((b) => ({ id: String(b.id), label: String(b.label ?? b.id), icon: b.icon ?? null, on: !!b.on, onClick: b.onClick }));
      this.renderActions();
    }

    // The window's actions, most used first: the first three get icons next to close.
    // Overlay-window actions (spaces, the HUD pin, position) show only on a page's only
    // window, since they act on the whole page. A drawer has none: only its close button.
    actions() {
      if (this.hasAttribute('drawer')) return [];
      const info = this._info;
      const whole = !!info && !!window.rednode && this.isMain();
      const run = (action, arg) => () => window.rednode.windowAction(action, arg).catch(() => {});
      // The app's own buttons first, next to close, in the order given.
      const list = this.titleButtons.map((b) => ({
        id: `app:${b.id}`,
        icon: BUTTON_ICONS.includes(b.icon) ? b.icon : null,
        name: b.label,
        on: !!b.on,
        run: () => b.onClick?.(),
      }));
      if (whole && !info.tool && info.spaces.names.length > 1 && !this.hasAttribute('no-space')) {
        list.push({
          id: 'space',
          name: 'Move to space',
          choices: () => [
            ...info.spaces.names.map((n) => ({ name: n, on: info.space === n, run: run('space', n) })),
            { name: 'All spaces', on: info.space === '*', run: run('space', '*') },
          ],
        });
      }
      if (!this.hasAttribute('no-rollup')) {
        const rolled = this.hasAttribute('rolled');
        list.push({ id: rolled ? 'rolldown' : 'rollup', name: rolled ? 'Roll down' : 'Roll up', run: () => this.toggleRollup() });
      }
      if (whole && info.canPin) {
        list.push({ id: 'pin', name: info.onHud ? 'Unpin from HUD' : 'Pin to HUD', on: info.onHud, run: run('pin-hud', !info.onHud) });
      }
      // The app's key: shows only this app with the cursor, and hides it again. It belongs to the
      // whole app, so every window of the page offers it, a full-screen page's inner windows too.
      if (info && window.rednode && info.canKey && !this.hasAttribute('no-key')) {
        list.push({ id: 'appkey', icon: 'key', name: info.appKey ? `Key binding (${info.appKey})…` : 'Key binding…', run: run('app-key') });
      }
      if (whole && info.canReset) list.push({ id: 'reset', name: info.resizable ? 'Reset position and size' : 'Reset position', run: run('reset') });
      if ((this.movesInPage() || this.resizesInPage()) && (this.savedPlace() || this.savedSize())) {
        list.push({ id: 'reset', name: this.savedSize() ? 'Reset position and size' : 'Reset position', run: () => this.resetPlace() });
      }
      // Edit (0.85.0): the app's files in the installed editor (Mod Editor for REDnode), an
      // installed app copied to the Mods folder at once. The host offers it for players' apps only.
      if (info && window.rednode && info.editWith && !this.hasAttribute('no-edit')) {
        list.push({ id: 'edit', icon: 'edit', name: `Edit in ${info.editWith}`, run: run('edit') });
      }
      if (document.documentElement.hasAttribute('rn-developer') && window.rednode?.debug && !this.hasAttribute('no-debug')) {
        list.push({ id: 'debug', name: 'Debug', run: () => window.rednode.debug().catch(() => {}) });
      }
      return list;
    }

    // A window whose manifest says "resizable": dragging the grip asks the host for a new
    // size, one request at a time, with the newest size sent when the last one is done.
    setupResize() {
      const grip = this.$('.resize');
      let drag = null;
      const send = () => {
        const d = drag;
        if (!d || d.busy) return;
        if (!d.want) {
          if (d.ending) drag = null;
          return;
        }
        const want = d.want;
        d.want = null;
        d.busy = true;
        window.rednode
          .windowAction('size', want)
          .then((info) => (this._info = info), () => {})
          .finally(() => {
            d.busy = false;
            send();
          });
      };
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (this.resizesInPage()) return this.resizeInPage(e, grip);
        if (!this._info?.resizable) return;
        e.preventDefault();
        grip.setPointerCapture?.(e.pointerId);
        const size = this._info.size ?? { width: innerWidth, height: innerHeight };
        drag = { x: e.clientX, y: e.clientY, width: size.width, height: size.height, want: null, busy: false };
        grip.classList.add('on');
      });
      grip.addEventListener('pointermove', (e) => {
        if (!drag || drag.ending) return;
        const min = this._info?.minSize ?? {};
        drag.want = {
          width: Math.max(min.width ?? 160, Math.round(drag.width + e.clientX - drag.x)),
          height: Math.max(min.height ?? 100, Math.round(drag.height + e.clientY - drag.y)),
        };
        send();
      });
      const end = () => {
        if (!drag || drag.ending) return;
        drag.ending = true; // the newest size still goes out after the request on its way
        grip.classList.remove('on');
        const size = drag.want ?? this._info?.size ?? null;
        send();
        this.emit('resize-end', size);
      };
      grip.addEventListener('pointerup', end);
      grip.addEventListener('lostpointercapture', end);
    }

    // A draggable window on a page that covers the game view ("fill": "screen") cannot move
    // the page, which stays on the whole screen with whatever else it draws (a tint, a
    // viewport): its title bar moves the window inside the page instead, and the place is
    // kept per page. Elsewhere the title bar is a drag handle and the plugin moves the whole
    // overlay window.
    movesInPage() {
      return this.bool('draggable') && !!this._info?.fill;
    }
    // A window with the `resizable` attribute on such a page resizes inside the page by the
    // same grip, as a resizable overlay window does; `min-width` and `min-height` (pixels) set
    // the smallest size, the page's edge the largest, and the size is kept per page.
    resizesInPage() {
      return this.hasAttribute('resizable') && !!this._info?.fill;
    }
    sizeKey() {
      return `rn-size:${location.pathname}:${this.getAttribute('title') || ''}`;
    }
    savedSize() {
      try {
        const s = JSON.parse(localStorage.getItem(this.sizeKey()) || 'null');
        return s && Number.isFinite(s.width) && Number.isFinite(s.height) ? s : null;
      } catch {
        return null;
      }
    }
    // Sets the window's size inside the page, kept from the page's right and bottom edges.
    sizeTo(width, height) {
      const r = this.getBoundingClientRect();
      const page = document.documentElement;
      const minW = Number(this.getAttribute('min-width')) || 320;
      const minH = Number(this.getAttribute('min-height')) || 200;
      const size = {
        width: Math.round(Math.max(minW, Math.min(width, page.clientWidth - Math.max(0, r.left)))),
        height: Math.round(Math.max(minH, Math.min(height, page.clientHeight - Math.max(0, r.top)))),
      };
      Object.assign(this.style, { width: `${size.width}px`, height: `${size.height}px` });
      return size;
    }
    resizeInPage(e, grip) {
      e.preventDefault();
      grip.setPointerCapture?.(e.pointerId);
      const r = this.getBoundingClientRect();
      this.placeAt(r.left, r.top); // placed by its left and top from now on
      const start = { x: e.clientX, y: e.clientY, width: r.width, height: r.height };
      let size = null;
      grip.classList.add('on');
      const move = (m) => {
        size = this.sizeTo(start.width + m.clientX - start.x, start.height + m.clientY - start.y);
      };
      const end = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', end);
        grip.removeEventListener('lostpointercapture', end);
        grip.classList.remove('on');
        if (!size) return;
        try {
          localStorage.setItem(this.sizeKey(), JSON.stringify(size));
        } catch {
          // storage is a convenience
        }
        this.emit('resize-end', size);
        this.renderActions();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', end);
      grip.addEventListener('lostpointercapture', end);
    }
    updateGrip() {
      const grip = this.$('.grip');
      const inPage = this.movesInPage();
      grip.toggleAttribute('data-rednode-drag', this.bool('draggable') && !inPage);
      grip.classList.toggle('moves', inPage);
      if ((inPage || this.resizesInPage()) && !this._placeRestored) {
        this._placeRestored = true;
        const saved = this.savedPlace();
        const size = this.resizesInPage() && this.savedSize();
        requestAnimationFrame(() => {
          if (saved) this.placeAt(saved.x, saved.y);
          if (size) {
            const r = this.getBoundingClientRect();
            this.placeAt(r.left, r.top);
            this.sizeTo(size.width, size.height);
          }
        });
      }
    }
    placeKey() {
      return `rn-place:${location.pathname}:${this.getAttribute('title') || ''}`;
    }
    savedPlace() {
      try {
        const p = JSON.parse(localStorage.getItem(this.placeKey()) || 'null');
        return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
      } catch {
        return null;
      }
    }
    // Puts the window's top-left corner at a page point, its title bar kept on the page.
    placeAt(x, y) {
      const r = this.getBoundingClientRect();
      const page = document.documentElement;
      x = Math.min(Math.max(x, 80 - r.width), Math.max(0, page.clientWidth - 80));
      y = Math.min(Math.max(y, 0), Math.max(0, page.clientHeight - 32));
      if (this._style0 === undefined) {
        this._style0 = this.getAttribute('style');
        // Placed by its left and top from now on: a size that came from stretching (inset,
        // right and bottom) is kept as it is.
        const cs = getComputedStyle(this);
        if (cs.right !== 'auto' && cs.left !== 'auto') this.style.width = `${r.width}px`;
        if (cs.bottom !== 'auto' && cs.top !== 'auto' && !this.hasAttribute('rolled')) this.style.height = `${r.height}px`;
        if (cs.position !== 'absolute' && cs.position !== 'fixed') this.style.position = 'absolute';
      }
      const base = this.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
      Object.assign(this.style, { left: `${Math.round(x - base.left)}px`, top: `${Math.round(y - base.top)}px`, right: 'auto', bottom: 'auto', transform: 'none', margin: '0' });
      return { x: Math.round(x), y: Math.round(y) };
    }
    resetPlace() {
      try {
        localStorage.removeItem(this.placeKey());
        localStorage.removeItem(this.sizeKey());
      } catch {
        // storage is a convenience
      }
      if (this._style0 !== undefined) {
        if (this._style0 === null) this.removeAttribute('style');
        else this.setAttribute('style', this._style0);
        this._style0 = undefined;
      }
      this.renderActions();
    }
    setupMove() {
      const grip = this.$('.grip');
      let drag = null;
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !this.movesInPage()) return;
        e.preventDefault();
        grip.setPointerCapture?.(e.pointerId);
        const r = this.getBoundingClientRect();
        drag = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, place: null };
      });
      grip.addEventListener('pointermove', (e) => {
        if (!drag) return;
        drag.place = this.placeAt(drag.left + e.clientX - drag.x, drag.top + e.clientY - drag.y);
      });
      const end = () => {
        if (!drag) return;
        const place = drag.place;
        drag = null;
        if (!place) return;
        try {
          localStorage.setItem(this.placeKey(), JSON.stringify(place));
        } catch {
          // storage is a convenience
        }
        this.emit('move-end', place);
        this.renderActions();
      };
      grip.addEventListener('pointerup', end);
      grip.addEventListener('lostpointercapture', end);
    }

    renderActions() {
      const box = this.$('.actions');
      if (!box) return;
      const info = this._info;
      this.$('.resize').hidden = !((info?.resizable && window.rednode?.windowAction && this.isMain()) || this.resizesInPage());
      const list = this.actions();
      const shown = list.slice(0, 3);
      const overflow = list.slice(3);
      const buttons = [];
      if (overflow.length) {
        const more = this.actionButton({ id: 'more', name: 'More' });
        more.addEventListener('click', () => this.toggleMenu(more, () => this.menuOf(overflow, more)));
        buttons.push(more);
      }
      for (const a of [...shown].reverse()) {
        const b = this.actionButton(a);
        b.addEventListener('click', () => (a.choices ? this.toggleMenu(b, () => this.choicesOf(a, null)) : this.runAction(a)));
        buttons.push(b);
      }
      this.closeMenu();
      box.replaceChildren(...buttons);
    }

    actionButton(a) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = a.on ? 'act on' : 'act';
      b.title = a.name;
      b.setAttribute('aria-label', a.name);
      if (a.id === 'more' || a.choices) {
        b.setAttribute('aria-haspopup', 'menu');
        b.setAttribute('aria-expanded', 'false');
      }
      const icon = ACTION_ICONS[a.icon ?? a.id];
      if (icon) b.innerHTML = icon;
      else {
        // An app's button with no icon shows its label; the tooltip says it whole.
        b.classList.add('text');
        b.textContent = a.name;
      }
      return b;
    }

    runAction(a) {
      playSound(soundFor(this, 'press'));
      this.closeMenu();
      a.run();
    }

    // One menu on screen at a time: an action with choices swaps its list in, with Back.
    toggleMenu(anchor, build) {
      const open = this._menu && this._menuAnchor === anchor;
      this.closeMenu();
      if (open) return;
      playSound(soundFor(this, 'press'));
      this.showMenu(anchor, build());
    }

    showMenu(anchor, items) {
      this.closeMenu();
      const menu = document.createElement('div');
      menu.className = 'rn-window-menu';
      menu.setAttribute('role', 'menu');
      menu.append(...items);
      document.body.append(menu);
      const r = anchor.getBoundingClientRect();
      menu.style.top = Math.max(4, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 4)) + 'px';
      menu.style.left = Math.max(4, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 4)) + 'px';
      anchor.setAttribute('aria-expanded', 'true');
      this._menu = menu;
      this._menuAnchor = anchor;
      this._menuOff = (e) => {
        if (!e.composedPath().some((n) => n === menu || n === anchor)) this.closeMenu();
      };
      this._menuKey = (e) => {
        if (e.key === 'Escape') this.closeMenu();
      };
      setTimeout(() => {
        if (this._menu !== menu) return;
        document.addEventListener('pointerdown', this._menuOff, true);
        document.addEventListener('keydown', this._menuKey, true);
      });
    }

    closeMenu() {
      if (!this._menu) return;
      this._menu.remove();
      if (this._menuAnchor) this._menuAnchor.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', this._menuOff, true);
      document.removeEventListener('keydown', this._menuKey, true);
      this._menu = null;
      this._menuAnchor = null;
    }

    menuOf(list, anchor) {
      return list.map((a) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.innerHTML = (ACTION_ICONS[a.icon ?? a.id] ?? '<svg viewBox="0 0 16 16"></svg>') + '<span></span>' + (a.choices ? '<span class="rn-on">\u203a</span>' : a.on ? '<span class="rn-on">\u25cf</span>' : '');
        b.querySelector('span').textContent = a.name;
        b.addEventListener('click', () => {
          if (!a.choices) return this.runAction(a);
          playSound(soundFor(this, 'press'));
          this.showMenu(anchor, this.choicesOf(a, () => this.showMenu(anchor, this.menuOf(list, anchor))));
        });
        return b;
      });
    }

    choicesOf(a, back) {
      const items = [];
      if (back) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = '\u2039 Back';
        b.addEventListener('click', () => {
          playSound(soundFor(this, 'press'));
          back();
        });
        items.push(b, document.createElement('hr'));
      }
      const head = document.createElement('div');
      head.className = 'rn-head';
      head.textContent = a.name;
      items.push(head);
      for (const c of a.choices()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitemradio');
        b.setAttribute('aria-checked', String(!!c.on));
        b.innerHTML = '<span></span>' + (c.on ? '<span class="rn-on">\u25cf</span>' : '');
        b.querySelector('span').textContent = c.name;
        b.addEventListener('click', () => this.runAction(c));
        items.push(b);
      }
      return items;
    }
    // The saved state is kept per page and title; a title set later (mod windows) restores it then.
    restoreRollup() {
      if (this.hasAttribute('no-rollup') || !this.isConnected) return;
      try {
        this.toggleAttribute('rolled', localStorage.getItem(this.rollupKey()) === '1');
      } catch {
        // storage is a convenience
      }
    }
    rollupKey() {
      return `rn-rolled:${location.pathname}:${this.getAttribute('title') || ''}`;
    }
    /** Rolls the window up to its title bar, or back down. Emits "rollup" with { rolled }. */
    toggleRollup() {
      if (this.hasAttribute('no-rollup') || this.hasAttribute('drawer')) return;
      const rolled = !this.hasAttribute('rolled');
      this.toggleAttribute('rolled', rolled);
      playSound(soundFor(this, 'press'));
      try {
        localStorage.setItem(this.rollupKey(), rolled ? '1' : '0');
      } catch {
        // storage is a convenience
      }
      this.emit('rollup', { rolled });
      this.renderActions();
    }
    attributeChangedCallback(name) {
      if (name === 'title') this.restoreRollup();
      this.$('h1').textContent = this.getAttribute('title') || '';
      this.updateGrip();
      this.$('.close').hidden = !this.bool('closable');
      if (name.startsWith('no-')) this.renderActions();
    }
  }

  // ---------- rn-panel ----------

  class RnPanel extends Base {
    static observedAttributes = ['title'];
    constructor() {
      super(
        `
:host { display: block; padding: 12px 14px; background: var(--rn-panel); border: 1px solid var(--rn-line);
  border-left: 3px solid var(--rn-accent-2); }
h2 { margin: 0 0 10px; font: 600 13px var(--rn-display); letter-spacing: .1em; text-transform: var(--rn-title-case); color: var(--rn-fg); }
h2:empty { display: none; }
.content { display: flex; flex-direction: column; gap: 10px; }`,
        `<h2></h2><div class="content"><slot></slot></div>`,
      );
    }
    attributeChangedCallback() {
      this.$('h2').textContent = this.getAttribute('title') || '';
    }
  }

  // ---------- rn-button ----------

  class RnButton extends Base {
    static observedAttributes = ['disabled', 'variant'];
    constructor() {
      super(
        `
:host { display: inline-block; }
button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 34px; padding: 7px 16px; cursor: pointer; white-space: nowrap;
  font: 700 14px var(--rn-display); letter-spacing: .12em; text-transform: uppercase;
  color: var(--rn-on-accent); background: var(--rn-accent); box-shadow: var(--rn-glow);
  clip-path: polygon(0 0, calc(100% - 9px) 0, 100% 9px, 100% 100%, 0 100%); }
button:hover { filter: brightness(1.15); }
button:active { transform: translateY(1px); }
button:focus-visible { outline: 2px solid var(--rn-accent-2); outline-offset: -4px; }
:host([variant="ghost"]) button { color: var(--rn-accent-2); background: transparent; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--rn-accent-2) 60%, transparent); }
:host([variant="ghost"]) button:hover { background: color-mix(in srgb, var(--rn-accent-2) 14%, transparent); filter: none; }
:host([variant="danger"]) button { color: #fff; background: var(--rn-danger); }
:host([disabled]) button { cursor: default; opacity: .4; filter: none; transform: none; }`,
        `<button part="button"><slot></slot></button>`,
      );
      const button = this.$('button');
      button.addEventListener('click', (e) => {
        if (this.bool('disabled')) {
          e.stopPropagation();
          return;
        }
        playSound(soundFor(this, 'press'));
      });
      button.addEventListener('mouseenter', () => {
        if (!this.bool('disabled')) playSound(soundFor(this, 'hover'));
      });
    }
    attributeChangedCallback() {
      this.$('button').disabled = this.bool('disabled');
    }
    // As a native button: `b.disabled = true` sets the attribute (it did nothing before 0.67.0).
    get disabled() {
      return this.bool('disabled');
    }
    set disabled(on) {
      this.toggleAttribute('disabled', !!on);
    }
    focus() {
      this.$('button').focus();
    }
  }

  // ---------- rn-toggle ----------

  class RnToggle extends Base {
    static observedAttributes = ['label', 'checked', 'disabled'];
    constructor() {
      super(
        `
:host { display: flex; }
button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; cursor: pointer; padding: 4px 0; }
.track { position: relative; width: 44px; height: 22px; flex: none; border: 1px solid var(--rn-line); background: var(--rn-panel-2); }
.knob { position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; background: var(--rn-dim); transition: left .12s, background .12s; }
:host([checked]) .knob { left: 25px; background: var(--rn-accent); box-shadow: var(--rn-glow); }
:host([checked]) .track { border-color: color-mix(in srgb, var(--rn-accent) 60%, transparent); }
.text { flex: 1; font-size: 16px; }
.state { font: 600 11px var(--rn-mono); letter-spacing: .12em; color: var(--rn-dim); }
:host([checked]) .state { color: var(--rn-accent); }
:host([disabled]) button { cursor: default; opacity: .4; }`,
        `<button role="switch" part="button"><span class="track"><span class="knob"></span></span><span class="text"></span><span class="state">OFF</span></button>`,
      );
      this.$('button').addEventListener('click', () => {
        if (this.bool('disabled')) return;
        this.checked = !this.checked;
        playSound(soundFor(this, 'press'));
        this.emit('change', { checked: this.checked });
      });
    }
    get checked() {
      return this.hasAttribute('checked');
    }
    set checked(v) {
      this.toggleAttribute('checked', !!v);
    }
    attributeChangedCallback() {
      this.$('.text').textContent = this.getAttribute('label') || '';
      this.$('.state').textContent = this.checked ? 'ON' : 'OFF';
      this.$('button').setAttribute('aria-checked', String(this.checked));
    }
  }

  // ---------- rn-slider ----------

  class RnSlider extends Base {
    static observedAttributes = ['label', 'min', 'max', 'step', 'value', 'unit'];
    constructor() {
      super(
        `
:host { display: block; }
.top { display: flex; justify-content: space-between; margin-bottom: 6px; }
.value { font: 600 13px var(--rn-mono); color: var(--rn-accent); }
input { -webkit-appearance: none; appearance: none; width: 100%; height: 22px; margin: 0; background: transparent; cursor: pointer; }
input::-webkit-slider-runnable-track { height: 6px; border: 1px solid var(--rn-line);
  background: linear-gradient(90deg, var(--rn-accent) var(--fill), var(--rn-panel-2) var(--fill)); }
input::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 20px; margin-top: -8px;
  background: var(--rn-fg); box-shadow: var(--rn-glow); clip-path: polygon(0 0, 100% 0, 100% 75%, 50% 100%, 0 75%); }
input:focus-visible { outline: 2px solid var(--rn-accent-2); outline-offset: 2px; }`,
        `<div class="top"><span class="label"></span><span class="value"></span></div><input type="range" part="input">`,
      );
      const input = this.$('input');
      // The browser's own input event crosses the shadow root with no detail; pages get the kit's.
      input.addEventListener('input', (e) => {
        e.stopPropagation();
        this.setAttribute('value', input.value);
        this.emit('input', { value: this.value });
      });
      input.addEventListener('change', () => {
        playSound(soundFor(this, 'press'));
        this.emit('change', { value: this.value });
      });
    }
    get value() {
      return Number(this.$('input').value);
    }
    set value(v) {
      this.setAttribute('value', v);
    }
    attributeChangedCallback() {
      const input = this.$('input');
      input.min = this.num('min', 0);
      input.max = this.num('max', 100);
      input.step = this.getAttribute('step') || '1';
      if (this.hasAttribute('value') && input.value !== this.getAttribute('value')) input.value = this.getAttribute('value');
      const span = Number(input.max) - Number(input.min) || 1;
      input.style.setProperty('--fill', `${((Number(input.value) - Number(input.min)) / span) * 100}%`);
      this.$('.label').textContent = this.getAttribute('label') || '';
      this.$('.value').textContent = `${input.value}${this.getAttribute('unit') || ''}`;
    }
  }

  // ---------- rn-input ----------

  // `clearable` adds a ✕ inside the field while it holds text: it empties the field and sends
  // `input` and `change` with an empty value, as typing it away would.
  class RnInput extends Base {
    static observedAttributes = ['label', 'placeholder', 'value', 'type', 'clearable'];
    constructor() {
      super(
        `
:host { display: block; }
.label { display: block; margin-bottom: 6px; }
.label:empty { display: none; }
.field { position: relative; display: block; }
input { width: 100%; padding: 8px 10px; font: 14px var(--rn-mono); color: var(--rn-fg);
  background: color-mix(in srgb, var(--rn-panel-2) 70%, black); border: 1px solid var(--rn-line); border-left: 3px solid var(--rn-accent); }
:host([clearable]) input { padding-right: 30px; }
input:focus { border-color: var(--rn-accent-2); outline: none; }
input::placeholder { color: var(--rn-dim); }
.clear { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 22px; height: 22px; padding: 0;
  border: 0; background: transparent; color: var(--rn-dim); font: 13px var(--rn-mono); line-height: 22px; cursor: pointer; }
.clear:hover { color: var(--rn-accent-2); }
.clear[hidden] { display: none; }`,
        `<label><span class="label"></span><span class="field"><input part="input" spellcheck="false" autocomplete="off"><button class="clear" part="clear" type="button" title="Clear" aria-label="Clear" hidden>✕</button></span></label>`,
      );
      const input = this.$('input');
      // The browser's own input event crosses the shadow root with no detail; pages get the kit's.
      input.addEventListener('input', (e) => {
        e.stopPropagation();
        this.showClear();
        this.emit('input', { value: input.value });
      });
      input.addEventListener('change', () => this.emit('change', { value: input.value }));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.emit('submit', { value: input.value });
      });
      const clear = this.$('.clear');
      // A press on the ✕ must not take the focus away first (that would send a change of its own).
      clear.addEventListener('pointerdown', (e) => e.preventDefault());
      clear.addEventListener('click', (e) => {
        e.preventDefault();
        if (!input.value) return;
        input.value = '';
        this.showClear();
        input.focus();
        this.emit('input', { value: '' });
        this.emit('change', { value: '' });
      });
    }
    get value() {
      return this.$('input').value;
    }
    set value(v) {
      this.$('input').value = v;
      this.showClear();
    }
    focus() {
      this.$('input').focus();
    }
    showClear() {
      this.$('.clear').hidden = !this.hasAttribute('clearable') || !this.$('input').value;
    }
    attributeChangedCallback(name) {
      const input = this.$('input');
      this.$('.label').textContent = this.getAttribute('label') || '';
      input.placeholder = this.getAttribute('placeholder') || '';
      input.type = this.getAttribute('type') || 'text';
      if (name === 'value') input.value = this.getAttribute('value') || '';
      this.showClear();
    }
  }

  // ---------- rn-select, with rn-option ----------

  // Esc for the open list. In the overlay Esc leaves interactive mode unless the page asks for it
  // (the Keyboard Lock API, #34), so the list asks while it is open, and gives it back only when
  // the page has not asked for Esc itself.
  const escHold = (() => {
    const kbd = navigator.keyboard;
    if (!kbd?.lock || !kbd?.unlock) return () => {};
    const lock = kbd.lock.bind(kbd);
    const unlock = kbd.unlock.bind(kbd);
    let pageWants = false;
    let held = 0;
    kbd.lock = (codes) => {
      pageWants = codes === undefined || (Array.isArray(codes) && codes.includes('Escape'));
      return lock(codes);
    };
    kbd.unlock = () => {
      pageWants = false;
      if (held) lock(['Escape']).catch(() => {});
      else unlock();
    };
    return (on) => {
      held = Math.max(0, held + (on ? 1 : -1));
      if (on) lock(['Escape']).catch(() => {}); // a plain browser refuses it outside full screen
      else if (!held && !pageWants) unlock();
    };
  })();

  // An option: <rn-option value="far" disabled>Far</rn-option>. Its text is the label; with no
  // value, the label is the value. The page never shows it: rn-select draws the list.
  class RnOption extends HTMLElement {
    get value() {
      return this.getAttribute('value') ?? this.textContent.trim();
    }
    get label() {
      return this.textContent.trim() || this.getAttribute('value') || '';
    }
  }

  const ROWS = 10; // the list scrolls past about this many options
  const ROW = 30; // an option's height until one is measured

  // Where the mouse last was, so a list opening under a resting mouse leaves the active option alone.
  let pointerAt = { x: NaN, y: NaN };
  document.addEventListener('pointermove', (e) => (pointerAt = { x: e.clientX, y: e.clientY }), { capture: true, passive: true });

  // A choice from a list: <rn-select label="Zoom" value="near"><rn-option value="near">Near</rn-option>...
  // The list opens inside the page, below the box or above it near the bottom. Mouse: click to open,
  // click to pick, a click elsewhere closes. Keys: Enter, Space or the arrows open it; the arrows,
  // Home and End move; Enter picks; a letter jumps to the next option starting with it; Esc or Tab
  // closes. Picking sends `change` with { value }. `.options` reads or sets the options from code
  // ([{ value, label, disabled }] or strings).
  class RnSelect extends Base {
    static observedAttributes = ['label', 'value', 'placeholder', 'disabled'];
    constructor() {
      super(
        `
:host { display: block; }
.label { display: block; margin-bottom: 6px; }
.label:empty { display: none; }
button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; min-height: 36px;
  padding: 6px 10px; cursor: pointer; font: 14px var(--rn-mono); color: var(--rn-fg);
  background: color-mix(in srgb, var(--rn-panel-2) 70%, black); border: 1px solid var(--rn-line); border-left: 3px solid var(--rn-accent); }
button:hover { border-color: color-mix(in srgb, var(--rn-accent-2) 60%, var(--rn-line)); border-left-color: var(--rn-accent); }
button:focus-visible, :host([open]) button { border-color: var(--rn-accent-2); border-left-color: var(--rn-accent); outline: none; }
.text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.text.empty { color: var(--rn-dim); }
.caret { flex: none; width: 12px; height: 12px; color: var(--rn-dim); transition: transform .12s; }
:host([open]) .caret { transform: rotate(180deg); color: var(--rn-accent); }
:host([disabled]) button { cursor: default; opacity: .4; }`,
        `<span class="label"></span><button type="button" part="button" aria-haspopup="listbox" aria-expanded="false"><span class="text"></span><svg class="caret" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 6l5 5 5-5"/></svg></button>`,
      );
      this._list = null;
      this._active = -1;
      this._typed = '';
      this._typedAt = 0;
      const box = this.$('button');
      box.addEventListener('click', () => (this._list ? this.close() : this.open()));
      box.addEventListener('keydown', (e) => this.onKey(e));
      box.addEventListener('blur', () => {
        // Focus leaving for good (Tab, a click elsewhere) closes; a click on the list keeps it.
        setTimeout(() => {
          if (this._list && this.shadowRoot.activeElement !== box) this.close();
        });
      });
      // Options added, removed or renamed in the markup.
      new MutationObserver(() => {
        this.render();
        if (this._list) this.fill();
      }).observe(this, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['value', 'disabled'] });
    }

    /** The options, from the rn-option children. */
    get options() {
      return [...this.querySelectorAll('rn-option')].map((o) => ({ value: o.value, label: o.label, disabled: o.hasAttribute('disabled') }));
    }
    /** Replaces the options: strings, or { value, label?, disabled? }. */
    set options(list) {
      const items = (Array.isArray(list) ? list : []).map((o) => {
        const el = document.createElement('rn-option');
        const opt = typeof o === 'object' && o !== null ? o : { value: o };
        el.setAttribute('value', String(opt.value ?? opt.label ?? ''));
        el.textContent = String(opt.label ?? opt.value ?? '');
        if (opt.disabled) el.setAttribute('disabled', '');
        return el;
      });
      this.replaceChildren(...items);
    }
    /** The chosen option's value: the value attribute when an option has it, else the first option's (with no placeholder), else ''. */
    get value() {
      const opts = this.options;
      const v = this.getAttribute('value');
      if (v !== null && opts.some((o) => o.value === v)) return v;
      if (v === null && !this.hasAttribute('placeholder')) return opts.find((o) => !o.disabled)?.value ?? '';
      return '';
    }
    set value(v) {
      this.setAttribute('value', String(v ?? ''));
    }
    get selectedIndex() {
      const v = this.value;
      return this.options.findIndex((o) => o.value === v);
    }
    focus() {
      this.$('button').focus();
    }

    attributeChangedCallback(name) {
      if (name === 'disabled' && this.bool('disabled')) this.close();
      this.render();
      if (this._list) this.fill();
    }
    connectedCallback() {
      this.render();
    }
    disconnectedCallback() {
      this.close();
    }

    render() {
      this.$('.label').textContent = this.getAttribute('label') || '';
      const chosen = this.options[this.selectedIndex];
      const text = this.$('.text');
      text.textContent = chosen ? chosen.label : this.getAttribute('placeholder') || '';
      text.classList.toggle('empty', !chosen);
      const box = this.$('button');
      box.setAttribute('aria-disabled', String(this.bool('disabled')));
      box.setAttribute('aria-label', this.getAttribute('label') || this.getAttribute('placeholder') || 'Choose');
    }

    open() {
      if (this._list || this.bool('disabled')) return;
      const list = document.createElement('div');
      list.className = 'rn-select-list';
      list.setAttribute('role', 'listbox');
      // Theme and look follow the select: the list lives in the page's body, outside the window.
      const themed = this.closest('[theme]');
      if (themed) list.setAttribute('theme', themed.getAttribute('theme'));
      // A press on the list must not take the focus from the box (that would close it).
      list.addEventListener('pointerdown', (e) => e.preventDefault());
      list.addEventListener('click', (e) => {
        const row = e.target.closest('.rn-opt');
        if (row) this.pick(Number(row.dataset.index));
      });
      list.addEventListener('pointermove', (e) => {
        // Chromium sends a move with the mouse at rest when the list scrolls under it (moving
        // with the keys): only a real move makes the row under it the active one.
        if (e.clientX === this._seen.x && e.clientY === this._seen.y) return;
        this._seen = { x: e.clientX, y: e.clientY };
        const row = e.target.closest('.rn-opt');
        if (row && row.getAttribute('aria-disabled') !== 'true') this.setActive(Number(row.dataset.index), false);
      });
      document.body.append(list);
      this._list = list;
      this._seen = pointerAt;
      this._active = this.selectedIndex;
      this.fill();
      this.place();
      this.toggleAttribute('open', true);
      this.$('button').setAttribute('aria-expanded', 'true');
      escHold(true);
      playSound(soundFor(this, 'press'));
      this._off = (e) => {
        if (!e.composedPath().some((n) => n === list || n === this)) this.close();
      };
      this._move = (e) => {
        if (e.type === 'scroll' && e.composedPath().includes(list)) return;
        this.close();
      };
      // Esc while open closes the list only: the page's own Esc handlers never see it.
      this._esc = (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        this.close();
        this.focus();
      };
      // The app's key hiding the page's windows hides the list with them.
      this._appKey = window.rednode?.on?.((m) => {
        if (m?.event === 'app-key') this.close();
      });
      setTimeout(() => {
        if (this._list !== list) return;
        document.addEventListener('pointerdown', this._off, true);
        document.addEventListener('scroll', this._move, true);
        window.addEventListener('resize', this._move);
        window.addEventListener('keydown', this._esc, true);
      });
    }

    close() {
      const list = this._list;
      if (!list) return;
      this._list = null;
      list.remove();
      this.toggleAttribute('open', false);
      this.$('button').setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', this._off, true);
      document.removeEventListener('scroll', this._move, true);
      window.removeEventListener('resize', this._move);
      window.removeEventListener('keydown', this._esc, true);
      if (typeof this._appKey === 'function') this._appKey();
      this._appKey = null;
      escHold(false);
    }

    fill() {
      const list = this._list;
      const v = this.value;
      list.replaceChildren(
        ...this.options.map((o, i) => {
          const row = document.createElement('div');
          row.className = 'rn-opt';
          row.setAttribute('role', 'option');
          row.dataset.index = String(i);
          row.textContent = o.label;
          row.title = o.label;
          row.setAttribute('aria-selected', String(o.value === v));
          if (o.disabled) row.setAttribute('aria-disabled', 'true');
          if (i === this._active) row.dataset.active = '';
          return row;
        }),
      );
    }

    // Below the box, or above it when there is more room there; on the page, its width at least the box's.
    place() {
      const list = this._list;
      const r = this.$('button').getBoundingClientRect();
      // The rows' own height, measured (the theme's font sets it), and the list's border and padding.
      const row = list.firstElementChild?.offsetHeight || ROW;
      list.style.maxHeight = 'none';
      const edge = list.offsetHeight - list.clientHeight + 6; // the border, and 3 px of padding at each end
      const rows = Math.min(ROWS, Math.max(1, this.options.length));
      const want = rows * row + edge;
      const below = innerHeight - r.bottom - 6;
      const above = r.top - 6;
      const down = below >= want || below >= above;
      const height = Math.max(row + edge, Math.min(want, down ? below : above));
      list.style.maxHeight = `${height}px`;
      list.style.minWidth = `${r.width}px`;
      list.style.maxWidth = `${Math.max(r.width, innerWidth - 8)}px`;
      const h = Math.min(list.scrollHeight, height);
      list.style.top = `${down ? r.bottom + 2 : r.top - 2 - h}px`;
      const w = list.offsetWidth;
      list.style.left = `${Math.max(4, Math.min(r.left, innerWidth - w - 4))}px`;
      this.reveal();
    }

    setActive(i, scroll = true) {
      this._active = i;
      if (!this._list) return;
      for (const row of this._list.children) row.toggleAttribute('data-active', Number(row.dataset.index) === i);
      if (scroll) this.reveal();
    }
    reveal() {
      const row = this._list?.children[this._active];
      if (row) row.scrollIntoView({ block: 'nearest' });
    }

    pick(i) {
      const o = this.options[i];
      if (!o || o.disabled) return;
      const changed = o.value !== this.value;
      this.value = o.value;
      this.close();
      this.focus();
      playSound(soundFor(this, 'press'));
      if (changed) this.emit('change', { value: o.value });
    }

    // The next enabled option from i in direction d (wrapping off: it stops at the ends).
    step(i, d) {
      const opts = this.options;
      for (let k = i + d; k >= 0 && k < opts.length; k += d) if (!opts[k].disabled) return k;
      return i;
    }

    onKey(e) {
      if (this.bool('disabled')) return;
      const opts = this.options;
      const open = !!this._list;
      const k = e.key;
      if (!open) {
        if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') {
          e.preventDefault();
          this.open();
        } else if (k.length === 1 && /\S/.test(k)) {
          // Closed, a letter picks the next option starting with it, as a native select does.
          const i = this.typed(k);
          if (i >= 0) this.pick(i);
        }
        return;
      }
      if (k === 'ArrowDown') this.setActive(this.step(this._active, 1));
      else if (k === 'ArrowUp') this.setActive(this._active < 0 ? this.step(opts.length, -1) : this.step(this._active, -1));
      else if (k === 'Home') this.setActive(this.step(-1, 1));
      else if (k === 'End') this.setActive(this.step(opts.length, -1));
      else if (k === 'PageDown') this.setActive(this.step(Math.min(opts.length - 1, this._active + ROWS - 1) - 1, 1));
      else if (k === 'PageUp') this.setActive(this.step(Math.max(0, this._active - ROWS + 1) + 1, -1));
      else if (k === 'Enter' || k === ' ') {
        if (this._active >= 0) this.pick(this._active);
        else this.close();
      } else if (k === 'Tab') {
        this.close();
        return; // Tab moves the focus on as usual
      } else if (k.length === 1 && /\S/.test(k)) {
        const i = this.typed(k);
        if (i >= 0) this.setActive(i);
      } else return;
      e.preventDefault();
    }

    // Typing: letters within a second build a prefix; a repeated single letter moves to the next match.
    typed(ch) {
      const now = Date.now();
      this._typed = now - this._typedAt > 1000 ? ch : this._typed + ch;
      this._typedAt = now;
      const opts = this.options;
      const from = this._list ? this._active : this.selectedIndex;
      const same = [...this._typed].every((c) => c.toLowerCase() === this._typed[0].toLowerCase());
      const prefix = (same ? this._typed[0] : this._typed).toLowerCase();
      const start = same || this._typed.length === 1 ? from + 1 : Math.max(0, from);
      for (let n = 0; n < opts.length; n++) {
        const i = (start + n) % opts.length;
        if (!opts[i].disabled && opts[i].label.toLowerCase().startsWith(prefix)) return i;
      }
      return -1;
    }
  }

  // ---------- rn-list and rn-menu, with rn-item / rn-menu-item ----------

  // Shared keyboard model: arrows move, Home/End jump, Enter/Space choose.
  function listKeys(host, itemSelector, choose) {
    host.addEventListener('keydown', (e) => {
      const items = [...host.querySelectorAll(itemSelector)].filter((i) => !i.hasAttribute('disabled'));
      if (!items.length) return;
      const at = items.indexOf(document.activeElement);
      let next = null;
      if (e.key === 'ArrowDown') next = items[(at + 1) % items.length];
      else if (e.key === 'ArrowUp') next = items[(at - 1 + items.length) % items.length];
      else if (e.key === 'Home') next = items[0];
      else if (e.key === 'End') next = items[items.length - 1];
      else if ((e.key === 'Enter' || e.key === ' ') && at >= 0) {
        e.preventDefault();
        choose(items[at]);
        return;
      } else return;
      e.preventDefault();
      next.focus();
    });
  }

  const ITEM_CSS = `
:host { display: flex; align-items: center; gap: 10px; padding: 7px 12px; cursor: pointer;
  border-left: 3px solid transparent; font-size: 16px; }
:host(:hover) { background: color-mix(in srgb, var(--rn-accent-2) 10%, transparent); }
:host(:focus-visible) { outline: none; background: color-mix(in srgb, var(--rn-accent-2) 16%, transparent); }
:host([selected]) { border-left-color: var(--rn-accent); background: color-mix(in srgb, var(--rn-accent) 12%, transparent); color: var(--rn-accent); }
:host([disabled]) { opacity: .4; cursor: default; }
::slotted([slot="end"]) { margin-left: auto; color: var(--rn-dim); font: 12px var(--rn-mono); }`;

  class RnItem extends Base {
    constructor() {
      super(ITEM_CSS, `<slot></slot><slot name="end"></slot>`);
    }
    connectedCallback() {
      if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
      this.setAttribute('role', 'option');
    }
  }

  class RnList extends Base {
    constructor() {
      super(
        `:host { display: block; border: 1px solid var(--rn-line); background: var(--rn-panel); }
.scroll { max-height: var(--rn-list-height, 220px); overflow: auto; }`,
        `<div class="scroll" role="listbox"><slot></slot></div>`,
      );
      const choose = (item) => {
        if (item.hasAttribute('disabled')) return;
        this.querySelectorAll('rn-item[selected]').forEach((i) => i.removeAttribute('selected'));
        item.setAttribute('selected', '');
        playSound(soundFor(this, 'press'));
        this.emit('select', { value: item.getAttribute('value') ?? item.textContent.trim(), item });
      };
      this.addEventListener('click', (e) => {
        const item = e.target.closest('rn-item');
        if (item && this.contains(item)) choose(item);
      });
      listKeys(this, 'rn-item', choose);
    }
    get value() {
      const s = this.querySelector('rn-item[selected]');
      return s ? (s.getAttribute('value') ?? s.textContent.trim()) : null;
    }
  }

  class RnMenuItem extends Base {
    constructor() {
      super(
        `${ITEM_CSS}
:host { font: 600 15px var(--rn-display); letter-spacing: .1em; text-transform: uppercase; }
:host::before { content: ""; width: 6px; height: 6px; background: var(--rn-line); flex: none; }
:host(:hover)::before, :host(:focus-visible)::before { background: var(--rn-accent); }`,
        `<slot></slot><slot name="end"></slot>`,
      );
    }
    connectedCallback() {
      if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
      this.setAttribute('role', 'menuitem');
    }
  }

  class RnMenu extends Base {
    static observedAttributes = ['title'];
    constructor() {
      super(
        `
:host { display: block; min-width: 200px; background: var(--rn-bg); border: 1px solid var(--rn-line); border-top: 2px solid var(--rn-accent); box-shadow: var(--rn-glow); }
h3 { margin: 0; padding: 8px 12px; font: 600 11px var(--rn-mono); letter-spacing: .16em; text-transform: uppercase; color: var(--rn-dim); border-bottom: 1px solid var(--rn-line); }
h3:empty { display: none; }`,
        `<h3></h3><div role="menu"><slot></slot></div>`,
      );
      const choose = (item) => {
        if (item.hasAttribute('disabled')) return;
        playSound(soundFor(this, 'press'));
        this.emit('select', { value: item.getAttribute('value') ?? item.textContent.trim(), item });
      };
      this.addEventListener('click', (e) => {
        const item = e.target.closest('rn-menu-item');
        if (item && this.contains(item)) choose(item);
      });
      listKeys(this, 'rn-menu-item', choose);
    }
    attributeChangedCallback() {
      this.$('h3').textContent = this.getAttribute('title') || '';
    }
  }

  // ---------- rn-tabs with rn-tab ----------

  class RnTab extends Base {
    static observedAttributes = ['label'];
    constructor() {
      super(`:host { display: flex; flex-direction: column; gap: 12px; } :host(:not([active])) { display: none; }`, `<slot></slot>`);
    }
    attributeChangedCallback() {
      this.parentElement?.render?.();
    }
  }

  class RnTabs extends Base {
    constructor() {
      super(
        `
:host { display: flex; flex-direction: column; gap: 12px; }
nav { display: flex; gap: 2px; border-bottom: 1px solid var(--rn-line); }
nav button { all: unset; padding: 7px 14px 6px; cursor: pointer; font: 600 13px var(--rn-display); letter-spacing: .12em;
  text-transform: uppercase; color: var(--rn-dim); border-bottom: 2px solid transparent; margin-bottom: -1px; }
nav button:hover { color: var(--rn-fg); }
nav button[aria-selected="true"] { color: var(--rn-accent); border-bottom-color: var(--rn-accent); }
nav button:focus-visible { outline: 2px solid var(--rn-accent-2); outline-offset: -2px; }`,
        `<nav role="tablist"></nav><slot></slot>`,
      );
      this.$('nav').addEventListener('keydown', (e) => {
        const tabs = [...this.querySelectorAll(':scope > rn-tab')];
        const at = tabs.findIndex((t) => t.hasAttribute('active'));
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          this.select((at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length, true);
        }
      });
      this.shadowRoot.querySelector('slot').addEventListener('slotchange', () => this.render());
    }
    connectedCallback() {
      this.render();
    }
    select(index, focus) {
      const tabs = [...this.querySelectorAll(':scope > rn-tab')];
      if (!tabs[index]) return;
      tabs.forEach((t, i) => t.toggleAttribute('active', i === index));
      this.render();
      if (focus) this.$('nav').children[index]?.focus();
      playSound(soundFor(this, 'press'));
      this.emit('change', { index, label: tabs[index].getAttribute('label') });
    }
    render() {
      const tabs = [...this.querySelectorAll(':scope > rn-tab')];
      if (tabs.length && !tabs.some((t) => t.hasAttribute('active'))) tabs[0].setAttribute('active', '');
      const nav = this.$('nav');
      nav.replaceChildren(
        ...tabs.map((t, i) => {
          const b = document.createElement('button');
          b.textContent = t.getAttribute('label') || `Tab ${i + 1}`;
          b.setAttribute('role', 'tab');
          b.setAttribute('aria-selected', String(t.hasAttribute('active')));
          b.tabIndex = t.hasAttribute('active') ? 0 : -1;
          b.addEventListener('click', () => this.select(i));
          return b;
        }),
      );
    }
  }

  // ---------- rn-progress ----------

  class RnProgress extends Base {
    static observedAttributes = ['value', 'max', 'label'];
    constructor() {
      super(
        `
:host { display: block; }
.top { display: flex; justify-content: space-between; margin-bottom: 6px; }
.top:has(.label:empty) { display: none; }
.pct { font: 600 12px var(--rn-mono); color: var(--rn-accent); }
.bar { position: relative; height: 8px; overflow: hidden; border: 1px solid var(--rn-line); background: var(--rn-panel-2); }
.fill { position: absolute; inset: 0 auto 0 0; background: var(--rn-accent); box-shadow: var(--rn-glow); transition: width .2s; }
:host(:not([value])) .fill { width: 30% !important; animation: slide 1.1s linear infinite; }
@keyframes slide { from { left: -30%; } to { left: 100%; } }`,
        `<div class="top"><span class="label"></span><span class="pct"></span></div><div class="bar" role="progressbar"><div class="fill"></div></div>`,
      );
    }
    attributeChangedCallback() {
      const max = this.num('max', 100) || 100;
      const value = Math.min(max, Math.max(0, this.num('value', 0)));
      const pct = this.hasAttribute('value') ? Math.round((value / max) * 100) : null;
      this.$('.fill').style.width = pct === null ? '' : `${pct}%`;
      this.$('.label').textContent = this.getAttribute('label') || '';
      this.$('.pct').textContent = pct === null ? '' : `${pct}%`;
    }
  }

  // ---------- rn-tooltip ----------

  class RnTooltip extends Base {
    static observedAttributes = ['text'];
    constructor() {
      super(
        `
:host { display: inline-block; position: relative; }
.tip { position: absolute; left: 50%; bottom: calc(100% + 8px); transform: translateX(-50%); z-index: 10;
  width: max-content; max-width: 260px; padding: 6px 10px; pointer-events: none; opacity: 0; transition: opacity .12s;
  font: 13px var(--rn-body); color: var(--rn-fg); background: var(--rn-panel-2); border: 1px solid var(--rn-accent-2); }
:host(:hover) .tip, :host(:focus-within) .tip { opacity: 1; }`,
        `<slot></slot><span class="tip" role="tooltip"></span>`,
      );
    }
    attributeChangedCallback() {
      this.$('.tip').textContent = this.getAttribute('text') || '';
    }
  }

  // ---------- rn-notification ----------

  class RnNotification extends Base {
    static observedAttributes = ['type', 'title'];
    constructor() {
      super(
        `
:host { display: flex; gap: 12px; align-items: flex-start; padding: 10px 14px; min-width: 240px; max-width: 380px;
  background: var(--rn-bg); border: 1px solid var(--rn-line); border-left: 4px solid var(--rn-accent-2); box-shadow: var(--rn-glow);
  animation: in .18s ease-out; }
:host([type="success"]) { border-left-color: var(--rn-ok); }
:host([type="warning"]) { border-left-color: var(--rn-accent); }
:host([type="error"]) { border-left-color: var(--rn-danger); }
.title { display: block; font: 700 13px var(--rn-display); letter-spacing: .1em; text-transform: uppercase; }
.title:empty { display: none; }
.msg { font-size: 15px; }
@keyframes in { from { opacity: 0; transform: translateX(16px); } }`,
        `<div><span class="title"></span><div class="msg"><slot></slot></div></div>`,
      );
    }
    attributeChangedCallback() {
      this.$('.title').textContent = this.getAttribute('title') || '';
    }
  }

  function notify(message, options = {}) {
    let stack = document.getElementById('rn-notifications');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'rn-notifications';
      stack.style.cssText =
        'position:fixed;right:12px;bottom:12px;display:flex;flex-direction:column;gap:8px;z-index:2147483000;pointer-events:none';
      document.body.appendChild(stack);
    }
    const n = document.createElement('rn-notification');
    if (options.type) n.setAttribute('type', options.type);
    if (options.title) n.setAttribute('title', options.title);
    if (options.theme) n.setAttribute('theme', options.theme);
    n.textContent = message;
    stack.appendChild(n);
    playSound(options.sound ?? RednodeUI.sounds.notify);
    setTimeout(() => n.remove(), options.timeout ?? 4000);
    return n;
  }

  // ---------- tooltips for title attributes ----------
  //
  // Overlay windows are drawn off screen, where Chromium's own tooltips (a separate
  // desktop window) never show. So the kit draws them in the page: any element with a
  // title, also inside the kit's shadow roots (the title-bar icons), gets one after a
  // short hover. While it shows, the title moves to data-rn-title, so a page on the
  // desktop does not show both. Kit elements whose title is their heading are skipped.
  // The walk goes through shadow roots, so a kit control with a title (rn-toggle) gets
  // one when its inner parts are hovered. Each tooltip's fate goes to the console as
  // "[rn-tip] ..." (debug level), for the MCP server's window_console. The launcher's
  // Tooltips switch turns them off in every window (rn-no-tips on <html>).
  const HEADING_TITLE = new Set(['rn-window', 'rn-panel', 'rn-menu', 'rn-notification']);
  let tipBox = null;
  let tipTarget = null;
  let tipTimer = 0;
  let tipDismissed = null; // closed by a press, key or wheel: no tooltip again until the cursor leaves it

  function titledIn(path) {
    for (const node of path) {
      if (node instanceof ShadowRoot) continue;
      if (!(node instanceof Element) || HEADING_TITLE.has(node.localName)) return null;
      if (node.getAttribute('title') || node.getAttribute('data-rn-title')) return node;
    }
    return null;
  }
  const tipName = (el) => el.getAttribute('title') || el.getAttribute('data-rn-title');
  function hideTip(e) {
    clearTimeout(tipTimer);
    if (tipTarget && e && e.type !== 'pointerleave' && e.type !== 'blur') tipDismissed = tipTarget;
    if (e && (e.type === 'pointerleave' || e.type === 'blur')) tipDismissed = null; // the cursor left
    if (tipTarget) {
      const shown = tipBox && !tipBox.hidden;
      console.debug(`[rn-tip] ${shown ? 'hid' : 'dropped before showing'} "${tipName(tipTarget)}" (${e?.type || 'moved on'})`);
    }
    if (tipTarget?.hasAttribute('data-rn-title')) {
      if (!tipTarget.hasAttribute('title')) tipTarget.setAttribute('title', tipTarget.getAttribute('data-rn-title'));
      tipTarget.removeAttribute('data-rn-title');
    }
    tipTarget = null;
    if (tipBox) tipBox.hidden = true;
  }
  function showTip(target) {
    const text = target.getAttribute('title');
    if (!text || !target.isConnected) {
      console.debug(`[rn-tip] skipped "${tipName(target)}": ${target.isConnected ? 'no title' : 'no longer on the page'}`);
      return;
    }
    target.setAttribute('data-rn-title', text);
    target.removeAttribute('title');
    placeTip(target, text);
  }
  function placeTip(target, text) {
    if (!tipBox) {
      tipBox = document.createElement('div');
      tipBox.id = 'rn-tip';
      tipBox.setAttribute('role', 'tooltip');
      tipBox.style.cssText =
        'position:fixed;z-index:2147483001;pointer-events:none;max-width:280px;padding:5px 9px;white-space:pre-line;' +
        'font:500 14px var(--rn-body);color:var(--rn-fg);background:var(--rn-panel-2);border:1px solid var(--rn-accent-2)';
      document.body.appendChild(tipBox);
    }
    tipBox.textContent = text;
    tipBox.hidden = false;
    // Below the element, centred, kept inside the page; above it when there is no room below.
    const r = target.getBoundingClientRect();
    const w = tipBox.offsetWidth;
    const h = tipBox.offsetHeight;
    const x = Math.min(Math.max(4, r.left + r.width / 2 - w / 2), innerWidth - w - 4);
    const y = r.bottom + 6 + h <= innerHeight - 4 ? r.bottom + 6 : Math.max(4, r.top - h - 6);
    tipBox.style.left = `${x}px`;
    tipBox.style.top = `${y}px`;
    console.debug(`[rn-tip] showed "${text}" at ${Math.round(x)},${Math.round(y)} (page ${innerWidth}x${innerHeight})`);
  }
  // Every move is checked, not only pointerover: in the game, Chromium sent pointerover
  // when the cursor entered a title bar but not when it went on into an icon, while the
  // moves themselves named the icon (found with the debugger on 2026-10-17).
  function onPointer(e) {
    if (document.documentElement.hasAttribute('rn-no-tips')) return; // the player turned them off
    const target = titledIn(e.composedPath());
    if (target === tipTarget) return;
    if (target && target === tipDismissed) return; // a null target (no title here) hides a shown tip
    tipDismissed = null;
    hideTip();
    if (!target) return;
    tipTarget = target;
    console.debug(`[rn-tip] hover "${tipName(target)}" (${e.type})`);
    tipTimer = setTimeout(() => showTip(target), 500);
  }
  // A tooltip whose text changed (the ui builder's set({ tip }), #55): a shown one takes the new
  // text, or hides when cleared. One closed by a press shows again after the usual pause, since
  // the cursor is still on it (a press on Generate that sets "Generating..." shows that).
  function retip(el) {
    if (document.documentElement.hasAttribute('rn-no-tips')) return;
    if (el === tipTarget && tipBox && !tipBox.hidden) {
      const text = el.getAttribute('data-rn-title');
      if (text) placeTip(el, text);
      else hideTip();
    } else if (el === tipDismissed && el.getAttribute('title')) {
      tipDismissed = null;
      clearTimeout(tipTimer);
      tipTarget = el;
      tipTimer = setTimeout(() => showTip(el), 500);
    }
  }
  for (const type of ['pointerover', 'pointermove']) document.addEventListener(type, onPointer, true);
  for (const type of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(type, hideTip, true);
  document.documentElement.addEventListener('pointerleave', hideTip);
  window.addEventListener('blur', hideTip);

  // ---------- registration ----------

  const RednodeUI = {
    version: '0.1.0',
    /** Default sounds by kind ('press', 'hover', 'notify'). Game sound event names; unverified ones may be silent. */
    sounds: { press: null, hover: null, notify: null },
    playSound,
    notify,
    /** Shows a control's changed title at once when its tooltip is showing, or again after a press closed it. */
    retip,
  };
  window.RednodeUI = RednodeUI;

  const elements = {
    'rn-window': RnWindow,
    'rn-panel': RnPanel,
    'rn-button': RnButton,
    'rn-toggle': RnToggle,
    'rn-slider': RnSlider,
    'rn-input': RnInput,
    'rn-select': RnSelect,
    'rn-option': RnOption,
    'rn-list': RnList,
    'rn-item': RnItem,
    'rn-menu': RnMenu,
    'rn-menu-item': RnMenuItem,
    'rn-tabs': RnTabs,
    'rn-tab': RnTab,
    'rn-progress': RnProgress,
    'rn-tooltip': RnTooltip,
    'rn-notification': RnNotification,
  };
  for (const [name, cls] of Object.entries(elements)) {
    if (!customElements.get(name)) customElements.define(name, cls);
  }

  // The app's key on a page that fills the screen (0.67.1): REDnode keeps the page, so its own view
  // (an editor's viewport, gizmo and camera) keeps the mouse, and the key hides only the page's
  // rn-windows, its panels. `panels` says so; the page then shows them again on the next press.
  if (window.rednode?.on) {
    window.rednode.on((m) => {
      if (m?.event !== 'app-key') return;
      const hide = m.panels === true && m.shown === false;
      for (const w of document.querySelectorAll('rn-window')) w.toggleAttribute('key-hidden', hide);
    });
  }
})();
