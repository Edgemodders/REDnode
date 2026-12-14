// V acting test (#47, REDnode 0.78.0): docs/world.md, "V as an actor: the call (0.78.0)".
//
//   1 Write    world.writeWorkspot on V's own skeleton (player_woman_skeleton.rig or the man's):
//              V's idle, a wave and a gesture, from V's own animation sets
//   2 Play     world.useWorkspot("player", { workspot, tier, camera }), the jumps by name,
//              world.workspotState("player"), world.stopWorkspot("player")
//   2b Hold    #70 (REDnode 0.98.0): restrictions (GameplayRestriction.NoCombat) and blockAim
//              on V while V acts, lifted however it ends; "me once" (loop: false, the workspot
//              written with freeze: true) and world.stopWorkspot("player", { atEnd: true })
//   3 Camera   the spike: a bare entity carrying a gameCameraComponent, placed facing V and
//              switched on with Activate, in place of V's own first person camera, with V's
//              third-person body (gameActivateTPPRepresentationEvent) on or off. Moved around V
//              with world.move. Whether any of it gives a usable view is what the test says
//
// Every call, its answer and its time go to the log; what shows on screen is for the player to say.

import { api, game, ui, world } from 'rednode';

const RIGS = {
  wa: 'base\\characters\\entities\\player\\player_woman_skeleton.rig',
  ma: 'base\\characters\\entities\\player\\player_man_skeleton.rig',
};
// V's own idle (its set names player_man_skeleton.rig; #47's spike played it on both skeletons).
const IDLE = { set: 'base\\animations\\player\\interactive_scene\\player_male__stand_thorton_mackinaw__2h_on_sides__01.anims', anim: 'stand_thorton_mackinaw__2h_on_sides__01', name: 'idle' };
// A wave and a "me" gesture from V's own standing set, one per skeleton.
const GESTURES = {
  wa: 'base\\animations\\player\\interactive_scene\\player_female__stand__2h_on_sides.anims',
  ma: 'base\\animations\\player\\interactive_scene\\player_male__stand__2h_on_sides.anims',
};
const GAME_WORKSPOTS = [
  ['base\\workspots\\player\\ground\\player__stand_ground__idle__01.workspot', "The game's: stand idle"],
  ['base\\workspots\\player\\ground\\player__stand__dance__01.workspot', "The game's: dance"],
];
// A bare gameObject with no components, from the game's own files.
const EMPTY = 'base\\quest\\minor_quests\\mq061\\entities\\mq061_empty_entity.ent';

let written = null; // what world.writeWorkspot answered
let choice = 'written';
let tier = 0; // 0: leave the tier alone
let follows = true;
let camera = null; // { id, ref, around (degrees from V's front), on }
let distance = 3;
let height = 1.6;
let blend = 0.5;
let highPriority = false;
let tppOn = false;
let busy = '';
let noCombat = true; // #70
let noAim = true;

