// The Mod Editor's New mod templates: each a function of the mod's id and name answering its files.
// Every one is a working REDnode package: switched on, it runs as it is, and the modder edits from there.

const manifest = (fields) => `${JSON.stringify(fields, null, 2)}\n`;

const PAGE_HEAD = (name) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${name}</title>
<!-- REDnode's UI kit (rn-window, rn-button...) and the rednode package for this page. -->
<script src="rednode://ui/rednode-ui.js"></script>
<script type="importmap">{ "imports": { "rednode": "rednode://sdk/index.js" } }</script>`;

export const TEMPLATES = {
  page: {
    label: 'Page app',
    about: 'A window drawn as a web page: HTML, CSS and JavaScript, with the UI kit.',
    files: (id, name) => ({
      'rednode-app.json': manifest({
        id, name, version: '0.1.0', author: '', description: `${name}: a page app made in the Mod Editor.`,
        entry: 'index.html', kind: 'window', width: 420, height: 260, resizable: true, minWidth: 300, minHeight: 180,
        anchor: 'center', open: true,
      }),
      'index.html': `${PAGE_HEAD(name)}
<style>
  html, body { margin: 0; width: 100vw; height: 100vh; overflow: hidden; background: transparent; }
  rn-window { position: absolute; inset: 0; }
  #where { font: 13px var(--rn-mono); color: var(--rn-fg); }
</style>
</head>
<body>
  <rn-window title="${name}" draggable closable>
    <p id="where">Waiting for the game...</p>
    <rn-button id="refresh">Where is V?</rn-button>
  </rn-window>
<script type="module" src="app.js"></script>
</body>
</html>
`,
      'app.js': `// ${name}: this page's script. Save it while the game runs and the window reloads.
import { game } from 'rednode';

const where = document.getElementById('where');

async function refresh() {
  try {
    const p = await game.player.position();
    where.textContent = \`X \${p.x.toFixed(1)}   Y \${p.y.toFixed(1)}   Z \${p.z.toFixed(1)}\`;
  } catch (err) {
    where.textContent = err.message;
  }
}

document.getElementById('refresh').addEventListener('click', refresh);
refresh();
`,
    }),
  },

  mod: {
    label: 'Node mod',
    about: 'Code that runs in Node beside the game, with a window from the ui builder. No HTML.',
    files: (id, name) => ({
      'rednode-app.json': manifest({
        id, name, version: '0.1.0', author: '', description: `${name}: a Node mod made in the Mod Editor.`,
        main: 'mod.mjs', open: true,
      }),
      'mod.mjs': `// ${name}: a Node mod. It runs in the REDnode host, outside the game, and restarts when
// you save it. console.log lines go to the Mod Editor's log and REDnode's Mod log.
import { game, ui } from 'rednode';

const where = ui.text('Waiting for the game...');
let loads = 0;
const loaded = ui.text('Saves loaded: 0', { tone: 'dim' });

ui.window({
  title: ${JSON.stringify(name)},
  anchor: 'right',
  x: -40,
  width: 340,
  height: 220,
  children: [
    ui.heading('Where is V'),
    where,
    ui.button('Refresh', refresh, { tip: "Read V's position now" }),
    loaded,
  ],
});

async function refresh() {
  try {
    const p = await game.player.position();
    where.set({ text: \`X \${p.x.toFixed(1)}   Y \${p.y.toFixed(1)}   Z \${p.z.toFixed(1)}\` });
  } catch (err) {
    where.set({ text: err.message, tone: 'dim' });
  }
}

game.on('PlayerPuppet.OnGameAttached', () => {
  loads += 1;
  loaded.set({ text: \`Saves loaded: \${loads}\` });
  refresh();
});

refresh();
console.log(${JSON.stringify(`${name} started`)});
`,
    }),
  },

  hud: {
    label: 'HUD widget',
    about: 'A small page on the HUD, shown while playing and hidden in menus.',
    files: (id, name) => ({
      'rednode-app.json': manifest({
        id, name, version: '0.1.0', author: '', description: `${name}: a HUD widget made in the Mod Editor.`,
        entry: 'index.html', kind: 'hud', hideWith: ['menu', 'photo-mode', 'scene', 'main-menu'],
        width: 260, height: 48, anchor: 'top', x: 0, y: 120, open: true,
      }),
      'index.html': `${PAGE_HEAD(name)}
<style>
  html, body { margin: 0; width: 260px; height: 48px; overflow: hidden; background: transparent; }
  .strip { position: absolute; inset: 6px 0 auto 0; display: flex; justify-content: center; gap: 8px; padding: 6px 12px;
    background: linear-gradient(90deg, transparent, var(--rn-bg) 12%, var(--rn-bg) 88%, transparent);
    font: 600 15px var(--rn-mono); color: var(--rn-fg); white-space: nowrap; }
  .k { color: var(--rn-accent); font-size: 11px; letter-spacing: .14em; }
</style>
</head>
<body theme="hud">
  <div class="strip"><span class="k">Z</span><span id="z">-</span></div>
<script type="module">
  // V's height, once a second. A HUD widget takes no clicks: it only shows.
  import { game } from 'rednode';
  const z = document.getElementById('z');
  setInterval(async () => {
    try {
      z.textContent = (await game.player.position()).z.toFixed(1);
    } catch {
      // no player yet
    }
  }, 1000);
</script>
</body>
</html>
`,
    }),
  },

  service: {
    label: 'Service',
    about: 'Functions other mods (and AI assistants, with @tool) can call by this mod\'s id.',
    files: (id, name) => ({
      'rednode-app.json': manifest({
        id, name, version: '0.1.0', author: '', description: `${name}: a service made in the Mod Editor.`,
        service: 'service.mjs', open: true,
      }),
      'service.mjs': `// ${name}: every function this file exports can be called by other packages, as
// service.connect(${JSON.stringify(id)}). The JSDoc describes each one: REDnode checks calls
// against it, and @tool lets an AI assistant call it too.
import { service } from 'rednode';

let notes = [];

/**
 * Every note so far.
 * @tool
 * @readonly
 * @returns {string[]} The notes, oldest first.
 */
export function list() {
  return notes;
}

/**
 * Adds a note.
 * @tool
 * @param {string} text What to note.
 * @returns {number} How many notes there are now.
 */
export function add(text) {
  notes.push(String(text));
  service.emit('added', { text, by: service.caller()?.name ?? 'unknown' });
  return notes.length;
}
`,
    }),
  },
};
