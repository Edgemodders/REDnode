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

import { api, audio, game, kernel, pkg, quests, scenes, tweakdb, ui, world } from 'rednode';
import * as fs from 'node:fs';
import * as path from 'node:path';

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

// Round 2 (0.2.0, 2026-12-11): the lips. Round 1 heard the voice with no lip sync and no subtitles.
// Lip sync for a scene line is looked up through the lip sync map by scene and the actor's voice
// tag, and Angie spawned outside a scene has neither. Four tries:
//   A her record's voice tag set to hers (TweakDB, through TweakXL), then spawned again;
//   B a written clip whose animation carries the game's animAnimEvent_WorkspotPlayFacialAnim event
//     naming the line's face clip, with her lip sync set added to the workspot (the face graph takes
//     the newest such event's name and plays that animation; static reading of 2.51, +0x89cb40);
//   C the line's face clip itself as a workspot clip (a long shot: it is additive, on the head rig);
//   D the subtitle, through the UI blackboard's ShowDialogLine, as the game's subtitles read it.
const VOICE_TAG = 'angelica_whelan';
const LIPSYNC = 'base\\localization\\en-us\\lipsync\\ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting\\angelica_whelan.anims';
const BASE_IDLE = 'stand__arms_crossed_front__01';
const TALK_ANIM = 'speak69_talk';
const FACE_SET = 'rednode\\workspots\\speak_spike\\speak69_face.anims'; // written into writeWorkspot's own folder, packed with it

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

// ---- 6. The lips, round 2 ---------------------------------------------------------

const giveVoiceTag = () =>
  step('A: give her her voice tag', async () => {
    const ok = await tweakdb.set(`${RECORD}.voiceTag`, VOICE_TAG);
    if (!ok) throw new Error('TweakXL did not take it');
    return `${RECORD}.voiceTag is now ${VOICE_TAG} (undone when this app stops): press Spawn Angie and Play again, then Say the line, and say whether her lips move`;
  });

const cn = (v) => ({ $type: 'CName', $storage: 'string', $value: v });

// B: a copy of the arms-crossed set whose idle, renamed, carries the face event at its first
// frame, written where writeWorkspot packs from; then the workspot with that clip and the lip
// sync set (as a clip, so the set is in the workspot's animation setup).
const writeFace = () =>
  step('B: write with the face clip', async () => {
    const lip = `f_${LINES[line][0]}`;
    const bridge = await kernel.bridge();
    const work = `${pkg.dataDir}\\workspots`;
    await bridge.call('archive.extract', { path: CROSSED, outFile: `${work}\\face-source.anims` });
    const { json } = await bridge.call('cr2w.fileToJson', { file: `${work}\\face-source.anims` });
    const doc = JSON.parse(json);
    const ids = [...json.matchAll(/"HandleId": ?"(\d+)"/g)].map((m) => Number(m[1]));
    let handle = Math.max(...ids);
    const entry = doc.Data.RootChunk.animations.map((a) => a.Data).find((e) => e.animation?.Data?.name?.$value === BASE_IDLE);
    if (!entry) throw new Error(`${BASE_IDLE} is not in the arms-crossed set`);
    entry.animation.Data.name = cn(TALK_ANIM);
    entry.events = {
      HandleId: String(++handle),
      Data: {
        $type: 'animEventsContainer',
        events: [{ HandleId: String(++handle), Data: { $type: 'animAnimEvent_WorkspotPlayFacialAnim', eventName: cn('speak69_face'), startFrame: 0, durationInFrames: 0, facialAnimName: cn(lip) } }],
      },
    };
    await bridge.call('cr2w.fromJson', { outFile: `${work}\\archive\\${FACE_SET}`, json: JSON.stringify(doc) });
    workspot = await world.writeWorkspot('speak69', {
      clips: [...CLIPS, { set: FACE_SET, anim: TALK_ANIM, name: 'talk' }, { set: LIPSYNC, anim: lip, name: 'lips' }],
      rig: FEMALE_RIG,
    });
    say(`  ${workspot.path}: ${workspot.entries.map((e) => `${e.name} ${e.entry}`).join(', ')}; the face event names ${lip}`);
    return `${workspot.swap ? `swapped via ${workspot.swap.via}` : 'not swapped'}: she is spawned again; press Play, then B: talk with the face clip`;
  });

