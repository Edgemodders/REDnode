// Surface spike (R67-1, #67 route C): a window of this mod drawn by the overlay as a picture on a
// rectangle that follows an entity, such as the phone in V's hand (docs/overlay.md, "A window's
// page on a mesh (#67)"). Questions it answers:
//   3  can the item in V's hand be followed each frame (its entity's transform, read by the plugin)
//   4  does the first-person view's own field of view throw the corners off (a field of view of the
//      surface's own, to try against the camera's)
// and how it looks: the picture's perspective, lag behind the hand, and the cost a frame (the
// plugin logs "Surfaces:" lines with the microseconds a frame every 600 frames).
//
// 0.2.0 (#78): **Input on the face** passes the mouse on the drawn face to the window: its Tap
// button counts taps, its toggle flips, and its feed scrolls with the wheel, all on the face.
//
// What it follows: the item in V's right or left hand slot (the phone clip puts Items.crowd_cellphone
// in AttachmentSlots.WeaponRight; V's own gun is there when drawn, which tests the same path), a
// suitcase spawned in front of V, or V.

import { api, game, ui, world } from 'rednode';

// 0.1.2: the suitcase's own mesh through world.spawn's `mesh` (0.8 m tall, standing, its front +Y).
// 0.1.0's suitcase_small_placeholder.ent has no mesh, and 0.1.1's loot container
// (common_suitcase_small.ent) spawned with no visible mesh either.
const SUITCASE_MESH = 'base\\environment\\gameplay\\lootable_containers\\lootable_common_suitcase\\lootable_common_suitcase_medium_kitsch_a.mesh';
const FOLLOW = [
  ['right', "V's right hand (AttachmentSlots.WeaponRight)"],
  ['left', "V's left hand (AttachmentSlots.WeaponLeft)"],
  ['box', 'A suitcase in front of V'],
  ['v', 'V'],
];
// Starting faces for each, in the followed entity's frame (unverified for the hand items: the
// sliders find the right ones, and the log line "the face" records them for the next build).
const STARTS = {
  right: { offset: [0, 0, 0.05], euler: [0, 0, 0], size: [7, 14] },
  left: { offset: [0, 0, 0.05], euler: [0, 0, 0], size: [7, 14] },
  box: { offset: [0, 0.11, 0.45], euler: [180, 0, 0], size: [30, 60] }, // on its front, facing V
  v: { offset: [0, 1.2, 1.5], euler: [0, 0, 0], size: [30, 60] }, // 0.1.2: the picture faces -Y, back at V (0.1.1's 180 showed V its back)
};

let follow = 'right';
let face = structuredClone(STARTS.right); // offset metres, euler degrees, size centimetres
let fov = 0; // 0: the camera's own
let flat = false;
let input = false; // #78: the mouse on the face reaches the window
let running = false;
let entity = null; // the followed entity's id hash, as text
let box = null; // { id } of the spawned suitcase
let timer = null;
let busy = false;

const log = ui.list({ keep: 400, height: 220 });
function say(text) {
  log.push(`${new Date().toLocaleTimeString()}  ${text}`);
  console.log(text);
}
const status = ui.text('Press Start. Draw a weapon first to follow the right hand.', { tone: 'dim' });

