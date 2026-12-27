// Cursor spike (S1, docs/semi-native.md): asks the plugin to draw a copy of the game's own cursor where
// the game draws it (cursor.probe), shows where the game says its cursor is (game-cursor events, every
// 15 frames), and reads or hides the game's cursor through REDnodeGameCursor (REDnodeCursor.reds).
// Questions: does the copy sit on the game's cursor (which scale and offset), does it lag behind it
// while the mouse moves, what contexts the cursor goes through (Default, Hover, ...), and whether the
// game's cursor can be hidden.

const $ = (id) => document.getElementById(id);
const lines = [];
function say(text) {
  const line = `${new Date().toLocaleTimeString()}  ${text}`;
  lines.push(line);
  if (lines.length > 300) lines.shift();
  $('log').textContent = lines.slice(-60).join('\n');
  $('log').scrollTop = $('log').scrollHeight;
  console.log(`[cursor-spike] ${text}`);
}
const clean = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

const settings = () => ({
  scaleX: Number($('scaleX').value),
  scaleY: Number($('scaleY').value),
  offX: Number($('offX').value),
  offY: Number($('offY').value),
  alpha: Number($('alpha').value) / 100,
});
let probeOn = false;
let overOn = false;
async function send(why) {
  const s = { ...settings(), on: probeOn, over: overOn };
  try {
    await window.rednode.call('cursor.probe', s);
    if (why) say(`${why}: ${JSON.stringify(s)}`);
  } catch (err) {
    say(`The probe failed: ${clean(err)}`);
  }
}

async function state() {
  try {
    const text = await window.rednode.call('rtti.call', { class: 'REDnodeGameCursor', fn: 'State', args: [] });
    const value = typeof text === 'string' ? text : JSON.stringify(text);
    say(`State: ${value}`);
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  } catch (err) {
    say(`State failed: ${clean(err)} (are REDnode 0.105.0's scripts in the game?)`);
    return null;
  }
}

$('probe').addEventListener('change', (e) => {
  probeOn = !!e.detail.checked;
  send(probeOn ? 'The copy is drawn' : 'The copy is off');
});
$('over').addEventListener('change', (e) => {
  overOn = !!e.detail.checked;
  send(overOn ? 'The copy only over REDnode windows' : 'The copy everywhere');
});
$('hide').addEventListener('change', async (e) => {
  const hidden = !!e.detail.checked;
  try {
    const ok = await window.rednode.call('rtti.call', { class: 'REDnodeGameCursor', fn: 'Hide', args: [hidden] });
    say(ok === false ? 'No game cursor to hide yet: open a game menu first' : hidden ? "The game's cursor is hidden" : "The game's cursor shows again");
  } catch (err) {
    say(`Hide failed: ${clean(err)}`);
  }
});
for (const id of ['scaleX', 'scaleY', 'offX', 'offY', 'alpha']) $(id).addEventListener('input', () => send());
$('state').addEventListener('click', () => state());
$('fit').addEventListener('click', async () => {
  // The cursor layer's own size gives its units: reference pixels are 1080 high.
  const s = await state();
  const h = s?.rootSize?.[1];
  if (!h) return say('No cursor layer size: open a game menu with a cursor first');
  const scale = Math.round((1080 / h) * 1000) / 1000;
  $('scaleX').value = scale;
  $('scaleY').value = scale;
  send(`Scale from the cursor layer (${s.rootSize[0]} x ${h})`);
});
$('note').addEventListener('click', () => say(`FIT ${JSON.stringify(settings())}`));
$('copy').addEventListener('click', async () => {
  try {
    await window.rednode.call('clipboard.write', { text: lines.join('\n') });
    say('The log is on the clipboard');
  } catch (err) {
    say(`Copy failed: ${clean(err)}`);
  }
});

// Where the game says its cursor is, every 15 frames while the copy is drawn.
let lastContext = null;
window.rednode.on((m) => {
  if (m.event !== 'game-cursor') return;
  const perSecond = m.overMs ? Math.round((m.updates * 1000) / m.overMs) : 0;
  $('read').textContent = `Game cursor at ${m.x.toFixed(0)}, ${m.y.toFixed(0)} (its layer's units)\n${perSecond} moves a second; last move ${m.ageMs} ms ago`;
});
// The cursor's context, read twice a second while the copy is drawn, logged when it changes.
setInterval(async () => {
  if (!probeOn) return;
  try {
    const text = await window.rednode.call('rtti.call', { class: 'REDnodeGameCursor', fn: 'State', args: [] });
    const s = JSON.parse(typeof text === 'string' ? text : '{}');
    const ctx = s.context ? `${s.context}${s.visible ? '' : ' (hidden)'} / ${s.type}` : null;
    if (ctx && ctx !== lastContext) {
      lastContext = ctx;
      say(`Context: ${ctx}`);
    }
  } catch {
    // no game cursor yet
  }
}, 500);

say('Cursor spike 0.1.0 ready: pin it to the HUD, switch on Draw the copy, then open the inventory');