const talkFace = () =>
  step('B: talk with the face clip', async () => {
    if (!actor) throw new Error('Spawn Angie first');
    const jumped = await world.jumpWorkspot(actor.id, 'talk');
    if (!jumped) throw new Error('not in the workspot: press Play first');
    await sendLine();
    return `jumped to the clip with the face event, line queued (f_${hex()}): say whether her lips move with the voice`;
  });

const playLipClip = () =>
  step('C: the face clip as a workspot clip', async () => {
    if (!actor) throw new Error('Spawn Angie first');
    const jumped = await world.jumpWorkspot(actor.id, 'lips');
    if (!jumped) throw new Error('not in the workspot (press Play), or no lips clip (press B: write with the face clip)');
    await sendLine();
    return 'jumped to the line\'s face clip as a body clip, line queued: say what her face and body do';
  });

// D: the subtitle, through the UI blackboard the game's subtitles listen to.
async function uiBoard() {
  const defs = await api.GetAllBlackboardDefs();
  const ui = await defs.$get('UIGameData');
  const bb = await (await api.GameInstance.GetBlackboardSystem(game.instance)).Get(ui);
  return { bb, ui };
}
const showSubtitle = () =>
  step('D: say it with a subtitle', async () => {
    const e = await person();
    const { bb, ui: defs } = await uiBoard();
    const text = LINES[line][2] ? LINES[line][2].replace(/^"|"$/g, '') : `(line f_${hex()})`;
    const data = { id: stringId(), text, type: 'Regular', speaker: e, speakerName: 'Angie', isPersistent: false, duration: LINES[line][1] };
    await sendLine();
    await bb.SetVariant(await defs.$get('ShowDialogLine'), { $type: 'array:scnDialogLineData', value: [data] }, true);
    setTimeout(async () => {
      try {
        await bb.SetVariant(await defs.$get('HideDialogLine'), { $type: 'array:CRUID', value: [stringId()] }, true);
      } catch (err) {
        say(`  D: hiding the subtitle failed: ${err.message}`);
      }
    }, LINES[line][1] * 1000 + 300);
    return `line queued and its subtitle shown for ${LINES[line][1]} s: say whether "${text}" shows under her name`;
  });

// ---- 7. A scene of our own, round 3 ------------------------------------------------
// The mod made by tools/spikes/s69-scene/make.mjs (zzz_rednode_s69.archive and its .xl, in archive\pc\mod)
// adds a quest phase that plays a scene when its fact is set: scene A finds Angie in the world by the
// tag rednode_s69_angie, scene B spawns its own Angie 2 m from V. Each scene has her say "There you
// are." as a scene line, so the scene system should give it her lips and its subtitle (docs/world.md,
// "#69 round 3").
//
// 0.3.0's scene B crashed the game twice: a scene line whose speaker the scene has not got writes through
// null in the game's code, and that scene spawned no one. The game's own phases put a scene's people in
// the world before the scene plays (its community, then the scene finds them). So 0.3.1 first plays
// probes, the same scenes with no line, which crash nothing, and looks for Angie; a scene with her line
// plays only after its probe found her.
const SCENE_TAG = 'rednode_s69_angie';
const sceneFact = (variant) => `rednode_s69_${variant}`;
const probed = { found: false, spawned: false };
let probeFoundAt = 0; // probe A holds her 5 s; her line waits until it has let her go

async function startScene(variant) {
  // From 0.3.3 every scene stays up 10 minutes, so no scene ends during a test (a scene's end crashed).
  const fact = sceneFact(variant);
  await quests.setFact(fact, 1);
  await wait(1500);
  const after = await quests.fact(fact);
  if (after !== 0) throw new Error(`${fact} is still ${after} 1.5 s later: the phase did not take it. Is zzz_rednode_s69.archive with its .xl in archive\\pc\\mod, and was a save loaded after installing it?`);
}
async function inScene(id) {
  const scenes = await (await api.GameInstance.GetSceneSystem(game.instance)).GetScriptInterface();
  return (await scenes.IsEntityInScene(id)) === true;
}
const angiesNear = async () => (await world.near({ radius: 12 })).filter((e) => /angie/i.test(e.appearance));

