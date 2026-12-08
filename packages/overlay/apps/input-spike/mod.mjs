// Input spike (#57 step 3, for REDcode's tests run by an assistant; docs/game-tests.md, "Step 3:
// input spike"). Plays keys, mouse moves and clicks into the game through the plugin's experimental
// input.* bridge methods (REDnode 0.89.0), by one of three routes, and logs what the game read:
//
//   raw      WM_INPUT posted to the game's window, its record given to the game's GetRawInputData
//   buffer   the record added to the game's next GetRawInputBuffer read
//   message  WM_KEYDOWN, WM_MOUSEMOVE and the rest, posted
//
// F10's interactive mode takes the keys, so each play starts after a wait: press an action, then
// close F10 (or Alt+Tab away, for the plays with the game not in front).

import { game, ui } from 'rednode';

let route = 'raw';
let sink = false;
let delay = 3;
let busy = false;

const log = ui.list({ keep: 1000 });
function say(text) {
  log.push(`${new Date().toLocaleTimeString()}  ${text}`);
  console.log(text);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ACTIONS = [
  ['Walk forward 2 s (W)', [{ key: 'W', hold: 2000 }]],
  ['Turn right (mouse)', [{ mouse: { dx: 800, over: 600 } }]],
  ['Look up (mouse)', [{ mouse: { dy: -300, over: 400 } }]],
  ['Jump (Space)', [{ key: 'Space', hold: 100 }]],
  ['Crouch (C)', [{ key: 'C', hold: 100 }]],
  ['Fire (left click)', [{ click: 'left', hold: 120 }]],
  ['Next weapon (wheel)', [{ wheel: -1 }]],
  ['Open the map (M)', [{ key: 'M' }]],
  ['Open the inventory (I)', [{ key: 'I' }]],
  ['Pause menu (Esc)', [{ key: 'Esc' }]],
  ['Walk, turn and jump', [{ key: 'W', down: true }, { mouse: { dx: 400, over: 800 } }, { key: 'Space', hold: 100 }, { wait: 500 }, { key: 'W', up: true }]],
];

async function show(label, method, params) {
  try {
    say(`${label}: ${JSON.stringify(await game.call(method, params))}`);
  } catch (err) {
    say(`${label} failed: ${err.message}`);
  }
}

async function play(name, steps) {
  if (busy) return say(`${name}: not run, a play is still under way`);
  busy = true;
  try {
    say(`${name}: by ${route}${sink ? ' (INPUTSINK)' : ''}, starting in ${delay} s: close F10${delay > 3 ? ' or Alt+Tab away' : ''}`);
    await wait(delay * 1000);
    const r = await game.call('input.inject', { route, sink, steps });
    say(`${name}: playing ${r.events} events over ${r.ms} ms, the game ${r.inFront ? 'in front' : 'NOT in front'}`);
    await wait(r.ms + 800);
    const s = await game.call('input.state');
    say(`${name}: done. Counts ${JSON.stringify(s.counts)}; first callers ${JSON.stringify(s.firstCallers)}; the game ${s.inFront ? 'in front' : 'NOT in front'}`);
  } catch (err) {
    say(`${name} failed: ${err.message}`);
  } finally {
    busy = false;
  }
}

ui.window({
  title: 'Input spike (#57)',
  width: 700,
  height: 760,
  closable: true,
  children: [
    ui.text('Pick a route, press an action, then close F10 before the wait ends. Watch V, then read the line it logs.', { tone: 'dim' }),
    ui.select('Route', [
      { value: 'raw', label: 'raw: WM_INPUT and GetRawInputData' },
      { value: 'buffer', label: 'buffer: GetRawInputBuffer' },
      { value: 'message', label: 'message: WM_KEYDOWN and the rest' },
    ], { value: route, onChange: (v) => (route = v) }),
    ui.select('Start after', [
      { value: '3', label: '3 s (close F10)' },
      { value: '8', label: '8 s (close F10, then Alt+Tab away)' },
    ], { value: '3', onChange: (v) => (delay = Number(v)) }),
    ui.toggle('Mark as INPUTSINK (input that came while another window was in front)', (on) => (sink = on)),
    ui.row(
      ui.button('Devices', () => show('Devices', 'input.devices')),
      ui.button('Counts', () => show('Counts', 'input.state')),
      ui.button('Stop', () => show('Stop', 'input.stop')),
    ),
    ...ACTIONS.map(([name, steps]) => ui.button(name, () => play(name, steps))),
    log,
  ],
});
say('Input spike 0.1.0 ready');