// ---- The picture drawn on the surface: a window of this mod, with something that changes ----
const clock = ui.heading('--:--:--');
const counter = ui.text('frame 0');
const bars = ui.list({ keep: 6 });
let taps = 0;
const tapLine = ui.text('Taps: 0');
const feed = ui.list({ keep: 60, height: 160 });
for (let n = 1; n <= 40; n++) feed.push(`Feed line ${n}: scroll me with the wheel`);
ui.window({
  id: 'screen',
  title: 'EDGEphone test',
  width: 300,
  height: 600,
  anchor: 'right',
  x: 40,
  y: 0,
  closable: false,
  children: [
    ui.heading('REDnode'),
    ui.text('This page is drawn on the surface.', { tone: 'accent' }),
    clock,
    counter,
    ui.text('TOP LEFT', { tone: 'accent' }),
    bars,
    // #78: things to use on the face.
    ui.row(
      ui.button('Tap', () => {
        taps += 1;
        tapLine.set({ text: `Taps: ${taps}` });
        say(`Tapped on the page (${taps})`);
      }),
      tapLine,
    ),
    ui.toggle('A switch on the page', (on) => say(`The page's switch is ${on ? 'on' : 'off'}`)),
    feed,
    ui.text('BOTTOM', { tone: 'danger' }),
  ],
});
let ticks = 0;
setInterval(() => {
  ticks += 1;
  clock.set({ text: new Date().toLocaleTimeString() });
  counter.set({ text: `tick ${ticks}` });
  if (ticks % 2 === 0) bars.push('#'.repeat(1 + (ticks % 20)));
}, 1000);

// ---- What it follows ----
const idText = (id) => String(id?.hash ?? id ?? '');

async function player() {
  const v = await api.GetPlayer(game.instance);
  if (!v) throw new Error('No player: load a save first');
  return v;
}

async function followed() {
  const v = await player();
  if (follow === 'v') return idText(await v.GetEntityID());
  if (follow === 'box') {
    if (!box) {
      const p = await v.GetWorldPosition();
      const f = await v.GetWorldForward();
      const yaw = (Math.atan2(f.Y, f.X) * 180) / Math.PI - 90;
      const r = await world.spawn({ mesh: SUITCASE_MESH, position: { x: p.X + f.X * 1.5, y: p.Y + f.Y * 1.5, z: p.Z }, yaw: yaw + 180, tags: ['surface-spike'] });
      box = { id: r.id };
      say(`Spawned a suitcase (${r.id.hash}) 1.5 m in front of V`);
    }
    return idText(box.id);
  }
  const slot = follow === 'right' ? 'AttachmentSlots.WeaponRight' : 'AttachmentSlots.WeaponLeft';
  const ts = await api.GameInstance.GetTransactionSystem(game.instance);
  const item = await ts.GetItemInSlot(v, slot).catch(() => null);
  if (!item) return null;
  return idText(await item.GetEntityID());
}

function spec() {
  return {
    window: 'screen',
    entity: entity,
    offset: face.offset,
    euler: face.euler,
    size: [face.size[0] / 100, face.size[1] / 100],
    fov: fov || undefined,
    flat,
    input,
  };
}

async function send(why) {
  if (!running || !entity) return;
  await world.surface(spec());
  if (why) say(`${why}: the face ${JSON.stringify({ follow, offset: face.offset, euler: face.euler, size: face.size, fov: fov || 'camera', flat, input })}`);
}

// Every 250 ms: the item in the hand may change (drawn, holstered, the clip's phone_on).
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const now = await followed();
    if (now !== entity) {
      const was = entity;
      entity = now;
      if (!now) {
        await world.clearSurface('screen');
        say(`${was ? 'Lost' : 'No'} entity to follow (${follow}): nothing in that slot`);
        status.set({ text: 'Nothing to follow: nothing in that slot.' });
      } else {
        await send(`Following ${follow}, entity ${now}`);
        status.set({ text: `Following ${follow}, entity ${now}.` });
        await logPlace();
      }
    }
  } catch (err) {
    say(`Tick failed: ${err.message}`);
  } finally {
    busy = false;
  }
}

async function logPlace() {
  if (!entity) return;
  const e = await world.entity(entity);
  if (!e) return say('  the entity is not in the world');
  const p = await e.GetWorldPosition();
  const q = await e.GetWorldOrientation();
  const v = await player();
  const vp = await v.GetWorldPosition();
  say(`  at ${p.X.toFixed(2)}, ${p.Y.toFixed(2)}, ${p.Z.toFixed(2)} (${Math.hypot(p.X - vp.X, p.Y - vp.Y, p.Z - vp.Z).toFixed(2)} m from V's feet), turned i ${q.i.toFixed(3)} j ${q.j.toFixed(3)} k ${q.k.toFixed(3)} r ${q.r.toFixed(3)}; a ${await e.GetClassName().catch(() => '?')}`);
}

