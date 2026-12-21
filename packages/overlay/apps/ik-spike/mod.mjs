// IK spike: a hand held on another body, for the owner's grapples (REDcode's pair mode, PM3 Hold
// Together). What the game's files and scripts say (docs/world.md, "Hand IK on another body"):
//
//   - IKTargetAddEvent (entIKTargetAddEvent) queued on a person asks its animation graph to bend
//     one IK chain toward a target. The game's climbing does it on V's arms (ikLeftArm, ikRightArm),
//     with a target that follows the climbed entity. The NPC graph (humanoid.animgraph) and V's
//     (player_base.animgraph) both name the chains ikLeftArm, ikRightArm, ikLeftLeg, ikRightLeg.
//   - The target can be a slot on another entity (SetEntityTarget, or a slot position provider),
//     which follows that entity's bone, or a fixed point (SetStaticTarget).
//   - request: weightPosition and weightOrientation (0 to 1), transitionIn and transitionOut
//     (seconds), priority. IKTargetRemoveEvent with the event's outIKTargetRef lets go.
//   - People carry slots on their bones already: the hit representation's (Head, Chest,
//     RightShoulder, LeftArm, ...). This spike also gives the second person slots of its own at
//     spawn (an entSlotComponent bound to the animated component), named Grab_<bone>: the
//     owner's idea of attachment points, without a new body.
//
// What it measures, from the bones (world.bones): how far the holding hand is from the target
// slot, before the hold, while it holds (both people playing clips), and as it lets go.

import { api, game, ui, world } from 'rednode';

// The resting clip: the game's plain standing set. (RN47's first run, 2026-12-21: REDcode's animation
// probe AnimProbeD.archive replaced this set with a wave facing the other way and turned both people
// round; the owner took it out of archive\pc\mod the same day.)
const IDLE_2H = 'base\\animations\\npc\\generic_characters\\male_average\\interactive_scene\\generic_male_average__stand__2h_on_sides__01.anims';
// The moving clip, in place: arms crossed. (The Trauma Team medic's idle drew a weapon in RN47's second
// run; a step into a walk moved the person into the other in the third.)
const IDLE_CROSSED = 'base\\animations\\npc\\generic_characters\\male_average\\interactive_scene\\generic_male_average__stand__arms_crossed_front__01.anims';
const RECORD = 'Character.trauma_team_paramedic';
const CLIPS = [
  { set: IDLE_2H, anim: 'stand__2h_on_sides__01', name: 'stand' },
  { set: IDLE_CROSSED, anim: 'stand__arms_crossed_front__01', name: 'moving' },
];
const GAP = 0.4; // metres between the two people's centres: close, so the arm lands bent and Pull away straightens it (0.75 put the other's shoulder 0.89 m away, past the 0.8 m letting go; at 0.5 the arm was already straight: RN47, 2026-12-21)
const OWN_BONES = ['RightShoulder', 'LeftShoulder', 'Head', 'Neck', 'Spine3', 'RightArm', 'LeftArm'];
const HIT_SLOTS = ['RightShoulder', 'LeftTorso', 'Chest', 'Head', 'RightArm', 'LeftArm'];

let workspot = null;
let a = null; // { id, entity }
let b = null;
let bones = null; // { hand, shoulder, component } on A
let grab = null; // { event, holder, slot, at }
let busy = '';
let stop = false;
let chain = 'ikRightArm';
let weight = 1;
let fade = 0.3;
let targetKind = 'entity';
// Facing each other, a right hand goes straight ahead to the other's LEFT shoulder; to their right one it
// crosses their chest, and IK goes through bodies (RN47's third run, the owner's note). The hit
// representation has no left shoulder slot: LeftArm sits on the upper arm's bone at the shoulder joint.
let target = 'LeftArm';
let bindName = 'root';
let releaseAt = 0.8;