const status = ui.text('Load a save, stand on open ground, then press Write V\'s workspot.', { tone: 'dim' });
const log = ui.list({ keep: 800 });
function say(text) {
  log.push(`${new Date().toLocaleTimeString()}  ${text}`);
  console.log(text);
}
async function step(label, fn) {
  if (busy) return say(`${label}: not run, ${busy} is still running`);
  busy = label;
  const started = performance.now();
  try {
    const note = await fn();
    say(`${label}: ${note ?? 'done'} (${(performance.now() - started).toFixed(0)} ms)`);
  } catch (err) {
    say(`${label} failed: ${err.message}`);
  } finally {
    busy = '';
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (p) => Promise.resolve(p).catch((err) => `(${err.message})`);

async function player() {
  const v = await api.GetPlayer(game.instance);
  if (!v) throw new Error('No player: load a save first');
  return v;
}

// ---- 1. V's workspot ----------------------------------------------------------------

const writeIt = () =>
  step("Write V's workspot", async () => {
    const body = await game.player.body();
    written = await world.writeWorkspot(`v_acting_${body}`, {
      rig: RIGS[body],
      clips: [
        IDLE,
        { set: GESTURES[body], anim: 'stand__2h_on_sides__01__rh_hi__01', name: 'wave' },
        { set: GESTURES[body], anim: 'stand__2h_on_sides__01__me__01', name: 'me' },
        // #70: played once, holding its last frame (freeze), for Stop at the clip's end.
        { set: GESTURES[body], anim: 'stand__2h_on_sides__01__me__01', name: 'me_once', loop: false },
      ],
      freeze: true,
    });
    say(`  ${written.path}: ${written.entries.map((e) => `${e.name} ${e.entry}`).join(', ')}`);
    return `for a ${body} V on ${RIGS[body].split('\\').pop()}; ${written.swap ? `swapped in via ${written.swap.via}` : 'not swapped'}`;
  });

// ---- 2. Play on V -----------------------------------------------------------------------

const playIt = () =>
  step('Play on V', async () => {
    const workspot = choice === 'written' ? written?.path : choice;
    if (!workspot) throw new Error("Press Write V's workspot first");
    const r = await world.useWorkspot('player', {
      workspot,
      camera: follows,
      ...(tier ? { tier } : {}),
      ...(noCombat ? { restrictions: ['GameplayRestriction.NoCombat'] } : {}),
      ...(noAim ? { blockAim: true } : {}),
    });
    if (!r.started) return `not started: ${r.why}`;
    const s = await world.workspotState('player');
    const held = r.held ? `held: ${r.held.restrictions.join(', ') || 'no restrictions'}${r.held.blockAim ? ', no aiming' : ''}` : 'nothing held';
    return `started (device ${r.device?.hash}); in workspot ${s.inWorkspot}, scene tier ${s.tier}; ${held}. Press F10 and try to walk and look around`;
  });

const jump = (name) =>
  step(`Jump to ${name}`, async () => {
    const done = await world.jumpWorkspot('player', name);
    return done ? 'sent. Say whether V moved to it' : 'answered false: V is not in the workspot';
  });

const state = () =>
  step('State', async () => {
    const s = await world.workspotState('player');
    const v = await player();
    const effects = await api.GameInstance.GetStatusEffectSystem(game.instance);
    const noCombatOn = await effects.HasStatusEffect(await v.GetEntityID(), 'GameplayRestriction.NoCombat').catch((err) => `(${err.message})`);
    return `in workspot ${s.inWorkspot}, scene tier ${s.tier}, workspot ${s.workspot ?? 'none'}, active ${s.isActive}, entering ${s.entering}, exiting ${s.exiting}; NoCombat on V: ${noCombatOn}`;
  });

const watch = () =>
  step('Watch 10 s', async () => {
    const v = await player();
    const start = await v.GetWorldPosition();
    for (let i = 1; i <= 10; i += 1) {
      await wait(1000);
      const [s, p] = await Promise.all([world.workspotState('player'), v.GetWorldPosition()]);
      const moved = Math.hypot(p.X - start.X, p.Y - start.Y, p.Z - start.Z);
      say(`  ${i} s: in workspot ${s.inWorkspot}, scene tier ${s.tier}, moved ${moved.toFixed(2)} m`);
    }
    return 'say whether V could walk, turn or look around';
  });

const stopAtEnd = () =>
  step("Stop at the clip's end", async () => {
    const from = performance.now();
    const had = await world.stopWorkspot('player', { atEnd: true });
    const s = await world.workspotState('player');
    return `${had ? 'V let go' : 'answered false (another stop came first)'} after ${(performance.now() - from).toFixed(0)} ms; now in workspot ${s.inWorkspot}. Say whether V went from the last pose with no hitch`;
  });

const stopIt = (fast) =>
  step(fast ? 'Stop' : "Stop (the game's own)", async () => {
    const had = await world.stopWorkspot('player', { fast });
    const s = await world.workspotState('player');
    return `${had ? 'V was acting' : 'V was not acting for this app'}; now in workspot ${s.inWorkspot}, scene tier ${s.tier}. Say whether V walks again`;
  });

// ---- 3. A third-person camera (the spike) ---------------------------------------------------

// The camera's place on a circle around V, and the turn that looks at V's chest from there.
async function cameraPlace() {
  const v = await player();
  const p = await v.GetWorldPosition();
  const f = await v.GetWorldForward();
  const front = Math.atan2(f.Y, f.X) + (camera?.around ?? 0) * (Math.PI / 180);
  const at = { x: p.X + Math.cos(front) * distance, y: p.Y + Math.sin(front) * distance, z: p.Z + height };
  const look = { x: p.X - at.x, y: p.Y - at.y, z: p.Z + 1.3 - at.z };
  const yaw = (Math.atan2(look.y, look.x) * 180) / Math.PI - 90; // 0 faces +Y
  const pitch = (Math.atan2(look.z, Math.hypot(look.x, look.y)) * 180) / Math.PI;
  // yaw about Z, then pitch about X: q = qz * qx
  const hz = (yaw * Math.PI) / 360;
  const hx = (pitch * Math.PI) / 360;
  const orientation = { i: Math.cos(hz) * Math.sin(hx), j: Math.sin(hz) * Math.sin(hx), k: Math.sin(hz) * Math.cos(hx), r: Math.cos(hz) * Math.cos(hx) };
  return { at, orientation, yaw, pitch };
}

const cameraOn = () =>
  step('Camera on', async () => {
    if (camera) await cameraOffNow();
    camera = { around: 0 };
    const place = await cameraPlace();
    const component = await api.$new('gameCameraComponent', { name: 'rednode_camera' });
    const { id, entity } = await world.spawn({ template: EMPTY, position: place.at, orientation: place.orientation, components: [component], ground: false, tags: ['v-acting-test'] });
    const e = entity ?? (await world.entity(id));
    const cam = e ? await e.FindComponentByName('rednode_camera') : null;
    camera = { id, ref: cam, around: 0 };
    if (!cam) return `camera entity ${id.hash} spawned, but its camera component was not found`;
    if (highPriority) say(`  SetIsHighPriority: ${await quiet(cam.SetIsHighPriority(true))}`);
    const fov = await quiet(cam.GetFOV());
    const answer = await quiet(cam.Activate(blend, false));
    return `entity ${id.hash} ${distance} m in front of V, ${height} m up, yaw ${place.yaw.toFixed(0)}, pitch ${place.pitch.toFixed(0)}; FOV ${fov}; Activate answered ${answer}. Say what the screen shows`;
  });

const around = (degrees) =>
  step(`Around V ${degrees > 0 ? '+' : ''}${degrees}°`, async () => {
    if (!camera) throw new Error('Press Camera on first');
    camera.around = (camera.around + degrees + 360) % 360;
    const place = await cameraPlace();
    const moved = await world.move(camera.id, place.at, place.orientation);
    return `moved ${moved} to ${camera.around}° from V's front. Say whether the view moved with it`;
  });

async function cameraOffNow() {
  const was = camera;
  camera = null;
  if (!was) return 'no camera';
  const answer = was.ref ? await quiet(was.ref.Deactivate(blend, false)) : 'no component';
  await wait(Math.max(100, blend * 1000));
  const removed = await world.remove(was.id).catch(() => false);
  return `Deactivate answered ${answer}; removed ${removed}`;
}
const cameraOff = () => step('Camera off', async () => `${await cameraOffNow()}. Say whether V's own view came back`);

const thirdPersonBody = (on) =>
  step(`V's third-person body ${on ? 'on' : 'off'}`, async () => {
    const v = await player();
    await v.QueueEvent(await api.$new(on ? 'gameActivateTPPRepresentationEvent' : 'gameDeactivateTPPRepresentationEvent'));
    tppOn = on;
    return `event queued. Say whether V shows a head and a whole body in the camera's view`;
  });

// ---- Give V back --------------------------------------------------------------------------

const giveBack = () =>
  step('Give V back', async () => {
    const stopped = await world.stopWorkspot('player').catch((err) => `(${err.message})`);
    const cam = await cameraOffNow();
    if (tppOn) await quiet((await player()).QueueEvent(await api.$new('gameDeactivateTPPRepresentationEvent')));
    tppOn = false;
    let n = 0;
    for (const s of world.spawned()) if (await world.remove(s.id).catch(() => false)) n += 1;
    const s = await world.workspotState('player').catch(() => null);
    return `stop ${stopped}; camera: ${cam}; ${n} more removed; in workspot ${s?.inWorkspot}, scene tier ${s?.tier}`;
  });

ui.window({
  title: 'V acting test (#47)',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 680,
  height: 860,
  closable: true,
  children: [
    status,
    ui.heading("1. A workspot on V's own skeleton"),
    ui.row(ui.button("Write V's workspot", writeIt)),
    ui.heading('2. V acts it out'),
    ui.select('Workspot', [{ value: 'written', label: "V's own (written above): idle, wave, me" }, ...GAME_WORKSPOTS.map(([value, label]) => ({ value, label }))], { value: choice, onChange: (v) => (choice = v) }),
    ui.select('Scene tier while it plays', [
      { value: '0', label: 'Leave it (1, full gameplay)' },
      { value: '2', label: '2: staged gameplay' },
      { value: '3', label: '3: limited gameplay' },
      { value: '4', label: '4: first person cinematic' },
      { value: '5', label: '5: cinematic' },
    ], { value: '0', onChange: (v) => (tier = Number(v)) }),
    ui.toggle('The first person camera follows the animation', (on) => (follows = on), { checked: true }),
    ui.toggle('Hold GameplayRestriction.NoCombat on V while it plays (#70)', (on) => (noCombat = on), { checked: true }),
    ui.toggle('Block aiming while it plays (#70)', (on) => (noAim = on), { checked: true }),
    ui.row(ui.button('Play on V', playIt), ui.button('State', state, { variant: 'ghost' }), ui.button('Watch 10 s', watch, { variant: 'ghost' })),
    ui.row(...['idle', 'wave', 'me', 'me_once'].map((n) => ui.button(`Jump: ${n.replace('_', ' ')}`, () => jump(n), { variant: 'ghost' }))),
    ui.row(ui.button('Stop', () => stopIt(true)), ui.button("Stop (the game's own)", () => stopIt(false), { variant: 'ghost' }), ui.button("Stop at the clip's end", stopAtEnd, { variant: 'ghost' })),
    ui.heading('3. A third-person view (spike)'),
    ui.select('Distance', ['1.5', '2', '3', '4', '6'].map((v) => ({ value: v, label: `${v} m` })), { value: String(distance), onChange: (v) => (distance = Number(v)) }),
    ui.select('Height', ['0.8', '1.2', '1.6', '2.2'].map((v) => ({ value: v, label: `${v} m above V's feet` })), { value: String(height), onChange: (v) => (height = Number(v)) }),
    ui.select('Blend', ['0', '0.5', '1.5'].map((v) => ({ value: v, label: `${v} s` })), { value: String(blend), onChange: (v) => (blend = Number(v)) }),
    ui.toggle('High priority (SetIsHighPriority)', (on) => (highPriority = on)),
    ui.row(ui.button('Camera on', cameraOn), ui.button('Around V -45°', () => around(-45), { variant: 'ghost' }), ui.button('Around V +45°', () => around(45), { variant: 'ghost' }), ui.button('Camera off', cameraOff, { variant: 'ghost' })),
    ui.row(ui.button("V's third-person body on", () => thirdPersonBody(true), { variant: 'ghost' }), ui.button('off', () => thirdPersonBody(false), { variant: 'ghost' })),
    ui.row(ui.button('Give V back', giveBack, { variant: 'ghost' })),
    log,
  ],
});
say('V acting test 0.2.0 ready');
