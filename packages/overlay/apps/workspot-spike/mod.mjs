// Workspot spike (#46c, #68), for EDGEdirector.
//
// #46c: a brief T pose shows when a person enters a written workspot (and, SC1 saw, at clip
// changes made by starting a workspot again). #68: a hold that stops a person mid-clip and lets
// them go on in place. This spike measures both from the person's own bones (world.bones), so
// the owner only presses a round's button and watches:
//
//   T pose:   the hands far apart (more than TPOSE_M), as in the rig's bind pose; a person standing
//             or with arms crossed has them well under it.
//   Moving:   how far the hands, the head and the spine moved between two reads, per second.
//
// The variants are written with REDnode's own world.writeWorkspot (swap: false), then changed
// through REDbridge (cr2w.fileToJson, cr2w.fromJson), packed once and swapped in:
//
//   base       as world.writeWorkspot writes it (enter inertialization 0.5 s, from its template)
//   enter0     inertializationDurationEnter 0
//   enter15    inertializationDurationEnter 1.5
//   entryanim  the template's standing entry animation put back before the clips
//   blend0     every clip's blendOutTime 0 and the tree's autoTransitionBlendTime 0 (a cut?)
//   once       one clip (arms crossed), not looping (the control for freeze)
//   freeze     the same with frezeAtTheLastFrame_UseWithCaution on (#68's end of a scene)

import { api, archives, game, kernel, pkg, ui, world } from 'rednode';

const TEMPLATE = 'base\\workspots\\common\\ground\\generic__stand_ground_arms_crossed__stand_around__02.workspot';
const ENTRY_ANIM = 'stand__2h_on_sides__01__to__stand__arms_crossed_front__01__turn0__01';
const IDLE_2H = 'base\\animations\\npc\\generic_characters\\male_average\\interactive_scene\\generic_male_average__stand__2h_on_sides__01.anims';
const IDLE_CROSSED = 'base\\animations\\npc\\generic_characters\\male_average\\interactive_scene\\generic_male_average__stand__arms_crossed_front__01.anims';
const TRANSITIONS = 'base\\animations\\npc\\generic_characters\\male_average\\interactive_scene\\generic_average_male_transitions.anims';
const QUEST = 'base\\animations\\quest_custom\\q001\\q001_00c_rescuing_girl\\q001_00c_trauma_arrives\\q001_00c_trauma_arrives_male_average.anims';
const RECORD = 'Character.trauma_team_paramedic';
const CLIPS = [
  { set: IDLE_2H, anim: 'stand__2h_on_sides__01', name: 'stand' },
  { set: IDLE_CROSSED, anim: 'stand__arms_crossed_front__01', name: 'crossed' },
  { set: QUEST, anim: 'q001_00c_trauma_arrives___med_1_idle__01', name: 'worried' },
  { set: TRANSITIONS, anim: 'stand__2h_on_sides__01__to__walk_0__turn0__01', name: 'step' },
];
const ONE = [{ set: IDLE_CROSSED, anim: 'stand__arms_crossed_front__01', name: 'crossed', loop: false }];
const VARIANTS = ['base', 'enter0', 'enter15', 'entryanim', 'blend0', 'once', 'freeze'];
const TPOSE_ROUND = ['base', 'enter0', 'enter15', 'entryanim', 'blend0'];
const TPOSE_M = 1.1;

let written = {}; // variant -> path
let bones = null; // { list, lh, rh }
let busy = '';
let stop = false;

