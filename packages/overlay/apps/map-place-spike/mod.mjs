// Map place spike (docs/maps.md, MS1): a second city in Night City's own world. Hong Kong's
// origin sits 12 km west of Night City's centre; this mod keeps its ground and its full-size
// model there, so V can stand in it, and takes V there and back.
//
// Through api and world only. Everything it spawns goes when the mod stops (REDnode removes a
// package's spawns). The Hong Kong map's own fast travel pin (the Hong Kong map mod's script)
// teleports V in; this mod is what gives V ground to land on.

import { game, ui, world } from 'rednode';

// The Hong Kong map's files (the HongKongMap archive). The meshes are modelled in metres around
// their own origin, so at scale 1 they are a full-size city.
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
// The ground: unseen box colliders under the whole modelled area, one per 100 m cell at the
// terrain's height there (stepped, not sloped), set up in an entity file as EDGEfab's solid
// props are. (A collider cannot be built at run time with api.$new: 0.1.1's run.)
const GROUND = HK + 'hk_ground.ent';

// Where the city's own origin sits in the world: the same numbers as the Hong Kong map's entity
// and script. World positions reach about 16.4 km.
const ORIGIN = { x: -12000, y: 0, z: 30 };
// Where V lands, in the city's own coordinates: the tip of Tsim Sha Tsui, where the ground is
// 8.5 m over the origin.
const LANDING = { x: 853, y: -150, z: 8.5 };
// Somewhere safe in Night City, for Back when the mod has not seen V leave: the street by V's
// megabuilding, where the first runs started.
const NIGHT_CITY = { x: -1383.8, y: 1271.2, z: 123 };

let keep = true; // keep Hong Kong in the world whenever a save is loaded
let home = null; // V's place before the last Go
let ground = null;
const city = [];
let busy = false;

const status = ui.text('Load a save.', { tone: 'dim' });
const where = ui.text('', { tone: 'dim' });
const log = ui.text('');
const lines = [];
function say(text) {
  console.log(text);
  lines.push(text);
  log.set({ text: lines.slice(-7).join('\n') });
}
const round = (n) => Math.round(n * 10) / 10;
const inCity = (p) => Math.abs(p.x - ORIGIN.x) < 3400 && Math.abs(p.y - ORIGIN.y) < 3600;

async function report() {
  try {
    const p = await game.player.position();
    where.set({ text: `V is at ${round(p.x)}, ${round(p.y)}, ${round(p.z)}: ${inCity(p) ? 'in Hong Kong' : 'not in Hong Kong'}` });
    return p;
  } catch (err) {
    where.set({ text: err.message });
    return null;
  }
}

// Spawns the ground, then the city's meshes, unless they are there already.
async function place() {
  if (busy) return;
  busy = true;
  try {
    if (!ground) {
      const { id } = await world.spawn({ template: GROUND, position: { ...ORIGIN }, alwaysSpawned: true, wait: false });
      ground = id;
    }
    if (!city.length) {
      const started = Date.now();
      for (const [mesh, appearance, lift] of CITY) {
        try {
          const { id } = await world.spawn({
            mesh: HK + mesh + '.mesh',
            meshAppearance: appearance,
            position: { x: ORIGIN.x, y: ORIGIN.y, z: ORIGIN.z + lift },
            alwaysSpawned: true,
            wait: false,
          });
          city.push(id);
        } catch (err) {
          say(`${mesh} failed: ${err.message}`);
        }
      }
      say(`Hong Kong is in the world: the ground and ${city.length} of ${CITY.length} meshes, in ${Date.now() - started} ms`);
    }
    status.set({ text: 'Hong Kong is in the world, 12 km west of Night City.', tone: 'accent' });
  } catch (err) {
    say(`Could not place Hong Kong: ${err.message}`);
  } finally {
    busy = false;
  }
}

async function removeAll() {
  const ids = [...city, ...(ground ? [ground] : [])];
  for (const id of ids) {
    try {
      await world.remove(id);
    } catch (err) {
      say(`Remove failed: ${err.message}`);
    }
  }
  city.length = 0;
  ground = null;
  say(`Removed ${ids.length} spawned things`);
  status.set({ text: 'Hong Kong is not in the world.', tone: 'dim' });
}

async function go() {
  try {
    const here = await game.player.position();
    if (!inCity(here)) home = here;
    await place();
    await new Promise((done) => setTimeout(done, 2000)); // the ground loads
    const to = { x: ORIGIN.x + LANDING.x, y: ORIGIN.y + LANDING.y, z: ORIGIN.z + LANDING.z + 3 };
    await game.player.teleport(to);
    say(`V sent to Hong Kong: ${to.x}, ${to.y}, ${to.z}`);
    setTimeout(report, 4000);
  } catch (err) {
    say(`Go failed: ${err.message}`);
  }
}

async function back() {
  const to = home ?? NIGHT_CITY;
  try {
    await game.player.teleport(to);
    say(`V sent back to Night City: ${round(to.x)}, ${round(to.y)}, ${round(to.z)}`);
    setTimeout(report, 1500);
  } catch (err) {
    say(`Back failed: ${err.message}`);
  }
}

ui.window({
  title: 'Map place spike',
  width: 460,
  children: [
    status,
    ui.toggle(
      'Keep Hong Kong in the world',
      (on) => {
        keep = on;
        if (on) place();
        else removeAll();
      },
      {
        checked: keep,
        tip: 'Spawns the ground and the city whenever a save is loaded, so the Hong Kong map\'s fast travel pin has somewhere to land',
      },
    ),
    ui.row(
      ui.button('Go to Hong Kong', go),
      ui.button('Back to Night City', back),
    ),
    ui.row(
      ui.button('Where is V?', report, { variant: 'ghost' }),
      ui.button('Remove everything', removeAll, { variant: 'ghost' }),
    ),
    where,
    log,
  ],
});

// The city's own weather: clear while V is in Hong Kong, given back to the game when V leaves.
// (Night City's weather reaches out here; in fog the city was a white-out, 2026-11-28.) V's place
// is read every 2 seconds, which is how the mod knows V arrived by the map's fast travel pin.
const WEATHER = '24h_weather_sunny';
let wasInCity = false;
async function watch() {
  let p;
  try {
    p = await game.player.position();
  } catch {
    return; // no player: a menu or a load
  }
  const here = inCity(p);
  if (here === wasInCity) return;
  wasInCity = here;
  try {
    if (here) {
      await world.setWeather(WEATHER, { blend: 2 });
      say(`V is in Hong Kong: weather set to ${WEATHER}`);
    } else {
      const back = await world.resetWeather();
      say(`V left Hong Kong: weather given back${back && back.restored ? ` (${back.restored})` : ''}`);
    }
  } catch (err) {
    say(`Weather: ${err.message}`);
  }
}
setInterval(watch, 2000);

// Spawns do not outlive a load, so Hong Kong is placed again each time a save is in.
async function onLoaded() {
  ground = null;
  city.length = 0;
  wasInCity = false; // a load ends REDnode's hold on the weather; set it again if V is here
  if (!(await world.available())) {
    status.set({ text: 'Not available: needs Codeware and a loaded save', tone: 'dim' });
    return;
  }
  if (keep) await place();
  else status.set({ text: 'Ready. Hong Kong is not in the world.', tone: 'dim' });
}
game.on('PlayerPuppet.OnGameAttached', () => setTimeout(onLoaded, 3000));
onLoaded();
console.log('Map place spike ready');