const spawnForScene = () =>
  step('A: spawn Angie with the scene\'s tag', async () => {
    if (actor) await world.remove(actor.id).catch(() => false);
    const { id } = await world.spawn({ record: RECORD, ...(await inFront(2.5)), tags: [SCENE_TAG] });
    actor = { id };
    probed.found = false;
    return `she stands 2.5 m in front of V, tagged ${SCENE_TAG}: now A: probe`;
  });

// 0.4.1: #69's ask is a person playing a written workspot while she speaks. A1w spawns the tagged
// Angie in the written workspot and starts it; then A2 and A3 as before, and Jump to gesture during
// her line shows whether the workspot still drives her body while the scene drives her lips.
const spawnInWorkspot = () =>
  step('A1w: spawn Angie tagged, in the workspot', async () => {
    if (!workspot) throw new Error('press Write and swap first (section 1)');
    if (actor) await world.remove(actor.id).catch(() => false);
    const { id } = await world.spawn({ record: RECORD, ...(await inFront(2.5)), tags: [SCENE_TAG], workspot: workspot.path });
    actor = { id };
    probed.found = false;
    await wait(1500);
    const r = await world.useWorkspot(actor.id);
    actor.id = r.id;
    return r.started
      ? `she stands 2.5 m in front of V, tagged ${SCENE_TAG}, in the workspot (arms crossed): now A2`
      : `spawned and tagged, but the workspot did not start: ${r.why}`;
  });

// 0.4.2, P-line: REDcode's first made line (#51), Judy's take as a set, written into the scene by the fifteenth
// build as Angie's line. A made line has no voice file in the game yet, so REDnode plays the take's WAV when the
// scene's line starts (5 s into the scene).
const MADE_WAV = 'E:\\Modding\\Cyberpunk 2077\\Projects\\LipSyncProbe\\source\\raw\\lipsyncprobe\\lipsync\\en-us\\f_460553C31DCD2A04.wav';
const LINE_AT_MS = 5000;
const madeLine = () =>
  step('P-line: her made line, with its WAV', async () => {
    if (!probed.found) throw new Error('run A2: probe first');
    const left = probeFoundAt + 7000 - Date.now();
    if (left > 0) throw new Error(`the probe scene still holds her: wait ${Math.ceil(left / 1000)} s`);
    const wav = path.join(pkg.dataDir, 'made-line.wav');
    fs.mkdirSync(pkg.dataDir, { recursive: true });
    fs.copyFileSync(MADE_WAV, wav);
    const t0 = Date.now();
    await startScene('found');
    await wait(Math.max(0, t0 + LINE_AT_MS - Date.now()));
    await audio.play(wav); // REDnode's own engine plays a file flat, not from her place
    return `the scene started and the WAV plays (flat, not from her): say whether her lips move with "Home. Something definitely feels different."`;
  });

// 0.4.3: REDnode 0.92.3's scenes.play: refuses while she is not in the world, sets the fact, and answers when
// the phase sets rednode_s69_found_done at the scene's end (the scene spike's seventeenth build and later).
const playByCall = () =>
  step('A3 by scenes.play', async () => {
    if (!actor) throw new Error('spawn Angie first (A1w)');
    if (!probed.found) throw new Error('run A2: probe first');
    const r = await scenes.play(sceneFact('found'), { people: [actor.id], timeoutMs: 30000 });
    return r.ended ? `the scene ended ${(r.ms / 1000).toFixed(1)} s after it was asked for: say whether she spoke with lips, and whether the log came as she finished` : `no end heard in ${(r.ms / 1000).toFixed(0)} s (${r.why})`;
  });
