// Map place spike (docs/maps.md, MS1 steps a to c): can V be at a place far from Night City,
// where a second city could go, and does the Hong Kong map's model stand there at full size?
//
// Through api and world only. Everything it spawns goes when the mod stops (REDnode removes a
// package's spawns), and "Back" returns V to where "Go" was pressed.

import { api, game, ui, world } from 'rednode';

// Base-game assets: a bare entity to hang components on, and the level-design kit's 1 m box,
// whose mesh carries a collision body (x -1 to 0, y -1 to 0, z 0 to 1).
const TEMPLATE = 'base\\gameplay\\loot\\containers\\common_suitcases\\appearances\\suitcase_small_placeholder.ent';
const BOX = 'base\\environment\\ld_kit\\box_1_1_1_snappoints.mesh';

// The Hong Kong map's meshes (the HongKongMap archive): modelled in metres around their own
// origin, so at scale 1 they are a full-size city.
const HK = 'mod\\hongkong\\map\\';
const CITY = [
  ['hk_terrain', 'default', 0],
  ['hk_water', 'default', 1],
  ['hk_roads', 'default', 2],
  ['hk_buildings_sw', 'default', 0],
  ['hk_buildings_se', 'default', 0],
  ['hk_buildings_nw', 'default', 0],
  ['hk_buildings_ne', 'default', 0],
];

// Where the city's own origin would sit in the world. World positions reach about 16.4 km.
const place = { x: -12000, y: 0, z: 30 };
// Where V lands, relative to the city's origin: the tip of Tsim Sha Tsui, by the harbour.
const LANDING = { x: 853, y: -150 };

let home = null; // V's place before the first Go
let platform = null;
const city = [];

const status = ui.text('Load a save, then use the buttons in order.', { tone: 'dim' });
const where = ui.text('', { tone: 'dim' });
const log = ui.text('');
const lines = [];
function say(text) {
  console.log(text);
  lines.push(text);
  log.set({ text: lines.slice(-7).join('\n') });
}
const round = (n) => Math.round(n * 10) / 10;

async function report() {
  try {
    const p = await game.player.position();
    where.set({ text: `V is at ${round(p.x)}, ${round(p.y)}, ${round(p.z)}` });
    return p;
  } catch (err) {
    where.set({ text: err.message });
    return null;
  }
}

function target(above = 0) {
  return { x: place.x + LANDING.x, y: place.y + LANDING.y, z: place.z + above };
}

async function makePlatform() {
  if (platform) return;
  const t = target();
  // 40 m square, 1 m thick, its top at the place's height: the box's corner is its origin.
  const size = 40;
  try {
    const component = await api.$new('entPhysicalMeshComponent', {
      name: 'rednode_place_platform',
      mesh: BOX,
      meshAppearance: 'default',
      visualScale: { X: size, Y: size, Z: 1 },
    });
    const { id } = await world.spawn({
      template: TEMPLATE,
      position: { x: t.x + size / 2, y: t.y + size / 2, z: t.z - 1 },
      components: [component],
      alwaysSpawned: true,
      wait: false,
    });
    platform = id;
    say(`Platform spawned (${size} m square, top at z ${t.z})`);
  } catch (err) {
    say(`Platform failed: ${err.message}`);
  }
}

async function go(withPlatform) {
  try {
    if (!home) home = await game.player.position();
    if (withPlatform) await makePlatform();
    // 3 m over the platform's top, so V drops onto it once it has streamed in.
    await game.player.teleport(target(3));
    say(withPlatform ? 'V sent over the platform' : 'V sent with nothing underneath');
    setTimeout(report, 1500);
    setTimeout(report, 6000);
  } catch (err) {
    say(`Go failed: ${err.message}`);
  }
}

async function back() {
  if (!home) return say('Nothing to go back to: Go was not pressed');
  try {
    await game.player.teleport(home);
    say(`V sent back to ${round(home.x)}, ${round(home.y)}, ${round(home.z)}`);
    setTimeout(report, 1500);
  } catch (err) {
    say(`Back failed: ${err.message}`);
  }
}

async function spawnCity() {
  if (city.length) return say('The city is already spawned');
  const started = Date.now();
  for (const [mesh, appearance, lift] of CITY) {
    try {
      const { id } = await world.spawn({
        mesh: HK + mesh + '.mesh',
        meshAppearance: appearance,
        position: { x: place.x, y: place.y, z: place.z + lift },
        alwaysSpawned: true,
        wait: false,
      });
      city.push(id);
    } catch (err) {
      say(`${mesh} failed: ${err.message}`);
    }
  }
  say(`City: ${city.length} of ${CITY.length} meshes spawned in ${Date.now() - started} ms, origin ${place.x}, ${place.y}, ${place.z}`);
}

async function removeAll() {
  const ids = [...city, ...(platform ? [platform] : [])];
  for (const id of ids) {
    try {
      await world.remove(id);
    } catch (err) {
      say(`Remove failed: ${err.message}`);
    }
  }
  city.length = 0;
  platform = null;
  say(`Removed ${ids.length} spawned things`);
}

function number(label, key) {
  return ui.input({
    value: String(place[key]),
    placeholder: label,
    tip: `The city origin's ${label} in the world, in metres`,
    onChange: (v) => {
      const n = Number(v);
      if (Number.isFinite(n)) place[key] = n;
    },
  });
}

ui.window({
  title: 'Map place spike',
  width: 460,
  children: [
    status,
    ui.text('City origin in the world (x, y, z):', { tone: 'dim' }),
    ui.row(number('x', 'x'), number('y', 'y'), number('z', 'z')),
    ui.row(
      ui.button('Go, with a platform', () => go(true)),
      ui.button('Go, nothing under V', () => go(false), { variant: 'ghost' }),
    ),
    ui.row(
      ui.button('Spawn the city', spawnCity),
      ui.button('Where is V?', report, { variant: 'ghost' }),
    ),
    ui.row(
      ui.button('Back to where V was', back),
      ui.button('Remove everything', removeAll, { variant: 'ghost' }),
    ),
    where,
    log,
  ],
});

async function check() {
  const ok = await world.available();
  status.set({ text: ok ? 'Ready. Save the game first: this takes V far out to sea.' : 'Not available: needs Codeware and a loaded save', tone: ok ? 'accent' : 'dim' });
}
game.on('PlayerPuppet.OnGameAttached', check);
check();
console.log('Map place spike ready');
