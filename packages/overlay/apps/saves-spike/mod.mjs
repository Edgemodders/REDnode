// Saves test (#57 step 1, for REDcode's tests run by an assistant; docs/game-tests.md). Since 0.2.0
// it uses the rednode package's game.saves() and game.load() (REDnode 0.83.0), built from what the
// Saves spike 0.1.x found through api. Every call, its answer and its time go to the log.
//
//   List saves   game.saves(): the game's list, newest first, with each save's details
//   Load         game.load({ save }) for the save picked, by its name
//   Continue     game.load({ last: true }): the game's Continue at the main menu, its quick load in a game
//
// Loading needs the saves permission: allow it in the Mod Manager.

import { game, ui } from 'rednode';

let busy = '';
let picked = '';

const log = ui.list({ keep: 1000 });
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

const hours = (s) => `${(s / 3600).toFixed(1)} h`;

async function listSaves() {
  const { count, saves } = await game.saves();
  pick.set({ options: saves.map((s) => ({ value: s.name, label: `${s.index}: ${s.name}${s.location ? `, ${s.location}` : ''}` })), value: saves[0]?.name });
  picked = saves[0]?.name ?? '';
  for (const s of saves.slice(0, 8)) {
    say(
      s.details === false
        ? `  ${s.index}: ${s.name} (${s.type}), no details in its folder`
        : `  ${s.index}: ${s.name} (${s.type}) ${s.time} | ${s.location ?? s.locationKey} | ${s.quest ?? s.questKey} | level ${s.level} | ${hours(s.playTime)} | ${s.lifePath} ${s.body} | ${s.difficulty} | ${s.version}${s.modded ? ' | modded' : ''}`,
    );
  }
  const noDetails = saves.filter((s) => s.details === false).length;
  return `${count} saves${noDetails ? `, ${noDetails} without details` : ''}`;
}

async function load(target) {
  const r = await game.load(target);
  return `${r.save ?? 'the last save'} (index ${r.index ?? 'none'}) from the ${r.from}: V in the world ${r.seconds} s after the call`;
}

const pick = ui.select('Save', [], { placeholder: 'Press List saves first', onChange: (v) => (picked = v) });

ui.window({
  title: 'Saves test (#57)',
  width: 640,
  height: 720,
  closable: true,
  children: [
    ui.text('Works at the main menu and in a loaded game. Loading needs the saves permission (Mod Manager).', { tone: 'dim' }),
    ui.row(ui.button('List saves', () => step('List saves', listSaves))),
    pick,
    ui.row(
      ui.button('Load the picked save', () => step('Load', () => {
        if (!picked) throw new Error('Press List saves first, then pick one');
        return load({ save: picked });
      })),
      ui.button('Continue (the last save)', () => step('Continue', () => load({ last: true }))),
    ),
    log,
  ],
});
say('Saves test 0.2.0 ready');