async function start() {
  if (running) return;
  running = true;
  entity = null;
  say(`Start: following ${follow}`);
  await tick();
  timer = setInterval(tick, 250);
}

async function stop() {
  running = false;
  clearInterval(timer);
  timer = null;
  entity = null;
  await world.clearSurface('screen').catch(() => false);
  say('Stopped: the window is drawn flat again');
  status.set({ text: 'Stopped.' });
}

async function removeBox() {
  if (!box) return;
  await world.remove(box.id).catch(() => false);
  box = null;
}

// ---- Controls ----
const live = (fn) => (v) => {
  fn(v);
  send().catch((err) => say(`Send failed: ${err.message}`));
};
const sliders = [];
function slider(label, get, set, min, max, step, unit) {
  const s = ui.slider(label, live(set), { min, max, step, value: get(), unit, live: true });
  sliders.push({ s, get });
  return s;
}
function resetSliders() {
  for (const { s, get } of sliders) s.set({ value: get() });
}

ui.window({
  id: 'main',
  title: 'Surface spike (R67-1)',
  width: 520,
  height: 900,
  anchor: 'left',
  x: 40,
  y: 60,
  closable: true,
  children: [
    status,
    ui.select('Follow', FOLLOW.map(([value, label]) => ({ value, label })), {
      value: follow,
      onChange: async (v) => {
        follow = v;
        face = structuredClone(STARTS[v]);
        resetSliders();
        if (v !== 'box') await removeBox();
        entity = null;
        if (running) await tick();
      },
    }),
    ui.row(ui.button('Start', () => start().catch((e) => say(`Start failed: ${e.message}`))), ui.button('Stop', () => stop(), { variant: 'ghost' }), ui.button('Log its place', () => logPlace().catch((e) => say(e.message)), { variant: 'ghost' })),
    ui.heading('The face, in the followed entity\'s frame'),
    slider('Offset X (right)', () => face.offset[0], (v) => (face.offset[0] = v), -1, 1, 0.005, 'm'),
    slider('Offset Y (forward)', () => face.offset[1], (v) => (face.offset[1] = v), -1, 2, 0.005, 'm'),
    slider('Offset Z (up)', () => face.offset[2], (v) => (face.offset[2] = v), -1, 2, 0.005, 'm'),
    slider('Yaw', () => face.euler[0], (v) => (face.euler[0] = v), -180, 180, 1, '°'),
    slider('Pitch', () => face.euler[1], (v) => (face.euler[1] = v), -180, 180, 1, '°'),
    slider('Roll', () => face.euler[2], (v) => (face.euler[2] = v), -180, 180, 1, '°'),
    slider('Width', () => face.size[0], (v) => (face.size[0] = v), 1, 100, 0.5, 'cm'),
    slider('Height', () => face.size[1], (v) => (face.size[1] = v), 1, 200, 0.5, 'cm'),
    ui.heading('Field of view (question 4)'),
    slider('Its own field of view (0: the camera\'s)', () => fov, (v) => (fov = v), 0, 110, 1, '°'),
    ui.toggle('Also draw the window flat', (on) => {
      flat = on;
      send().catch(() => {});
    }),
    // #78: the mouse on the drawn face reaches the window (F10 open).
    ui.toggle('Input on the face', (on) => {
      input = on;
      say(on ? 'Input on the face: with F10 open, click and scroll the page where it is drawn' : 'Input back to the window where it is on the screen');
      send().catch(() => {});
    }),
    ui.row(ui.button('Log the face', () => send('Asked').catch((e) => say(e.message)), { variant: 'ghost' }), ui.button('Remove the suitcase', () => removeBox(), { variant: 'ghost' })),
    log,
  ],
});
say('Surface spike 0.2.0 ready: draw a weapon, then Start');
