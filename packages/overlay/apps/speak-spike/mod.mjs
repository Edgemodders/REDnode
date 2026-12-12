// Speak spike: #69 for EDGEdirector (docs/world.md, "A person speaks a line (#69)"). Through api and
// world only, no REDnode change. Can a person REDnode spawned say one of the game's own lines, voice
// and lips, while the body plays a written workspot, and while she walks? Each button is one step;
// every call, its answer and its time go to the log, and what is seen and heard is the player's to say.
//
//   1 Actor    writes a workspot of two clips on the women's rig (an arms-crossed idle and a gesture),
//              spawns Angie (Character.mq306_angie) facing V and plays the idle
//   2 Line     the game's own dialog line event (gameaudioeventsDialogLine) queued on her, with a line
//              of her own by its string id: voice and lips together, with no files of ours?
//              The bark (GameObject.PlayVoiceOver, REDcode's LS1 saw voice and lips on a spawned woman)
//              is the control: lips on this person, in a workspot
//   3 Moving   the line while the workspot jumps to the gesture, and while she walks 4 m
//   4 Place    the voice from her, not flat: walk round her while she speaks
//   5 Stop     the game's stop event (gameaudioeventsStopDialogLine) part way, and a start at 1 s
//              (the event's seekTime)
//   6 Timing   by eye: how late the lips are against the voice
//
// Playing a line's lip sync clip on the face by name, apart from the body (the issue's step 2), has
// no call in the game's script API that this spike could find; it needs REDcode's LS1 archive (the
// face graph's inputs) and is for a second round if step 2 here gives the voice without the lips.

import { api, game, ui, world } from 'rednode';

const RECORD = 'Character.mq306_angie';
const FEMALE_RIG = 'base\\characters\\base_entities\\woman_base\\woman_base.rig';
const CROSSED = 'base\\animations\\npc\\generic_characters\\female_average\\interactive_scene\\generic_female_average__stand__arms_crossed_front__01.anims';
const CLIPS = [
  { set: CROSSED, anim: 'stand__arms_crossed_front__01', name: 'idle' },
  { set: CROSSED, anim: 'stand__arms_crossed_front__01__calm_down__happy__02', name: 'gesture' },
];
// Angie's voiced lines in mq306_04b_angie_meeting (her lip sync set,
// base\localization\en-us\lipsync\ep1\quest\minor_quests\mq306\scenes\mq306_04b_angie_meeting\angelica_whelan.anims):
// the clip name is f_ and the line's string id in hex; seconds from the clip.
const LINES = [
  ['2CE9C077837E0000', 1.63, '"There you are."'],
  ['2D080BB793555000', 3.4],
  ['2D7E8C8664555000', 3.7],
  ['2D080C763D555000', 4.87],
  ['2CE9C2AA3D7E0000', 3.67],
  ['2D33249BCE555000', 5.5],
  ['2D331EED26555000', 5.83],
  ['2D7E88583D555000', 2.9],
  ['2DA354B50B555000', 9.67],
];
const CONTEXTS = ['Vo_Context_Quest', 'Vo_Context_Community', 'Default_Vo_Context'];

let line = 0;
let context = CONTEXTS[0];
let holocall = false;
let workspot = null; // what world.writeWorkspot answered
let actor = null; // { id }
let busy = '';