// 0.4.4: EDGEquest's test 13 (EDGEquest #12): two scenes written by EDGEquest's own writer, in
// zzz_edgequest_t13.archive with its phase (facts rednode_t13_a and rednode_t13_b), played through scenes.play.
// Scene a: Angie's game line "There you are."; scene b: V's registered line with REDcode's made clip.
const playT13 = (which) =>
  step(`T13 ${which} by scenes.play`, async () => {
    if (!actor) throw new Error('spawn Angie first (A1w)');
    const r = await scenes.play(`rednode_t13_${which}`, { people: [actor.id], timeoutMs: 30000 });
    return r.ended ? `the scene ended ${(r.ms / 1000).toFixed(1)} s after it was asked for: say whether she spoke with voice, subtitle and lips, and went back to her workspot` : `no end heard in ${(r.ms / 1000).toFixed(0)} s (${r.why})`;
  });
// 0.4.5: the try-id spike (tools/spikes/s69-scene/try-ids.mjs, zzz_rednode_try.archive): try lines 1 and 2,
// facts rednode_try_1 and _2, through scenes.play. Version 1 is installed before the game starts; version 2 is
// swapped in while playing (try 1's voice file replaced, try 2 registered).
const playTry = (n) =>
  step(`TRY ${n} by scenes.play`, async () => {
    if (!actor) throw new Error('spawn Angie first (A1w)');
    const r = await scenes.play(`rednode_try_${n}`, { people: [actor.id], timeoutMs: 30000 });
    return r.ended ? `ended ${(r.ms / 1000).toFixed(1)} s after it was asked for: say which words you heard, and whether the subtitle and lips came` : `no end heard in ${(r.ms / 1000).toFixed(0)} s (${r.why})`;
  });
// 0.4.6: REDnode 0.92.4's world.speak. Setup installs REDnode's speaking slots (restart the game after it);
// Speak puts REDcode's made clip (V's line, on Judy's head) and EDGEquest_Q2's .wem of the same take into a
// free slot, swaps it in and plays it on the Angie spawned by A1w.
const MADE_SET = 'E:\\Modding\\Cyberpunk 2077\\Projects\\LipSyncProbe\\source\\archive\\lipsyncprobe\\lipsync\\en-us\\judy.anims';
const MADE_WEM = 'E:\\Modding\\Cyberpunk 2077\\Projects\\EDGEquest_Q2\\source\\archive\\mod\\edgemodders\\eq_test\\vo\\v_eq_test_f_47d34481ec97e33c.wem';
const speakSetup = () =>
  step('world.speakSetup', async () => {
    // 0.4.7: every slot starts with the made line, so a later line only replaces files the game had at its start.
    const r = await world.speakSetup({ slots: 4, line: { set: MADE_SET, clip: 'f_47D34481EC97E33C', wem: MADE_WEM, seconds: 3.6 } });
    return `${r.slots.length} slots installed (${r.slots.map((s) => s.hex).join(', ')}): quit and restart the game, then load a save`;
  });
const speakMade = () =>
  step('world.speak', async () => {
    if (!actor) throw new Error('spawn Angie first (A1w)');
    const r = await world.speak(actor.id, { set: MADE_SET, clip: 'f_47D34481EC97E33C', wem: MADE_WEM, seconds: 3.6 });
    return `slot ${r.slot}: swapped in ${r.swapMs} ms; ${r.ended ? `the scene ended ${(r.ms / 1000).toFixed(1)} s after it started` : 'no end heard'}: say whether she said "Home. Something feels different." with lips, and what the subtitle showed`;
  });
const workspotNow = () =>
  step('Workspot state', async () => {
    if (!actor) throw new Error('spawn Angie first');
    const s = await world.workspotState(actor.id);
    return `${JSON.stringify(s)}; in a scene: ${await inScene(actor.id)}`;
  });

const probeSpawned = () =>
  step('B: probe (no line)', async () => {
    const before = new Set((await angiesNear()).map((e) => e.id.hash));
    await startScene('probe_spawned');
    await wait(2000);
    const found = (await angiesNear()).filter((e) => !before.has(e.id.hash));
    const inIt = [];
    for (const e of found) if (await inScene(e.id)) inIt.push(e);
    probed.spawned = inIt.length > 0;
    return found.length
      ? `${found.length} new Angie near V (${found.map((e) => `${e.distance.toFixed(1)} m`).join(', ')}), ${inIt.length} of them in the scene: ${probed.spawned ? 'the scene got its Angie; B: with her line is open' : 'not in the scene'}`
      : 'no new Angie near V 3.5 s after the scene started: the scene spawned no one, so B: with her line stays shut (it would crash)';
  });