const status = ui.text('Press 1, Write the variants, then a round. Round 5 writes its own.', { tone: 'dim' });
const log = ui.list({ keep: 1200 });
function say(text) {
  log.push(`${new Date().toLocaleTimeString()}  ${text}`);
  console.log(text);
}
async function step(label, fn) {
  if (busy) return say(`${label}: not run, ${busy} is still running`);
  busy = label;
  stop = false;
  status.set({ text: `${label}…` });
  const started = performance.now();
  try {
    const note = await fn();
    say(`${label}: ${note ?? 'done'} (${(performance.now() - started).toFixed(0)} ms)`);
  } catch (err) {
    say(`${label} failed: ${err.message}`);
  } finally {
    busy = '';
    status.set({ text: 'Ready.' });
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function checkStop() {
  if (stop) throw new Error('stopped');
}

async function inFront(metres, side = 0) {
  const v = await api.GetPlayer(game.instance);
  if (!v) throw new Error('No player: load a save first');
  const p = await v.GetWorldPosition();
  const f = await v.GetWorldForward();
  const yaw = (Math.atan2(f.Y, f.X) * 180) / Math.PI + 90;
  return { position: { x: p.X + f.X * metres + f.Y * side, y: p.Y + f.Y * metres - f.X * side, z: p.Z }, yaw };
}

// ---- 1. Write the variants --------------------------------------------------------

const fileOf = (path) => `${pkg.dataDir}\\workspots\\archive\\${path}`;

async function patch(bridge, path, change) {
  const file = fileOf(path);
  const doc = JSON.parse((await bridge.call('cr2w.fileToJson', { file })).json);
  change(doc.Data.RootChunk.workspotTree.Data);
  await bridge.call('cr2w.fromJson', { outFile: file, json: JSON.stringify(doc) });
}

const writeAll = () =>
  step('1. Write the variants', async () => {
    const bridge = await kernel.bridge();
    // The template's standing entry animation, read from the game's own file on this PC.
    const tfile = `${pkg.dataDir}\\template.workspot`;
    await bridge.call('archive.extract', { path: TEMPLATE, outFile: tfile });
    const template = JSON.parse((await bridge.call('cr2w.fileToJson', { file: tfile })).json);
    const entry = template.Data.RootChunk.workspotTree.Data.rootEntry.Data.list.find(
      (e) => e.Data.$type === 'workEntryAnim' && e.Data.animName?.$value === ENTRY_ANIM,
    );
    if (!entry) throw new Error(`the template has no entry animation ${ENTRY_ANIM}`);
    written = {};
    let last = null;
    for (const v of VARIANTS) {
      checkStop();
      const r = await world.writeWorkspot(`r46_${v}`, { clips: v === 'once' || v === 'freeze' ? ONE : CLIPS, swap: false });
      written[v] = r.path;
      last = r;
    }
    await patch(bridge, written.enter0, (t) => (t.inertializationDurationEnter = 0));
    await patch(bridge, written.enter15, (t) => (t.inertializationDurationEnter = 1.5));
    await patch(bridge, written.entryanim, (t) => {
      const e = structuredClone(entry);
      e.HandleId = '300001';
      e.Data.id = { $type: 'workWorkEntryId', id: Number(t.idCounter) };
      t.idCounter = Number(t.idCounter) + 1;
      t.rootEntry.Data.list.unshift(e);
    });
    await patch(bridge, written.blend0, (t) => {
      t.autoTransitionBlendTime = 0;
      for (const s of t.rootEntry.Data.list) for (const c of s.Data.list ?? []) if (c.Data.$type === 'workAnimClip') c.Data.blendOutTime = 0;
    });
    await patch(bridge, written.freeze, (t) => (t.frezeAtTheLastFrame_UseWithCaution = 1));
    const id = pkg.id.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    const packed = await bridge.call('project.pack', { dir: `${pkg.dataDir}\\workspots\\archive`, outDir: `${pkg.dataDir}\\workspots\\packed`, modName: `zzz_rednode_ws_${id}` });
    const swap = await archives.reload([packed.archive]);
    if (swap.failed?.length) throw new Error(`packed, but the swap failed: ${swap.failed.map((x) => x.why).join('; ')}`);
    return `${VARIANTS.length} variants swapped in via ${swap.via} (${last.entries.map((e) => `${e.name} ${e.entry}`).join(', ')})`;
  });

// ---- the meter --------------------------------------------------------------------

async function pickBones(id) {
  const r = await world.bones(id, { space: 'model' });
  const c = r.components.find((x) => x.bones?.length);
  if (!c) throw new Error(`no bones read: ${r.components.map((x) => x.error ?? x.sameAs).join('; ')}`);
  const names = c.bones.map((b) => b.name);
  const find = (...res) => {
    for (const re of res) {
      const n = names.find((x) => re.test(x));
      if (n) return n;
    }
    return null;
  };
  const lh = find(/^l_hand$/i, /^l.*hand$/i, /hand.*_l$/i);
  const rh = find(/^r_hand$/i, /^r.*hand$/i, /hand.*_r$/i);
  const head = find(/^head$/i, /head/i);
  const spine = find(/^spine3$/i, /^spine2$/i, /spine/i);
  if (!lh || !rh) throw new Error(`no hand bones among ${names.length}: ${names.slice(0, 40).join(', ')}`);
  bones = { component: c.name, lh, rh, list: [lh, rh, head, spine].filter(Boolean) };
  say(`  bones: ${bones.list.join(', ')} on ${c.name} (${names.length} in all; a full read took ${r.ms.toFixed(1)} ms)`);
}

async function read(id) {
  const r = await world.bones(id, { components: [bones.component], bones: bones.list, space: 'model' });
  const c = r.components.find((x) => x.bones?.length);
  if (!c) return null;
  const at = {};
  for (const b of c.bones) at[b.name] = b.model?.t;
  return at;
}
const dist = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : NaN);

// Reads the pose for ms; t counts from `from` (performance.now()).
async function meter(id, ms, from = performance.now()) {
  const out = [];
  let prev = null;
  while (performance.now() - from < ms) {
    const at = await read(id).catch(() => null);
    const t = performance.now() - from;
    if (!at) {
      await wait(30);
      continue;
    }
    const hands = dist(at[bones.lh], at[bones.rh]);
    let speed = 0;
    if (prev) {
      let moved = 0;
      for (const n of bones.list) moved += dist(at[n], prev.at[n]) || 0;
      speed = (moved / Math.max(1, t - prev.t)) * 1000; // metres a second, summed over the bones
    }
    out.push({ t, hands, speed });
    prev = { t, at };
  }
  return out;
}

function tposeOf(samples) {
  const hit = samples.filter((s) => s.hands > TPOSE_M);
  const reads = samples.length;
  const per = reads > 1 ? (samples[reads - 1].t - samples[0].t) / (reads - 1) : 0;
  if (!hit.length) return `no T pose (${reads} reads, one each ${per.toFixed(0)} ms)`;
  return `T POSE from ${hit[0].t.toFixed(0)} to ${hit[hit.length - 1].t.toFixed(0)} ms (${hit.length} of ${reads} reads, one each ${per.toFixed(0)} ms; hands ${Math.max(...hit.map((s) => s.hands)).toFixed(2)} m apart)`;
}
// When the hands' distance last moved more than 2 cm from where it ended: the end of the blend.
function settleOf(samples) {
  if (samples.length < 3) return 'too few reads';
  const end = samples[samples.length - 1].hands;
  let last = null;
  for (const s of samples) if (Math.abs(s.hands - end) > 0.02) last = s.t;
  return last === null ? `no change of the hands (${end.toFixed(2)} m apart)` : `settled by ${last.toFixed(0)} ms (hands ${end.toFixed(2)} m apart at the end)`;
}

// ---- people -----------------------------------------------------------------------

async function spawnIn(variant, side = 0) {
  if (!written[variant]) throw new Error('Press 1, Write the variants, first');
  const { id } = await world.spawn({ record: RECORD, ...(await inFront(3, side)), workspot: written[variant] });
  await wait(1500);
  if (!bones) await pickBones(id);
  return id;
}

async function play(id, label) {
  const from = performance.now();
  const m = meter(id, 4000, from);
  const r = await world.useWorkspot(id);
  const s = await m;
  say(`  ${label}: ${r.started ? 'started' : `NOT started: ${r.why}`}; ${tposeOf(s)}; ${settleOf(s)}`);
  return r.id;
}
async function jump(id, to, label) {
  const from = performance.now();
  const m = meter(id, 3000, from);
  const ok = await world.jumpWorkspot(id, to);
  const s = await m;
  say(`  ${label}: ${ok ? '' : 'NOT in the workspot; '}${tposeOf(s)}; ${settleOf(s)}`);
}

// ---- 2. The T pose round (#46c) ---------------------------------------------------

async function tposeRun(v) {
  say(`${v}: a new person`);
  let id = await spawnIn(v);
  try {
    id = await play(id, 'play (first entry)');
    checkStop();
    await jump(id, 'crossed', 'jump to crossed');
    await jump(id, 'worried', 'jump to worried (the quest set)');
    await jump(id, 'stand', 'jump to stand');
    checkStop();
    const t = performance.now();
    await world.stopWorkspot(id, { fast: true });
    for (let i = 0; i < 40 && (await world.workspotState(id)).inWorkspot; i++) await wait(100);
    say(`  stopped (fast exit) in ${(performance.now() - t).toFixed(0)} ms`);
    await wait(1000);
    id = await play(id, 'play again (second entry, same person)');
  } finally {
    await world.remove(id).catch(() => false);
  }
}
const tposeRound = () =>
  step('2. T pose round', async () => {
    for (const v of TPOSE_ROUND) {
      checkStop();
      await tposeRun(v);
    }
    return `${TPOSE_ROUND.length} variants; say whether a T pose you saw was missing from the log`;
  });
const tposeOne = (v) => step(`T pose: ${v}`, () => tposeRun(v));

// ---- 3. The hold round (#68) ------------------------------------------------------

const HOLDS = [
  // [label, dilation, duration, ignoreGlobalDilation]
  ["EDGEdirector's call: 0, duration -1", 0, -1, false],
  ['0.001, duration -1', 0.001, -1, false],
  ['0.001, duration 9999', 0.001, 9999, false],
  ['0.001, duration 9999, ignoring the global dilation', 0.001, 9999, true],
  ['0.05, duration 9999 (slow motion, not a hold)', 0.05, 9999, false],
];
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

async function holdRun(id, [label, dilation, duration, ignore], base) {
  const person = await world.entity(id);
  if (!person) throw new Error('the person is gone');
  const reason = 'rednode_hold';
  const from = performance.now();
  const m = meter(id, 2500, from);
  await person.SetIndividualTimeDilation(reason, dilation, duration, 'None', 'None', ignore, false);
  const reads = [];
  for (const at of [0, 100, 500]) {
    while (performance.now() - from < at) await wait(10);
    reads.push(`${at} ms: ${Number(await person.GetTimeDilationValue()).toFixed(3)}${(await person.HasIndividualTimeDilation(reason)) ? ' (has it)' : ''}`);
  }
  const held = await m;
  // Still: under 2% of the speed before the hold, from that read to the end (0.05 is slow motion, 5%).
  const still = held.findIndex((s, i) => held.slice(i).every((x) => x.speed < base * 0.02));
  const endPct = ((median(held.slice(-8).map((s) => s.speed)) / base) * 100).toFixed(1);
  const heldNote = still < 0 ? `NOT still in 2.5 s (at the end ${endPct}% of the speed before)` : `still from ${held[still].t.toFixed(0)} ms (${endPct}% of the speed before)`;
  const from2 = performance.now();
  const m2 = meter(id, 3000, from2);
  await person.UnsetIndividualTimeDilation('None');
  const after = await m2;
  const moving = after.find((s) => s.speed > base * 0.5);
  const after1 = Number(await person.GetTimeDilationValue()).toFixed(3);
  say(`  ${label}: ${heldNote}; dilation read ${reads.join(', ')}; released: ${moving ? `moving again from ${moving.t.toFixed(0)} ms` : 'NOT moving again in 3 s'} (read ${after1})`);
  if (!moving) {
    await world.jumpWorkspot(id, 'stand');
    await wait(2000);
  }
}
const holdRound = () =>
  step('3. Hold round', async () => {
    let id = await spawnIn('base');
    try {
      id = await play(id, 'play');
      await world.jumpWorkspot(id, 'stand');
      await wait(2500);
      const before = await meter(id, 1500);
      const base = median(before.map((s) => s.speed));
      say(`  moving before any hold: ${(base * 1000).toFixed(1)} mm a second (median over ${before.length} reads)`);
      if (base <= 0) throw new Error('the person does not move at all: nothing to hold');
      for (const h of HOLDS) {
        checkStop();
        await holdRun(id, h, base);
        await wait(1000);
      }
    } finally {
      await world.remove(id).catch(() => false);
    }
    return `${HOLDS.length} holds`;
  });

// ---- 4. The freeze round (#68's end of a scene) -----------------------------------

async function freezeRun(v) {
  let id = await spawnIn(v);
  try {
    const person = await world.entity(id);
    const controller = await person.GetAnimationControllerComponent().catch(() => null);
    const length = controller ? Number(await controller.GetAnimationDuration(ONE[0].anim).catch(() => NaN)) : NaN;
    const from = performance.now();
    const m = meter(id, Number.isFinite(length) && length > 0 ? length * 1000 + 6000 : 15000, from);
    const r = await world.useWorkspot(id);
    id = r.id;
    const s = await m;
    const end = Number.isFinite(length) ? length * 1000 : NaN;
    const tail = s.filter((x) => x.t > (Number.isFinite(end) ? end + 1500 : s[s.length - 1].t - 3000));
    const during = s.filter((x) => x.t > 1500 && (!Number.isFinite(end) || x.t < end));
    const ws = await world.workspotState(id);
    say(`  ${v}: clip ${Number.isFinite(length) ? `${length.toFixed(2)} s` : 'length unknown'}; moving during it ${(median(during.map((x) => x.speed)) * 1000).toFixed(1)} mm/s, after its end ${(median(tail.map((x) => x.speed)) * 1000).toFixed(1)} mm/s; hands ${tail.length ? tail[tail.length - 1].hands.toFixed(2) : '?'} m apart at the end; ${tposeOf(s)}; in the workspot at the end: ${ws.inWorkspot}`);
  } finally {
    await world.remove(id).catch(() => false);
  }
}
const freezeRound = () =>
  step('4. Freeze round', async () => {
    for (const v of ['once', 'freeze']) {
      checkStop();
      await freezeRun(v);
    }
    return 'say whether the second one held the arms-crossed pose at the end, and the first did not';
  });

// ---- 5. Pause and seek (#68, REDnode 0.100.0) ---------------------------------------
// The game's own workspot pause and a jump's start time, with world.writeWorkspot's blends. The
// pose is the hands, head and spine in the person's own space; two poses are the same when no
// bone is more than SAME_M apart.

const SAME_M = 0.03;
const LIVE = 'worried'; // the quest clip: the one that moves most
const SEEK = [1.5, 4];
const poseGap = (a, b) => (a && b ? Math.max(...bones.list.map((n) => dist(a[n], b[n]) || 0)) : NaN);
const cm = (m) => `${(m * 100).toFixed(1)} cm`;

const pauseRound = () =>
  step('5. Pause and seek round', async () => {
    const ws = await world.writeWorkspot('r68_hold', {
      enterBlend: 1.5,
      jumpBlend: 0.5,
      clips: CLIPS.map((c) => ({ ...c, blend: c.name === 'crossed' ? 1.5 : 0 })),
    });
    written.hold = ws.path;
    say(`  written: enterBlend 1.5, crossed blends in over 1.5 s, the others over 0`);
    let id = await spawnIn('hold');
    let right = 0;
    let asked = 0;
    const want = (ok, text) => {
      asked += 1;
      if (ok) right += 1;
      say(`  ${ok ? 'YES' : 'NO '} ${text}`);
    };
    try {
      id = await play(id, 'play (a new person, enterBlend 1.5)');
      checkStop();

      // Hold in the middle of a clip, and on from there.
      await world.jumpWorkspot(id, LIVE);
      await wait(2500);
      const base = median((await meter(id, 1500)).map((s) => s.speed));
      if (base <= 0) throw new Error('the person does not move at all: nothing to hold');
      let from = performance.now();
      let m = meter(id, 2500, from);
      const ok = await world.pauseWorkspot(id);
      const s = await m;
      const still = s.findIndex((_, i) => s.slice(i).every((x) => x.speed < base * 0.02));
      const p1 = await read(id);
      want(ok && still >= 0, `held: ${still < 0 ? `still moving at ${((median(s.slice(-8).map((x) => x.speed)) / base) * 100).toFixed(1)}% of before` : `still from ${s[still].t.toFixed(0)} ms`}`);
      await wait(3000);
      const p2 = await read(id);
      want(poseGap(p1, p2) < 0.002, `the same pose 3 s later (${cm(poseGap(p1, p2))} apart)`);
      checkStop();
      from = performance.now();
      const on = world.pauseWorkspot(id, false);
      const first = await read(id);
      m = meter(id, 2500, from);
      await on;
      const after = await m;
      const go = after.find((x) => x.speed > base * 0.3);
      want(!!go && poseGap(p2, first) < SAME_M, `going on from the same pose: ${go ? `moving from ${go.t.toFixed(0)} ms` : 'NOT moving in 2.5 s'}, ${cm(poseGap(p2, first))} from the held pose at the first read`);
      checkStop();

      // A moment in the clip, held: twice the same one, and another.
      const hold = async (at) => {
        await world.jumpWorkspot(id, LIVE, { at, pause: true });
        await wait(1500);
        return read(id);
      };
      const a = await hold(SEEK[0]);
      const b = await hold(SEEK[1]);
      const a2 = await hold(SEEK[0]);
      want(poseGap(a, a2) < SAME_M, `held at ${SEEK[0]} s twice: ${cm(poseGap(a, a2))} apart`);
      want(poseGap(a, b) > poseGap(a, a2), `held at ${SEEK[0]} s and ${SEEK[1]} s: ${cm(poseGap(a, b))} apart (another pose)`);
      checkStop();

      // Does a clip's own time run from the jump? Played from 0 and held 1.5 s later.
      await world.jumpWorkspot(id, LIVE);
      const at0 = performance.now();
      await wait(SEEK[0] * 1000);
      await world.pauseWorkspot(id);
      const late = performance.now() - at0;
      await wait(500);
      const c = await read(id);
      want(poseGap(a, c) < SAME_M, `played from 0 and held ${late.toFixed(0)} ms after the jump: ${cm(poseGap(a, c))} from the pose at ${SEEK[0]} s, ${cm(poseGap(b, c))} from the one at ${SEEK[1]} s`);
      await world.pauseWorkspot(id, false);
      checkStop();

      // A blend per clip: from the same clip into crossed (1.5 s) and into stand (0).
      await wait(1000);
      await jump(id, 'crossed', 'jump to crossed (blend 1.5)');
      await jump(id, LIVE, `jump to ${LIVE} (blend 0)`);
      await jump(id, 'stand', 'jump to stand (blend 0)');
      await jump(id, 'crossed', 'jump to crossed again (blend 1.5)');
      checkStop();

      // Stopped while held: the person must leave the workspot.
      await world.jumpWorkspot(id, LIVE);
      await wait(1000);
      await world.pauseWorkspot(id);
      await wait(500);
      await world.stopWorkspot(id);
      for (let i = 0; i < 40 && (await world.workspotState(id)).inWorkspot; i++) await wait(100);
      want(!(await world.workspotState(id)).inWorkspot, 'stopped while held: out of the workspot');
      await wait(1500);
    } finally {
      await world.remove(id).catch(() => false);
    }
    return `${right} of ${asked} as wanted`;
  });

// ---- the window -------------------------------------------------------------------

const removeAll = () =>
  step('Remove the people', async () => {
    let n = 0;
    for (const s of world.spawned()) if (await world.remove(s.id).catch(() => false)) n += 1;
    return `${n} removed`;
  });

ui.window({
  title: 'Workspot spike (#46c, #68)',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 620,
  height: 900,
  closable: true,
  children: [
    status,
    ui.heading('1. Variants'),
    ui.row(ui.button('Write the variants', writeAll)),
    ui.heading('2. T pose and blends (#46c)'),
    ui.row(ui.button('T pose round', tposeRound), ...TPOSE_ROUND.slice(0, 2).map((v) => ui.button(v, () => tposeOne(v), { variant: 'ghost' }))),
    ui.row(...TPOSE_ROUND.slice(2).map((v) => ui.button(v, () => tposeOne(v), { variant: 'ghost' }))),
    ui.heading('3. Hold and go on (#68)'),
    ui.row(ui.button('Hold round', holdRound)),
    ui.heading('4. Hold the last pose (#68)'),
    ui.row(ui.button('Freeze round', freezeRound)),
    ui.heading('5. Pause, go on, a moment in a clip (#68)'),
    ui.row(ui.button('Pause and seek round', pauseRound)),
    ui.row(ui.button('Stop the round', () => {
      stop = true;
      say('stopping after the current part…');
    }, { variant: 'ghost' }), ui.button('Remove the people', removeAll, { variant: 'ghost' })),
    log,
  ],
});
say('Workspot spike ready. Load a save, stand in an open space, then press a round (2 to 4 need Write the variants first).');