const round = (b) => (roundButtons.push(b), b);
const status = ui.text('Load a save, stand in an open space, press 1.', { tone: 'dim' });
const log = ui.list({ keep: 1200 });
function say(text) {
  log.push(`${new Date().toLocaleTimeString()}  ${text}`);
  console.log(text);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function checkStop() {
  if (stop) throw new Error('stopped');
}
// The buttons that start a round: greyed while one runs, so a press is never silently refused
// (RN47's runs, 2026-12-21: two presses came while the last round was still running).
const roundButtons = [];
function setBusy(label) {
  for (const b of roundButtons) b.set({ disabled: !!label });
  status.set(label ? { text: `Running ${label}: wait for Ready before the next button.`, tone: 'accent' } : { text: 'Ready.', tone: 'dim' });
}
async function step(label, fn) {
  if (busy) {
    status.set({ text: `${label} was not run: ${busy} is still running. Wait for Ready.`, tone: 'danger' });
    return say(`${label}: not run, ${busy} is still running`);
  }
  busy = label;
  stop = false;
  setBusy(label);
  const started = performance.now();
  try {
    const note = await fn();
    say(`${label}: ${note ?? 'done'} (${(performance.now() - started).toFixed(0)} ms)`);
  } catch (err) {
    say(`${label} failed: ${err.message}`);
  } finally {
    busy = '';
    setBusy('');
  }
}

// ---- places ---------------------------------------------------------------------------

const fixed = (f) => (typeof f === 'number' ? f : (f?.Bits ?? 0) / 131072);
const dist = (p, q) => (p && q ? Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) : NaN);
// Rotate v by the quaternion q (i, j, k, r).
function rotate(q, v) {
  const [x, y, z] = v;
  const { i: qx, j: qy, k: qz, r: qw } = q;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
}
const yawFacing = (dx, dy) => (Math.atan2(-dx, dy) * 180) / Math.PI;

async function placeOf(entity) {
  const p = await entity.GetWorldPosition();
  const q = await entity.GetWorldOrientation();
  return { p: [p.X, p.Y, p.Z], q };
}

// A bone of A in the world: its model-space place turned by A's own place.
async function boneWorld(who, name) {
  const r = await world.bones(who.id, { components: [bones.component], bones: [name], space: 'model' });
  const c = r.components.find((x) => x.bones?.length);
  const t = c?.bones?.[0]?.model?.t;
  if (!t) return null;
  const { p, q } = await placeOf(who.entity);
  const w = rotate(q, t);
  return [p[0] + w[0], p[1] + w[1], p[2] + w[2]];
}

// A slot of an entity in the world, from any of its slot components that has it.
async function slotWorld(entity, slot) {
  for (const component of await slotComponents(entity)) {
    const r = await component.GetSlotTransform(slot, api.$out).catch(() => null);
    const p = r?.out?.worldTransformOut?.Position;
    if (r?.result && p) {
      const at = [fixed(p.x), fixed(p.y), fixed(p.z)];
      if (at[0] || at[1] || at[2]) return at;
    }
  }
  return null;
}

// A slot's place and orientation in the world, from the first slot component that has it.
async function slotTransform(entity, slot) {
  for (const component of await slotComponents(entity)) {
    const r = await component.GetSlotTransform(slot, api.$out).catch(() => null);
    const t = r?.out?.worldTransformOut;
    if (r?.result && t?.Position) return { p: [fixed(t.Position.x), fixed(t.Position.y), fixed(t.Position.z)], q: t.Orientation };
  }
  return null;
}

async function slotComponents(entity) {
  const out = [];
  const hit = await entity.GetHitRepresantationSlotComponent().catch(() => null);
  if (hit) out.push(hit);
  const own = await entity.FindComponentByName('rednode_grab').catch(() => null);
  if (own) out.push(own);
  const plain = await entity.GetSlotComponent().catch(() => null);
  if (plain) out.push(plain);
  return out;
}

// ---- 1. Two people --------------------------------------------------------------------

async function pickBones(who) {
  const r = await world.bones(who.id, { space: 'model' });
  const c = r.components.find((x) => x.bones?.length);
  if (!c) throw new Error('no bones read on the first person');
  const names = c.bones.map((x) => x.name);
  const find = (...res) => res.map((re) => names.find((n) => re.test(n))).find(Boolean) ?? null;
  const side = chain === 'ikLeftArm' ? 'Left' : 'Right';
  bones = {
    component: c.name,
    hand: find(new RegExp(`^${side}Hand$`, 'i'), new RegExp(`^${side[0].toLowerCase()}_hand$`, 'i'), new RegExp(`${side}Hand`, 'i')),
    shoulder: find(new RegExp(`^${side}Arm$`, 'i'), new RegExp(`^${side}Shoulder$`, 'i'), new RegExp(`${side[0].toLowerCase()}_upperarm`, 'i')),
    names,
  };
  if (!bones.hand) throw new Error(`no ${side.toLowerCase()} hand bone among ${names.length}: ${names.slice(0, 50).join(', ')}`);
  say(`  bones: hand ${bones.hand}, shoulder ${bones.shoulder ?? 'none'} on ${c.name} (${names.length} bones)`);
  const wanted = OWN_BONES.filter((n) => names.includes(n));
  const missing = OWN_BONES.filter((n) => !names.includes(n));
  if (missing.length) say(`  bones the rig lacks, so no Grab_ slot on them: ${missing.join(', ')}`);
  return wanted;
}