const status = ui.text('Press Write and swap, then Spawn Angie, then Play.', { tone: 'dim' });
const log = ui.list({ keep: 800 });
function say(text) {
  log.push(`${new Date().toLocaleTimeString()}  ${text}`);
  console.log(text);
}
async function step(label, fn, { alongside = false } = {}) {
  if (busy && !alongside) return say(`${label}: not run, ${busy} is still running`);
  if (!alongside) busy = label;
  const started = performance.now();
  try {
    const note = await fn();
    say(`${label}: ${note ?? 'done'} (${(performance.now() - started).toFixed(0)} ms)`);
  } catch (err) {
    say(`${label} failed: ${err.message}`);
  } finally {
    if (!alongside) busy = '';
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function player() {
  const v = await api.GetPlayer(game.instance);
  if (!v) throw new Error('No player: load a save first');
  return v;
}
// The yaw world.spawn takes: 0 faces +Y.
const yawOf = (f) => (Math.atan2(f.Y, f.X) * 180) / Math.PI - 90;
async function inFront(ahead, side = 0) {
  const v = await player();
  const p = await v.GetWorldPosition();
  const f = await v.GetWorldForward();
  return {
    position: { x: p.X + f.X * ahead + f.Y * side, y: p.Y + f.Y * ahead - f.X * side, z: p.Z },
    yaw: yawOf(f) + 180,
  };
}
async function person() {
  if (!actor) throw new Error('no actor: spawn Angie first');
  const e = await world.entity(actor.id);
  if (!e) throw new Error('Angie is not in the world');
  return e;
}
world.onRespawn((before, after) => {
  if (actor && actor.id.hash === before.hash) actor.id = after;
});

const hex = () => LINES[line][0];
const stringId = () => BigInt(`0x${hex()}`).toString(); // a CRUID goes as a decimal string
const lineLabel = (i) => `f_${LINES[i][0]} (${LINES[i][1]} s)${LINES[i][2] ? ` ${LINES[i][2]}` : ''}`;

// ---- 1. Actor --------------------------------------------------------------------

const write = () =>
  step('world.writeWorkspot', async () => {
    // Angie is a woman: her clips need the female rig (writeWorkspot's default is the male one,
    // which left her in a T pose and then her own idle in 0.1.0's first run, 2026-12-11).
    workspot = await world.writeWorkspot('speak69', { clips: CLIPS, rig: FEMALE_RIG });
    say(`  ${workspot.path}: ${workspot.entries.map((e) => `${e.name} ${e.entry}`).join(', ')}`);
    return workspot.swap ? `swapped via ${workspot.swap.via}` : 'not swapped';
  });

const spawn = () =>
  step('Spawn Angie', async () => {
    if (!workspot) throw new Error('Press Write and swap first');
    if (actor) await world.remove(actor.id).catch(() => false);
    const { id } = await world.spawn({ record: RECORD, ...(await inFront(2.5)), workspot: workspot.path });
    actor = { id };
    return 'she stands 2.5 m in front of V, facing V';
  });

const play = () =>
  step('Play', async () => {
    if (!actor) throw new Error('Spawn Angie first');
    const r = await world.useWorkspot(actor.id);
    actor.id = r.id;
    return r.started ? 'in the workspot (the arms-crossed idle)' : `not started: ${r.why}`;
  });

const jump = (name) =>
  step(`Jump to ${name}`, async () => {
    if (!actor) throw new Error('Spawn Angie first');
    return (await world.jumpWorkspot(actor.id, name)) ? 'jumped' : 'not in the workspot: press Play first';
  });

// ---- 2. Line, and the bark as the control -----------------------------------------

async function sendLine({ seek = 0 } = {}) {
  const e = await person();
  const evt = await api.$new('gameaudioeventsDialogLine', {
    data: {
      stringId: stringId(),
      context,
      expression: 'Vo_Expression_Spoken',
      isPlayer: false,
      isRewind: false,
      isHolocall: holocall,
      seekTime: seek,
      playbackSpeedParameter: 1,
    },
  });
  if (!evt) throw new Error('the game made no gameaudioeventsDialogLine');
  await e.QueueEvent(evt);
  return evt;
}

const speak = (label = 'Say the line', opts = {}) =>
  step(label, async () => {
    await sendLine(opts);
    return `queued f_${hex()} (${stringId()}), ${context}${holocall ? ', holocall' : ''}${opts.seek ? `, from ${opts.seek} s` : ''}: say whether you hear her voice, whether her lips move with it, and whether subtitles show`;
  });

const bark = (voice) =>
  step(`Bark "${voice}" (control)`, async () => {
    await api.GameObject.PlayVoiceOver(await person(), voice, 'rednode_s69');
    return 'asked: say whether she speaks and her lips move';
  });

// ---- 3. Moving --------------------------------------------------------------------

const speakThenJump = () =>
  step('Say it, jump at 0.5 s', async () => {
    await sendLine();
    await wait(500);
    const jumped = await world.jumpWorkspot(actor.id, 'gesture');
    return `line queued, ${jumped ? 'jumped to the gesture' : 'jump refused (not in the workspot)'}: say whether the line and the lips go on through the clip change`;
  });

const FIXED = 131072; // a FixedPoint's Bits per metre
const speakWalking = () =>
  step('Walk 4 m, say it on the way', async () => {
    if (!actor) throw new Error('Spawn Angie first');
    const e = await person();
    const p = await e.GetWorldPosition();
    const f = await e.GetWorldForward();
    // to her right, 4 m
    const to = { x: p.X + f.Y * 4, y: p.Y - f.X * 4, z: p.Z };
    await world.stopWorkspot(actor.id, { fast: true });
    const ai = await e.GetAIControllerComponent();
    if (!ai) throw new Error('she has no AI controller');
    await Promise.resolve(ai.CancelOrInterruptCommand('AIHoldPositionCommand', true, true)).catch(() => {});
    const cmd = await api.$new('AIMoveToCommand', {
      movementTarget: { worldPosition: { x: { Bits: Math.round(to.x * FIXED) }, y: { Bits: Math.round(to.y * FIXED) }, z: { Bits: Math.round(to.z * FIXED) } } },
      movementType: 'Walk',
      useStart: true,
      useStop: true,
      desiredDistanceFromTarget: 0.2,
      finishWhenDestinationReached: true,
    });
    await ai.SendCommand(cmd);
    await wait(700);
    await sendLine();
    return 'walking, line queued 0.7 s after the walk: say whether she speaks and her lips move while she walks. Play puts her back in the workspot';
  });

// ---- 5. Stop and seek -------------------------------------------------------------

const stopLine = () =>
  step('Stop the line', async () => {
    const e = await person();
    const evt = await api.$new('gameaudioeventsStopDialogLine', { stringId: stringId(), fadeOut: 0.2 });
    await e.QueueEvent(evt);
    return 'stop queued (0.2 s fade): say whether the voice and the lips stop';
  }, { alongside: true });

const speakThenStop = () =>
  step('Say it, stop at 1 s', async () => {
    await sendLine();
    await wait(1000);
    const e = await person();
    await e.QueueEvent(await api.$new('gameaudioeventsStopDialogLine', { stringId: stringId(), fadeOut: 0.2 }));
    return 'line queued, stop queued 1 s later: say whether it was cut there';
  });

// ---- clean-up ---------------------------------------------------------------------

const remove = () =>
  step('Remove Angie', async () => {
    let n = 0;
    for (const s of world.spawned()) if (await world.remove(s.id).catch(() => false)) n += 1;
    actor = null;
    return `${n} removed`;
  });

const chosenLine = ui.text(`Line: ${lineLabel(0)}`, { tone: 'accent' });
ui.window({
  title: 'Speak spike (#69)',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 640,
  height: 860,
  closable: true,
  children: [
    status,
    ui.heading('1. Angie in a written workspot'),
    ui.row(ui.button('Write and swap', write), ui.button('Spawn Angie', spawn, { variant: 'ghost' }), ui.button('Play', play, { variant: 'ghost' })),
    ui.row(ui.button('Jump to gesture', () => jump('gesture'), { variant: 'ghost' }), ui.button('Jump to idle', () => jump('idle'), { variant: 'ghost' })),
    ui.heading('2. A line of her own'),
    ui.select('Line', LINES.map((_, i) => ({ value: String(i), label: lineLabel(i) })), {
      value: '0',
      onChange: (v) => {
        line = Number(v);
        chosenLine.set({ text: `Line: ${lineLabel(line)}` });
      },
    }),
    chosenLine,
    ui.select('Voice-over context', CONTEXTS.map((c) => ({ value: c, label: c })), { value: context, onChange: (v) => (context = v) }),
    ui.toggle('As a holocall (isHolocall)', (on) => (holocall = on)),
    ui.row(ui.button('Say the line', () => speak()), ui.button('Bark "greeting" (control)', () => bark('greeting'), { variant: 'ghost' }), ui.button('Bark "fear_run"', () => bark('fear_run'), { variant: 'ghost' })),
    ui.heading('3. Through a clip change and a walk'),
    ui.row(ui.button('Say it, jump at 0.5 s', speakThenJump), ui.button('Walk 4 m, say it on the way', speakWalking, { variant: 'ghost' })),
    ui.heading('4. Where the voice comes from'),
    ui.text('Say the line again and walk round her, or turn away: does the voice come from her?', { tone: 'dim' }),
    ui.heading('5. Stop and seek'),
    ui.row(ui.button('Stop the line', stopLine), ui.button('Say it, stop at 1 s', speakThenStop, { variant: 'ghost' }), ui.button('Say it from 1 s', () => speak('Say it from 1 s', { seek: 1 }), { variant: 'ghost' })),
    ui.row(ui.button('Remove Angie', remove, { variant: 'ghost' })),
    log,
  ],
});
say('Speak spike 0.1.0 ready');