const probeFound = () =>
  step('A: probe (no line)', async () => {
    if (!actor) throw new Error('press A: spawn Angie with the scene\'s tag first');
    await startScene('probe_found');
    probeFoundAt = Date.now();
    await wait(1000);
    probed.found = await inScene(actor.id);
    return probed.found ? 'REDnode\'s Angie is in the scene: the tag reached the scene; A: with her line is open'
      : 'REDnode\'s Angie is not in the scene: the tag did not reach it, so A: with her line stays shut (it would crash)';
  });

const playScene = (variant) =>
  step(`${variant === 'found' ? 'A' : 'B'}: with her line`, async () => {
    if (!probed[variant]) throw new Error(`run ${variant === 'found' ? 'A' : 'B'}: probe first: a line whose speaker the scene has not got crashes the game`);
    if (variant === 'found' && !actor) throw new Error('spawn Angie with the scene\'s tag first');
    const left = probeFoundAt + 7000 - Date.now();
    if (variant === 'found' && left > 0) throw new Error(`the probe scene still holds her: wait ${Math.ceil(left / 1000)} s (a person is in one scene at a time)`);
    await startScene(variant);
    return 'the scene started: say whether she says "There you are." with her lips moving, and whether the subtitle shows';
  });

// ---- 8. Faces by spawn route (0.4.0) ----------------------------------------------
// Round 3 found every person REDnode spawns wearing a strong open-mouthed expression (jaw 20°, lower
// lip 53°), while the game's own people stay near rest (docs/world.md, "#69 round 3: the open jaw").
// The same Angie is spawned by each route the game offers, and her face read with world.bones: the
// jaw (mid_J_jaw_JNT) and a lower lip (l_J_mug_lip_dn_3_JNT), in degrees from their bind pose, at
// 0.1 to 4 s after she appears (the owner saw a relaxed mouth open at once).
//   R1 world.spawn by record (Codeware's DynamicEntitySystem), as A1
//   R2 world.spawn by entity template (DynamicEntitySystem too, with no record)
//   R3 the game's own native spawner, PreventionSpawnSystem.RequestUnitSpawn (the police system's;
//      experimental: the police system is told of the unit)
//   R4 the scene's own spawn (B probe's scene, spawnDespawn), last: its line and end crashed before
//      the actors were numbered as the game does
// Read faces near V reads every person within 6 m, the game's own people included, as the control.
const TEMPLATE = 'ep1\\quest\\minor_quests\\mq306\\characters\\mq306_angie.ent';
const APPEARANCE = 'woman_average__mq306__angie_default';
const FACE_BONES = ['mid_J_jaw_JNT', 'l_J_mug_lip_dn_3_JNT'];
const routeOf = new Map(); // entity hash -> route label
const prevention = []; // entity ids the prevention spawner made, for Remove
const hashOf = (id) => String(id?.hash ?? id);

function turned(b) {
  if (!b?.local || !b?.bind) return null;
  const q = b.local.r, p = b.bind.r;
  const dot = Math.min(1, Math.abs(q[0] * p[0] + q[1] * p[1] + q[2] * p[2] + q[3] * p[3]));
  return (2 * Math.acos(dot) * 180) / Math.PI;
}
async function faceOf(id) {
  const read = await world.bones(id, { bones: FACE_BONES, bind: true });
  const c = read.components.find((x) => x.bones?.length);
  if (!c) return 'no face bones read';
  const by = Object.fromEntries(c.bones.map((b) => [b.name, turned(b)]));
  const deg = (v) => (v == null ? '?' : `${v.toFixed(1)}°`);
  return `jaw ${deg(by.mid_J_jaw_JNT)}, lower lip ${deg(by.l_J_mug_lip_dn_3_JNT)}, LOD ${c.lod?.level ?? '?'} at ${c.lod ? c.lod.distance.toFixed(1) : '?'} m`;
}
// Her face over her first seconds: the owner saw it relaxed, then open.
async function timeline(id, label) {
  routeOf.set(hashOf(id), label);
  let last = 0;
  for (const at of [100, 500, 1000, 2000, 4000]) {
    await wait(at - last);
    last = at;
    say(`  ${label} at ${at / 1000} s: ${await faceOf(id).catch((e) => `unread (${e.message})`)}`);
  }
}
// A new Angie near V, waited for (the game's spawners answer later than world.spawn).
async function newAngie(before, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const found = (await angiesNear()).filter((e) => e.type === 'NPCPuppet' && !before.has(hashOf(e.id)));
    if (found.length) return found[0];
    await wait(250);
  }
  return null;
}
const angieHashes = async () => new Set((await angiesNear()).map((e) => hashOf(e.id)));