async function grabComponent(onBones) {
  const slots = onBones.map((bone) => ({ slotName: `Grab_${bone}`, boneName: bone, relativePosition: { X: 0, Y: 0, Z: 0 }, relativeRotation: { i: 0, j: 0, k: 0, r: 1 } }));
  const c = await api.$new('entSlotComponent', { name: 'rednode_grab', slots });
  const binding = await api.$new('entHardTransformBinding', { bindName });
  await c.$set('parentTransform', binding);
  return c;
}

const setup = () =>
  step('1. Two people', async () => {
    for (const s of world.spawned()) await world.remove(s.id).catch(() => false);
    a = b = grab = null;
    workspot = await world.writeWorkspot('ik_pair', { clips: CLIPS, enterBlend: 1.5 });
    say(`  workspot written: ${workspot.entries.map((e) => e.name).join(', ')}`);
    const v = await api.GetPlayer(game.instance);
    if (!v) throw new Error('No player: load a save first');
    const p = await v.GetWorldPosition();
    const f = await v.GetWorldForward();
    const c = [p.X + f.X * 2.5, p.Y + f.Y * 2.5, p.Z];
    const right = [f.Y, -f.X];
    const at = (s) => ({ x: c[0] + right[0] * s * (GAP / 2), y: c[1] + right[1] * s * (GAP / 2), z: c[2] });
    const sa = await world.spawn({ record: RECORD, position: at(-1), yaw: yawFacing(right[0], right[1]), workspot: workspot.path });
    a = { id: sa.id, entity: sa.entity ?? (await world.entity(sa.id)) };
    await wait(1200);
    const onBones = await pickBones(a);
    const sb = await world.spawn({ record: RECORD, position: at(1), yaw: yawFacing(-right[0], -right[1]), workspot: workspot.path, components: [await grabComponent(onBones)] });
    b = { id: sb.id, entity: sb.entity ?? (await world.entity(sb.id)) };
    await wait(1200);
    await world.useWorkspot(a.id, { entry: 'stand' });
    await world.useWorkspot(b.id, { entry: 'stand' });
    await wait(2500);
    // What B has: its slots, its own ones too.
    const names = [...HIT_SLOTS, ...onBones.map((n) => `Grab_${n}`)];
    const found = [];
    for (const n of names) found.push(`${n} ${(await slotWorld(b.entity, n)) ? 'yes' : 'NO'}`);
    say(`  the second person's slots: ${found.join(', ')}`);
    const comps = await b.entity.GetComponents().catch(() => null);
    if (Array.isArray(comps)) {
      const list = [];
      for (const x of comps.slice(0, 60)) list.push(`${await x.GetName().catch(() => '?')} (${x.$type})`);
      say(`  its components: ${list.join(', ')}`);
    }
    // Do the own slots follow the bones? Read one twice while the clip plays.
    if (onBones.length) {
      const slot = `Grab_${onBones[0]}`;
      const one = await slotWorld(b.entity, slot);
      await wait(800);
      const two = await slotWorld(b.entity, slot);
      const bone = await boneWorld(b, onBones[0]).catch(() => null);
      say(`  ${slot}: moved ${(dist(one, two) * 100).toFixed(1)} cm in 0.8 s; ${(dist(two, bone) * 100).toFixed(1)} cm from its bone`);
    }
    return 'two people facing each other, standing';
  });

// ---- 2. A hold ------------------------------------------------------------------------

async function holder() {
  if (!a) throw new Error('Press 1 first');
  return a;
}

