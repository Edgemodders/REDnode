// V phone test (asked for by the owner on 2026-11-30, for EDGEmobile's Chooms): the crowd clip in
// which a person takes out a phone and looks at it, played on V herself in first person, to see
// whether the camera looks down at the phone.
//
// The clip is the game's stand__2h_on_sides__01__wait_long__01 (32 s) from the crowd's
// generic_<female|male>_average__stand__2h_on_sides__01.anims, the one the Scene spike's copy of V
// played: its events put Items.crowd_cellphone in the hand at frame 124 (about 4.1 s) and take it
// away at frame 660 (22 s). It is an NPC clip: #47's test saw NPC clips give V a T pose, so the
// app writes it twice, on V's own skeleton and on the NPC rig, and also offers the game's own
// phone workspots, to see which way plays on V.

import { game, ui, world } from 'rednode';

const SETS = {
  wa: 'base\\animations\\npc\\generic_characters\\female_average\\interactive_scene\\generic_female_average__stand__2h_on_sides__01.anims',
  ma: 'base\\animations\\npc\\generic_characters\\male_average\\interactive_scene\\generic_male_average__stand__2h_on_sides__01.anims',
};
const PHONE = 'stand__2h_on_sides__01__wait_long__01';
// V's own clip from the minor quest mq061: V takes a shard and looks at it (5.1 s), made on V's
// skeleton, so the first person camera follows it. Its event at frame 37 equips Items.crowd_shard_a
// to AttachmentSlots.WeaponRight, as the crowd's phone clip does with Items.crowd_cellphone.
const SHARD = {
  wa: 'base\\animations\\player\\interactive_scene\\mq061_00_take_shard__player_female.anims',
  ma: 'base\\animations\\player\\interactive_scene\\mq061_00_take_shard__player_male.anims',
};
const SHARD_ANIM = 'mq061_00__stand__2h_on_sides__01__take_shard__01';
const RIGS = {
  player: {
    wa: 'base\\characters\\entities\\player\\player_woman_skeleton.rig',
    ma: 'base\\characters\\entities\\player\\player_man_skeleton.rig',
  },
  npc: {
    wa: 'base\\characters\\base_entities\\woman_base\\woman_base.rig',
    ma: 'base\\characters\\base_entities\\man_base\\man_base.rig',
  },
};
const GAME_WORKSPOTS = [
  ['base\\workspots\\common\\ground\\generic__stand_ground_cellphone__check_phone__01.workspot', "The game's: stand, check phone"],
  ['base\\workspots\\common\\ground\\female__stand_ground__check_phone__01.workspot', "The game's: stand, check phone (women's)"],
  ['base\\workspots\\common\\ground\\generic__stand_ground__phone_use__01.workspot', "The game's: stand, use phone"],
];

const written = {}; // 'player' | 'npc' -> what world.writeWorkspot answered
let choice = 'shard';
let tier = 0;
let follows = true;
let busy = '';
let started = 0;
let clock = null;

const status = ui.text('Load a save and stand on open ground, then press Write the phone workspots.', { tone: 'dim' });
const timer = ui.text('', { tone: 'dim' });
const log = ui.list({ keep: 400 });
function say(text) {
  log.push(`${new Date().toLocaleTimeString()}  ${text}`);
  console.log(text);
}
async function step(label, fn) {
  if (busy) return say(`${label}: not run, ${busy} is still running`);
  busy = label;
  const t0 = performance.now();
  try {
    const note = await fn();
    say(`${label}: ${note ?? 'done'} (${(performance.now() - t0).toFixed(0)} ms)`);
  } catch (err) {
    say(`${label} failed: ${err.message}`);
  } finally {
    busy = '';
  }
}

// The time since Play, so the phone's moments (4.1 s in, 22 s out, 32 s the clip) can be watched for.
function startClock() {
  started = Date.now();
  clearInterval(clock);
  clock = setInterval(() => {
    const s = (Date.now() - started) / 1000;
    const where = s < 4.1 ? 'phone comes out at 4.1 s' : s < 22 ? 'phone in hand until 22 s' : s < 32.2 ? 'phone put away; the clip ends at 32.2 s' : 'the clip loops';
    timer.set({ text: `${s.toFixed(1)} s since Play: ${where}` });
  }, 250);
}
function stopClock() {
  clearInterval(clock);
  clock = null;
  timer.set({ text: '' });
}

const writeIt = () =>
  step('Write the phone workspots', async () => {
    const body = await game.player.body();
    for (const on of ['player', 'npc']) {
      written[on] = await world.writeWorkspot(`v_phone_${on}_${body}`, {
        rig: RIGS[on][body],
        clips: [{ set: SETS[body], anim: PHONE, name: 'phone' }],
      });
      say(`  ${on === 'player' ? "On V's skeleton" : 'On the NPC rig'}: ${written[on].path}${written[on].swap ? `, swapped in via ${written[on].swap.via}` : ''}`);
    }
    written.shard = await world.writeWorkspot(`v_phone_shard_${body}`, {
      rig: RIGS.player[body],
      clips: [{ set: SHARD[body], anim: SHARD_ANIM, name: 'shard' }],
    });
    say(`  V's own shard clip (mq061): ${written.shard.path}${written.shard.swap ? `, swapped in via ${written.shard.swap.via}` : ''}`);
    status.set({ text: `Written for a ${body === 'wa' ? 'feminine' : 'masculine'} V. Choose how, then Play on V.`, tone: 'normal' });
    return `for a ${body} V`;
  });

const playIt = () =>
  step('Play on V', async () => {
    const workspot = written[choice]?.path ?? (choice.endsWith('.workspot') ? choice : null);
    if (!workspot) throw new Error('Press Write the phone workspots first');
    const r = await world.useWorkspot('player', { workspot, camera: follows, ...(tier ? { tier } : {}) });
    if (!r.started) return `not started: ${r.why}`;
    startClock();
    const s = await world.workspotState('player');
    return `started; in workspot ${s.inWorkspot}, scene tier ${s.tier}. Watch for the phone at about 4 s, and say where the camera looks`;
  });

const stopIt = () =>
  step('Stop', async () => {
    const had = await world.stopWorkspot('player', { fast: true });
    stopClock();
    return had ? 'V given back' : 'V was not acting for this app';
  });

ui.window({
  title: 'V phone test',
  anchor: 'left',
  x: 40,
  y: 80,
  width: 600,
  height: 640,
  closable: true,
  children: [
    status,
    ui.row(ui.button('Write the phone workspots', writeIt)),
    ui.select('How', [
      { value: 'shard', label: "V's own: take a shard and look at it (mq061, V's skeleton)" },
      { value: 'player', label: "The crowd's phone clip, written on V's skeleton" },
      { value: 'npc', label: "The crowd's phone clip, written on the NPC rig" },
      ...GAME_WORKSPOTS.map(([value, label]) => ({ value, label })),
    ], { value: choice, onChange: (v) => (choice = v) }),
    ui.select('Scene tier while it plays', [
      { value: '0', label: 'Leave it (1, full gameplay)' },
      { value: '3', label: '3: limited gameplay (holds V while you look round)' },
      { value: '4', label: '4: first person cinematic' },
    ], { value: '0', onChange: (v) => (tier = Number(v)) }),
    ui.toggle('The first person camera follows the animation', (on) => (follows = on), { checked: true }),
    ui.row(ui.button('Play on V', playIt), ui.button('Stop', stopIt, { variant: 'ghost' })),
    timer,
    log,
  ],
});
say('V phone test 0.2.0 ready');