const routeRecord = () =>
  step('R1: world.spawn by record', async () => {
    const { id } = await world.spawn({ record: RECORD, ...(await inFront(2.5, -1.5)) });
    await timeline(id, 'R1 record');
    return 'read above';
  });

const routeTemplate = () =>
  step('R2: world.spawn by template', async () => {
    const { id } = await world.spawn({ template: TEMPLATE, appearance: APPEARANCE, npc: true, ...(await inFront(2.5, 1.5)) });
    await timeline(id, 'R2 template');
    return 'read above';
  });

const FIXED_BITS = (m) => Math.round(m * FIXED);
const routePrevention = () =>
  step('R3: the game\'s prevention spawner', async () => {
    const before = await angieHashes();
    const { position, yaw } = await inFront(3.5);
    const half = ((yaw * Math.PI) / 180) / 2;
    const spawner = await api.GameInstance.GetPreventionSpawnSystem(game.instance);
    const ticket = await spawner.RequestUnitSpawn(RECORD, {
      Position: { x: { Bits: FIXED_BITS(position.x) }, y: { Bits: FIXED_BITS(position.y) }, z: { Bits: FIXED_BITS(position.z) } },
      Orientation: { i: 0, j: 0, k: Math.sin(half), r: Math.cos(half) },
    });
    say(`  R3 asked, ticket ${ticket}`);
    const e = await newAngie(before);
    if (!e) return 'no new Angie near V within 8 s: this spawner did not make her (or made her elsewhere)';
    prevention.push(e.id);
    say(`  R3: an Angie appeared ${e.distance.toFixed(1)} m from V`);
    await timeline(e.id, 'R3 prevention');
    return 'read above';
  });

const routeScene = () =>
  step('R4: the scene\'s own spawn', async () => {
    const before = await angieHashes();
    await startScene('probe_spawned');
    const e = await newAngie(before);
    if (!e) return 'no new Angie near V within 8 s: the scene spawned no one';
    say(`  R4: the scene's Angie appeared ${e.distance.toFixed(1)} m from V`);
    await timeline(e.id, 'R4 scene');
    return 'read above. The scene holds her 10 minutes: load a save to end it, rather than waiting';
  });

const readFaces = () =>
  step('Read faces near V', async () => {
    const people = (await world.near({ radius: 6 })).filter((e) => e.type === 'NPCPuppet');
    if (!people.length) return 'no one within 6 m';
    for (const e of people) {
      const label = routeOf.get(hashOf(e.id)) ?? (/angie/i.test(e.appearance) ? 'an Angie (route not known)' : `the game's own (${e.appearance})`);
      say(`  ${label}, ${e.distance.toFixed(1)} m: ${await faceOf(e.id).catch((err) => `unread (${err.message})`)}`);
    }
    return `${people.length} people read`;
  });

// ---- clean-up ---------------------------------------------------------------------

const remove = () =>
  step('Remove Angie', async () => {
    let n = 0;
    for (const s of world.spawned()) if (await world.remove(s.id).catch(() => false)) n += 1;
    if (prevention.length) {
      const spawner = await api.GameInstance.GetPreventionSpawnSystem(game.instance);
      for (const id of prevention.splice(0)) if (await spawner.RequestDespawn(id).then(() => true, () => false)) n += 1;
    }
    actor = null;
    return `${n} removed (the scene's own Angie stays until its scene ends: load a save)`;
  });