// The target's offset from the slot, in the slot's own frame: SURFACE metres from the joint toward
// the holder's shoulder, so the hand lands on the near surface of the arm instead of at the joint
// inside it (RN47, 2026-12-21: at the joint the palm sat inside the arm, and up close the fingers
// went past it, behind the back). Worked out once at the grab; it then moves with the bone.
let SURFACE = 0.12;
async function surfaceOffset(who) {
  if (!SURFACE) return { X: 0, Y: 0, Z: 0, W: 0 };
  const r = await slotTransform(b.entity, target);
  const sh = bones?.shoulder ? await boneWorld(who, bones.shoulder).catch(() => null) : null;
  if (!r || !sh) return { X: 0, Y: 0, Z: 0, W: 0 };
  const d = [sh[0] - r.p[0], sh[1] - r.p[1], sh[2] - r.p[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const world = d.map((x) => (x / len) * SURFACE);
  const local = rotate({ i: -r.q.i, j: -r.q.j, k: -r.q.k, r: r.q.r }, world);
  say(`  offset: ${(SURFACE * 100).toFixed(0)} cm toward the holder, in the slot's frame (${local.map((x) => x.toFixed(3)).join(', ')})`);
  return { X: local[0], Y: local[1], Z: local[2], W: 0 };
}

async function grabOn(who) {
  const ev = await api.$new('IKTargetAddEvent');
  if (targetKind === 'entity') {
    await ev.SetEntityTarget(b.entity, target, await surfaceOffset(who));
  } else if (targetKind === 'provider') {
    const provider = await api.$static('IPositionProvider', 'CreateSlotPositionProvider', b.entity, target, { X: 0, Y: 0, Z: 0 });
    await ev.SetPositionProvider(provider);
  } else {
    const at = await slotWorld(b.entity, target);
    if (!at) throw new Error(`the second person has no slot ${target}`);
    await ev.SetStaticTarget({ X: at[0], Y: at[1], Z: at[2], W: 1 });
  }
  await ev.$set('bodyPart', chain);
  await ev.$set('request', { weightPosition: weight, weightOrientation: 0, transitionIn: fade, transitionOut: fade, priority: 0 });
  await who.entity.QueueEvent(ev);
  grab = { event: ev, who, slot: target, at: performance.now() };
  await wait(100);
  const ref = await ev.$get('outIKTargetRef').catch(() => null);
  say(`  holding: ${chain} to ${target} (${targetKind}, weight ${weight}, fade ${fade} s); the game's ref ${JSON.stringify(ref)}`);
}

async function letGo(why) {
  if (!grab) return;
  const { event, who } = grab;
  grab = null;
  const ref = await event.$get('outIKTargetRef').catch(() => null);
  const rm = await api.$new('IKTargetRemoveEvent');
  if (ref) await rm.$set('ikTargetRef', ref);
  await who.entity.QueueEvent(rm);
  say(`  let go (${why})`);
}

// The hand's distance from the target, about every 150 ms, for ms.
async function measure(ms, label, follow) {
  const out = [];
  const from = performance.now();
  while (performance.now() - from < ms) {
    checkStop();
    const hand = await boneWorld(a, bones.hand).catch(() => null);
    const t = await slotWorld(b.entity, target);
    if (follow && grab && targetKind === 'static' && t) await grab.event.SetStaticTarget({ X: t[0], Y: t[1], Z: t[2], W: 1 }).catch(() => {});
    if (hand && t) out.push({ t: performance.now() - from, d: dist(hand, t) });
    if (releaseAt > 0 && grab && bones.shoulder && t) {
      const sh = await boneWorld(a, bones.shoulder).catch(() => null);
      if (sh && dist(sh, t) > releaseAt) await letGo(`the target is ${dist(sh, t).toFixed(2)} m from the shoulder, past ${releaseAt} m`);
    }
  }
  const ds = out.map((x) => x.d).sort((p, q) => p - q);
  const med = ds.length ? ds[Math.floor(ds.length / 2)] : NaN;
  const cm = (m) => `${(m * 100).toFixed(1)} cm`;
  say(`  ${label}: hand to ${target} ${ds.length ? `median ${cm(med)}, least ${cm(ds[0])}, most ${cm(ds[ds.length - 1])}` : 'not read'} (${out.length} reads)`);
  return { med, out };
}

const holdRound = () =>
  step('2. Hold round', async () => {
    const who = await holder();
    if (!bones) await pickBones(who);
    await world.jumpWorkspot(b.id, 'stand');
    await wait(1500);
    const before = await measure(2000, 'before');
    await grabOn(who);
    const held = await measure(4000, 'held, both standing', true);
    await world.jumpWorkspot(b.id, 'moving');
    const moving = await measure(5000, 'held, the second person in a moving clip', true);
    await letGo('the round');
    await measure(2500, 'after letting go');
    await world.jumpWorkspot(b.id, 'stand');
    return `before ${(before.med * 100).toFixed(0)} cm, held ${(held.med * 100).toFixed(0)} cm, held while moving ${(moving.med * 100).toFixed(0)} cm`;
  });

const breakRound = () =>
  step('3. Pull away', async () => {
    const who = await holder();
    if (!bones) await pickBones(who);
    await grabOn(who);
    await measure(2000, 'held');
    const { p } = await placeOf(b.entity);
    const { p: pa } = await placeOf(a.entity);
    const away = [p[0] - pa[0], p[1] - pa[1]];
    const n = Math.hypot(away[0], away[1]) || 1;
    for (let i = 1; i <= 6 && grab; i++) {
      await world.move(b.id, { x: p[0] + (away[0] / n) * 0.1 * i, y: p[1] + (away[1] / n) * 0.1 * i, z: p[2] });
      await measure(700, `pulled ${i * 10} cm away`, true);
    }
    if (grab) await letGo('the round');
    await world.move(b.id, { x: p[0], y: p[1], z: p[2] });
    return releaseAt > 0 ? `let go past ${releaseAt} m: see the lines above` : 'no release distance set';
  });

const vRound = () =>
  step('4. V holds', async () => {
    if (!b) throw new Error('Press 1 first');
    const v = await api.GetPlayer(game.instance);
    const vid = await v.GetEntityID();
    const was = target;
    target = 'Head';
    await grabOn({ id: vid, entity: v });
    say('  look: does V reach for the second person\'s head in first person?');
    await wait(5000);
    await letGo('the round');
    target = was;
    return 'V held the head 5 s, then let go';
  });

const removeAll = () =>
  step('Remove the people', async () => {
    if (grab) await letGo('removed');
    let n = 0;
    for (const s of world.spawned()) if (await world.remove(s.id).catch(() => false)) n += 1;
    a = b = bones = null;
    return `${n} removed`;
  });

ui.window({
  title: 'IK spike: a hand held on another body',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 640,
  height: 900,
  closable: true,
  children: [
    status,
    ui.heading('1. Two people, facing'),
    ui.select('Their slot component binds to', [{ value: 'root', label: 'root (the animated component, as in man_base)' }, { value: 'skeleton', label: 'skeleton' }, { value: 'Skeleton', label: 'Skeleton' }], { value: bindName, onChange: (v) => (bindName = v) }),
    ui.row(round(ui.button('Spawn and stand', setup))),
    ui.heading('2. What holds what'),
    ui.select('The arm', [{ value: 'ikRightArm', label: 'right arm (ikRightArm)' }, { value: 'ikLeftArm', label: 'left arm (ikLeftArm)' }], { value: chain, onChange: (v) => ((chain = v), (bones = null)) }),
    ui.select('On the second person', [...HIT_SLOTS, ...OWN_BONES.map((n) => `Grab_${n}`)].map((value) => ({ value })), { value: target, onChange: (v) => (target = v) }),
    ui.select('Target', [{ value: 'entity', label: "the slot, followed by the game (SetEntityTarget)" }, { value: 'provider', label: 'the slot, through a position provider' }, { value: 'static', label: 'a fixed point, moved by this app each read' }], { value: targetKind, onChange: (v) => (targetKind = v) }),
    ui.select('Strength', [1, 0.7, 0.4].map((w) => ({ value: String(w), label: `${w}` })), { value: String(weight), onChange: (v) => (weight = Number(v)) }),
    ui.select('Fade in and out', [0, 0.3, 0.8].map((s) => ({ value: String(s), label: `${s} s` })), { value: String(fade), onChange: (v) => (fade = Number(v)) }),
    ui.select('Hand from the joint, toward the holder', [0, 0.06, 0.12, 0.18].map((m) => ({ value: String(m), label: m ? `${Math.round(m * 100)} cm` : 'at the joint' })), { value: String(SURFACE), onChange: (v) => (SURFACE = Number(v)) }),
    ui.select('Let go when the target is farther than this from the shoulder', [0, 0.7, 0.8, 0.9].map((m) => ({ value: String(m), label: m ? `${m} m` : 'never' })), { value: String(releaseAt), onChange: (v) => (releaseAt = Number(v)) }),
    ui.row(round(ui.button('Hold round', holdRound)), round(ui.button('Pull away', breakRound)), round(ui.button('V holds the head', vRound))),
    ui.row(ui.button('Hold', () => step('Hold', async () => grabOn(await holder()))), ui.button('Let go', () => step('Let go', () => letGo('pressed'))), ui.button('Measure 3 s', () => step('Measure', async () => { if (!bones) await pickBones(await holder()); await measure(3000, 'now', true); })),
    ),
    ui.row(ui.button('Stop the round', () => { stop = true; say('stopping…'); }, { variant: 'ghost' }), ui.button('Remove the people', removeAll, { variant: 'ghost' })),
    log,
  ],
});
say('IK spike ready. Load a save, stand in an open, flat space, then press Spawn and stand.');