const chosenLine = ui.text(`Line: ${lineLabel(0)}`, { tone: 'accent' });
ui.window({
  title: 'Speak spike (#69)',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 640,
  height: 940,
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
    ui.heading('6. The lips, round 2'),
    ui.text('A, then Spawn and Play again and Say the line. B writes a third clip and respawns her; then Play and B: talk. C needs B first. D needs Angie.', { tone: 'dim' }),
    ui.row(ui.button('A: give her her voice tag', giveVoiceTag), ui.button('B: write with the face clip', writeFace, { variant: 'ghost' })),
    ui.row(ui.button('B: talk with the face clip', talkFace), ui.button('C: the face clip as a workspot clip', playLipClip, { variant: 'ghost' })),
    ui.row(ui.button('D: say it with a subtitle', showSubtitle, { variant: 'ghost' })),
    ui.heading('7. A scene of our own, round 3'),
    ui.text('Needs zzz_rednode_s69.archive and its .xl in archive\\pc\\mod (tools/spikes/s69-scene), and a save loaded after installing them.', { tone: 'dim' }),
    ui.text('Probes first: a line plays only after its probe has seen Angie in the scene.', { tone: 'dim' }),
    ui.text("A, REDnode's Angie in the scene: 1 spawn her, 2 probe, 3 her line.", { tone: 'accent' }),
    ui.row(ui.button("A1: spawn REDnode's Angie (tagged)", spawnForScene), ui.button('A2: probe REDnode\'s Angie', probeFound), ui.button('A3: REDnode\'s Angie says her line', () => playScene('found'))),
    ui.text('A in a workspot (0.4.1): Write and swap in section 1 first, then A1w, A2, A3, and Jump to gesture while she speaks.', { tone: 'accent' }),
    ui.row(ui.button('A1w: spawn her tagged, in the workspot', spawnInWorkspot), ui.button('Jump to gesture', () => jump('gesture'), { variant: 'ghost' }), ui.button('Jump to idle', () => jump('idle'), { variant: 'ghost' }), ui.button('Workspot state', workspotNow, { variant: 'ghost' })),
    ui.row(ui.button("P-line: her made line (Judy's take), with its WAV", madeLine), ui.button('A3 by scenes.play (0.92.3)', playByCall)),
    ui.text("EDGEquest's test 13 (0.4.4): A1w first, then a, a again, then b.", { tone: 'accent' }),
    ui.row(ui.button('T13 a: her game line', () => playT13('a')), ui.button('T13 b: the made line', () => playT13('b'))),
    ui.text('Try ids (0.4.5): TRY 1 and TRY 2, before and after Claude swaps version 2 in.', { tone: 'accent' }),
    ui.row(ui.button('TRY 1', () => playTry(1)), ui.button('TRY 2', () => playTry(2))),
    ui.text('world.speak (0.4.6, REDnode 0.92.4): Setup once, restart the game; then A1w and Speak.', { tone: 'accent' }),
    ui.row(ui.button('Speak setup (then restart)', speakSetup, { variant: 'ghost' }), ui.button('Speak: the made line', speakMade)),
    ui.text("B, the scene spawns its own Angie: its line and its end crash the game (2026-12-11); kept for the record.", { tone: 'dim' }),
    ui.row(ui.button('B probe (scene\'s own Angie)', probeSpawned, { variant: 'ghost' }), ui.button('B line (crashes)', () => playScene('spawned'), { variant: 'ghost' })),
    ui.heading('8. Faces by spawn route'),
    ui.text('Each route spawns Angie and reads her jaw over her first 4 s. Wait for one to finish before the next; R4 last.', { tone: 'dim' }),
    ui.row(ui.button('R1: by record', routeRecord), ui.button('R2: by template', routeTemplate), ui.button("R3: game's spawner", routePrevention)),
    ui.row(ui.button("R4: the scene's spawn", routeScene, { variant: 'ghost' }), ui.button('Read faces near V', readFaces)),
    ui.row(ui.button('Remove Angie', remove, { variant: 'ghost' })),
    log,
  ],
});
say('Speak spike 0.4.6 ready');
