// Drone navigation spike: 3D navigation the game's AI does not have (the game's navmesh covers
// walkable surfaces only, for Human and Vehicle agents). Through api and world only, no REDnode
// change. Each button is one step; every call, its answer and its time go to the log.
//
//   1 Grid    a voxel grid of free space around V, built from ray casts: the edge between each pair
//             of neighbouring cell centres is cast both ways (a ray that starts inside a wall may not
//             hit it), over Static and Terrain (Dynamic too, with the switch). A cell is safe when
//             none of its six edges is blocked, which keeps a cell's width between the drone and
//             anything solid. The safe cells reachable from the air above V are the graph.
//   2 Drone   an enemy drone spawned by record in the air (npc: false, so no hold and not made
//             friendly), made hostile to V with the switch
//   3 Brain   a simple behaviour script: patrol (random reachable cells near home), combat (a spot
//             8 to 14 m from V, 2 to 9 m above V's feet, with a clear line to V, picked again every
//             few seconds), evade (climb away out of sight when its health falls low), back to
//             combat. Paths are A* over the graph, smoothed where the grid sees a straight line,
//             and each smoothed leg checked with a real ray.
//             Three ways to move the drone along a path, to compare:
//               transform   world.move (Codeware's SetWorldTransform) 10 times a second
//               teleport    the AI's AITeleportCommand 5 times a second (held on people, 2026-12-06)
//               steer       the AI's AIMoveToCommand toward the next waypoint, ignoreNavigation on
//             The log says how far the drone is from where it was sent (transform, teleport) or
//             how it gets on toward each waypoint (steer): the spike's main question.
//             "The game's own AI" moves nothing and logs what the drone does by itself.

import { api, game, ui, world } from 'rednode';

const DRONES = [
  ['Character.arasaka_drone_wyvern_easy', 'Arasaka Wyvern (small attack drone)'],
  ['Character.hil_militech_drone_griffin_easy', 'Militech Griffin'],
  ['Character.arasaka_drone_octant_easy', 'Arasaka Octant (large)'],
  ['Character.ep1_drone_wyvern_friendly_ow', 'Wyvern, friendly (Phantom Liberty)'],
];
const SOLID = ['Static', 'Terrain'];
const RAYS_IN_FLIGHT = 128; // the bridge answers up to 256 calls a frame and queues 4096
const TICK_MS = 100;
const DECIDE_MS = 500;

// Settings, from the window.
let radius = 24; // metres round V, across
let cell = 2; // metres
let height = 16; // metres above V's feet
let withDynamic = false;
let record = DRONES[0][0];
let hostile = true;
let pilot = 'brain'; // brain | game
let route = 'transform'; // transform | teleport | steer
let patrolSpeed = 3;
let combatSpeed = 6;
let holdOwn = true;
let brainShots = true;
let showPath = true;

let grid = null;
let drone = null; // { id }
let dronePin = null;
let pathPins = [];
let brain = null;
let busy = '';

const status = ui.text('Stand V outdoors with room above, then press Build the grid here.', { tone: 'dim' });
const log = ui.list({ keep: 1500 });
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
const quiet = (p) => Promise.resolve(p).catch(() => null);
const fmt = (p) => `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`;
const vec = (p) => ({ x: p.X, y: p.Y, z: p.Z });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
// The yaw world.spawn and world.move take: 0 faces +Y.
const yawTo = (from, to) => (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI - 90;
const groups = () => (withDynamic ? [...SOLID, 'Dynamic'] : SOLID);

async function player() {
  const v = await api.GetPlayer(game.instance);
  if (!v) throw new Error('No player: load a save first');
  return v;
}
async function vPlace() {
  return vec(await (await player()).GetWorldPosition());
}
const vHead = (p) => ({ x: p.x, y: p.y, z: p.z + 1.6 });

// ---- 1. The grid ------------------------------------------------------------------------

const index = (i, j, k) => (k * grid.ny + j) * grid.nx + i;
function cellIJK(n) {
  const i = n % grid.nx;
  const j = Math.floor(n / grid.nx) % grid.ny;
  return [i, j, Math.floor(n / (grid.nx * grid.ny))];
}
const centre = (i, j, k) => ({ x: grid.o.x + i * grid.cell, y: grid.o.y + j * grid.cell, z: grid.o.z + k * grid.cell });
const centreOf = (n) => centre(...cellIJK(n));
const inside = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < grid.nx && j < grid.ny && k < grid.nz;
const AXES = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
function neighbours(n) {
  const [i, j, k] = cellIJK(n);
  const out = [];
  for (const [a, b, c] of AXES) {
    if (inside(i + a, j + b, k + c)) out.push(index(i + a, j + b, k + c));
    if (inside(i - a, j - b, k - c)) out.push(index(i - a, j - b, k - c));
  }
  return out;
}
// Whether the edge from cell n along axis a (to +1 on that axis) is free: bit a of edges[n].
const edgeFree = (n, a) => (grid.edges[n] >> a) & 1;

async function pool(count, inFlight, fn, progress) {
  let next = 0;
  let done = 0;
  const every = Math.max(1, Math.floor(count / 10));
  const worker = async () => {
    while (next < count) {
      const mine = next++;
      await fn(mine);
      done += 1;
      if (done % every === 0) progress(done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(inFlight, count) }, worker));
}

const buildGrid = () =>
  step('Build the grid here', async () => {
    const p = await vPlace();
    const below = 4; // a street lower than V's feet is in the grid too
    const half = Math.round(radius / cell);
    const nx = half * 2 + 1;
    const nz = Math.ceil((height + below) / cell) + 1;
    grid = {
      cell,
      nx,
      ny: nx,
      nz,
      o: { x: p.x - half * cell, y: p.y - half * cell, z: p.z - below },
      home: p,
      groups: groups(),
    };
    const cells = nx * nx * nz;
    grid.edges = new Uint8Array(cells);
    say(`  ${nx} x ${nx} x ${nz} cells of ${cell} m (${cells}), from ${fmt(grid.o)}, over ${grid.groups.join(', ')}`);
    // One job per cell and axis; a job with no neighbour on that axis does nothing.
    let rays = 0;
    let blocked = 0;
    let errors = 0;
    const t0 = performance.now();
    await pool(
      cells * 3,
      RAYS_IN_FLIGHT,
      async (job) => {
        const n = Math.floor(job / 3);
        const a = job % 3;
        const [i, j, k] = cellIJK(n);
        const [di, dj, dk] = AXES[a];
        if (!inside(i + di, j + dj, k + dk)) return;
        const from = centre(i, j, k);
        const to = centre(i + di, j + dj, k + dk);
        try {
          rays += 1;
          if (await world.ray(from, to, { groups: grid.groups })) return void (blocked += 1);
          rays += 1;
          if (await world.ray(to, from, { groups: grid.groups })) return void (blocked += 1);
          grid.edges[n] |= 1 << a;
        } catch {
          errors += 1; // left blocked
        }
      },
      (done) => status.set({ text: `Building the grid: ${Math.round((done / (cells * 3)) * 100)}%` }),
    );
    const ms = performance.now() - t0;
    // Safe cells: every edge to a neighbour inside the grid is free.
    grid.safe = new Uint8Array(cells);
    let safe = 0;
    for (let n = 0; n < cells; n++) {
      const [i, j, k] = cellIJK(n);
      let ok = true;
      for (let a = 0; a < 3 && ok; a++) {
        const [di, dj, dk] = AXES[a];
        if (inside(i + di, j + dj, k + dk) && !edgeFree(n, a)) ok = false;
        if (ok && inside(i - di, j - dj, k - dk) && !edgeFree(index(i - di, j - dj, k - dk), a)) ok = false;
      }
      if (ok) {
        grid.safe[n] = 1;
        safe += 1;
      }
    }
    // The graph: safe cells reachable from the air above V.
    grid.comp = new Uint8Array(cells);
    const start = nearestSafe({ x: p.x, y: p.y, z: p.z + 4 }, grid.safe);
    let reach = 0;
    if (start !== null) {
      const queue = [start];
      grid.comp[start] = 1;
      while (queue.length) {
        const n = queue.pop();
        reach += 1;
        for (const m of neighbours(n)) {
          if (grid.safe[m] && !grid.comp[m]) {
            grid.comp[m] = 1;
            queue.push(m);
          }
        }
      }
    }
    status.set({ text: `Grid: ${reach} reachable cells of ${cells}. Spawn the drone next.` });
    return `${rays} rays in ${(ms / 1000).toFixed(1)} s (${Math.round(rays / (ms / 1000))} a second), ${blocked} edges blocked, ${errors} errors; ${safe} safe cells, ${reach} reachable from above V`;
  });

// The nearest cell marked in `set` to a world point, or null.
function nearestSafe(p, set = grid.comp) {
  const fi = Math.round((p.x - grid.o.x) / grid.cell);
  const fj = Math.round((p.y - grid.o.y) / grid.cell);
  const fk = Math.round((p.z - grid.o.z) / grid.cell);
  let best = null;
  let bestD = Infinity;
  for (let r = 0; r <= 6 && best === null; r++) {
    for (let k = fk - r; k <= fk + r; k++)
      for (let j = fj - r; j <= fj + r; j++)
        for (let i = fi - r; i <= fi + r; i++) {
          if (!inside(i, j, k)) continue;
          const n = index(i, j, k);
          if (!set[n]) continue;
          const d = dist(centre(i, j, k), p);
          if (d < bestD) {
            bestD = d;
            best = n;
          }
        }
  }
  return best;
}

// A* over the reachable cells (six neighbours), then a straight line wherever the grid sees one.
function heapPush(h, f, n) {
  h.push([f, n]);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p][0] <= h[i][0]) break;
    [h[p], h[i]] = [h[i], h[p]];
    i = p;
  }
}
function heapPop(h) {
  const top = h[0];
  const last = h.pop();
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < h.length && h[l][0] < h[m][0]) m = l;
      if (r < h.length && h[r][0] < h[m][0]) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i], h[m]];
      i = m;
    }
  }
  return top;
}
function astar(from, to) {
  const cells = grid.comp.length;
  const g = new Float32Array(cells).fill(Infinity);
  const came = new Int32Array(cells).fill(-1);
  const goal = centreOf(to);
  const open = [];
  g[from] = 0;
  heapPush(open, dist(centreOf(from), goal), from);
  let expanded = 0;
  while (open.length) {
    const [, n] = heapPop(open);
    if (n === to) break;
    expanded += 1;
    for (const m of neighbours(n)) {
      if (!grid.comp[m]) continue;
      const cost = g[n] + grid.cell;
      if (cost < g[m]) {
        g[m] = cost;
        came[m] = n;
        heapPush(open, cost + dist(centreOf(m), goal), m);
      }
    }
  }
  if (from !== to && came[to] < 0) return { cells: null, expanded };
  const out = [to];
  while (out[out.length - 1] !== from) out.push(came[out[out.length - 1]]);
  return { cells: out.reverse(), expanded };
}
// Whether the grid sees a straight line: every point along it in a reachable cell.
function gridSees(a, b) {
  const steps = Math.ceil(dist(a, b) / (grid.cell / 4));
  for (let s = 0; s <= steps; s++) {
    const q = lerp(a, b, s / Math.max(1, steps));
    const i = Math.round((q.x - grid.o.x) / grid.cell);
    const j = Math.round((q.y - grid.o.y) / grid.cell);
    const k = Math.round((q.z - grid.o.z) / grid.cell);
    if (!inside(i, j, k) || !grid.comp[index(i, j, k)]) return false;
  }
  return true;
}
async function planPath(fromPoint, toPoint) {
  if (!grid) throw new Error('Build the grid first');
  const t0 = performance.now();
  const a = nearestSafe(fromPoint);
  const b = nearestSafe(toPoint);
  if (a === null || b === null) return { path: null, note: 'no reachable cell near one end' };
  const { cells, expanded } = astar(a, b);
  if (!cells) return { path: null, note: `no path (${expanded} cells searched)` };
  const raw = [fromPoint, ...cells.map(centreOf)];
  // Smooth: from each anchor, the farthest point the grid sees straight.
  const anchors = [0];
  while (anchors[anchors.length - 1] < raw.length - 1) {
    const from = anchors[anchors.length - 1];
    let to = from + 1;
    for (let j = raw.length - 1; j > from + 1; j--) {
      if (gridSees(raw[from], raw[j])) {
        to = j;
        break;
      }
    }
    anchors.push(to);
  }
  // Each smoothed leg checked with a real ray; a blocked one keeps the grid's own steps.
  const path = [raw[0]];
  let kept = 0;
  for (let s = 1; s < anchors.length; s++) {
    const p = raw[anchors[s - 1]];
    const q = raw[anchors[s]];
    const straight = anchors[s] - anchors[s - 1] === 1 || !(await quiet(world.ray(p, q, { groups: grid.groups })));
    if (straight) path.push(q);
    else {
      kept += 1;
      for (let j = anchors[s - 1] + 1; j <= anchors[s]; j++) path.push(raw[j]);
    }
  }
  let length = 0;
  for (let s = 1; s < path.length; s++) length += dist(path[s - 1], path[s]);
  return {
    path,
    length,
    note: `${cells.length} cells, ${expanded} searched, ${path.length - 1} legs${kept ? ` (${kept} kept stepped: a ray hit)` : ''}, ${length.toFixed(1)} m, ${(performance.now() - t0).toFixed(0)} ms`,
  };
}

async function drawPath(path) {
  for (const id of pathPins) await world.unpin(id).catch(() => false);
  pathPins = [];
  if (!showPath || !path) return;
  const every = Math.max(1, Math.ceil(path.length / 16));
  for (let s = every; s < path.length; s += every) {
    const id = await world.pin({ at: path[s], title: String(s), style: { color: '#00e5ff' } }).catch(() => null);
    if (id !== null) pathPins.push(id);
  }
}

// ---- 2. The drone -----------------------------------------------------------------------

async function droneEntity() {
  if (!drone) throw new Error('Spawn the drone first');
  const e = await world.entity(drone.id);
  if (!e) throw new Error('the drone is not in the world');
  return e;
}

async function setAttitude(e, toward) {
  const agent = await e.GetAttitudeAgent();
  const vAgent = await (await player()).GetAttitudeAgent();
  await agent.SetAttitudeTowards(vAgent, toward);
}

const spawnDrone = () =>
  step('Spawn the drone', async () => {
    await stopBrain(true);
    if (drone) await world.remove(drone.id).catch(() => false);
    drone = null;
    const v = await player();
    const p = vec(await v.GetWorldPosition());
    const f = vec(await v.GetWorldForward());
    let at = { x: p.x + f.x * 8, y: p.y + f.y * 8, z: p.z + 5 };
    if (grid) {
      const n = nearestSafe(at);
      if (n !== null) at = centreOf(n);
    }
    const t0 = performance.now();
    const { id, position } = await world.spawn({ record, position: at, yaw: yawTo(at, p), npc: false, ground: false, tags: ['drone-nav-spike'] });
    drone = { id };
    const e = await world.entity(id);
    let attitude = 'left as the game has it';
    if (e && hostile) attitude = (await quiet(setAttitude(e, 'AIA_Hostile').then(() => true))) ? 'hostile (set)' : 'hostile (refused)';
    if (dronePin !== null) await world.unpin(dronePin).catch(() => false);
    dronePin = await world.pin({ at: id, title: 'Drone', style: { color: '#ff4fd8' } }).catch(() => null);
    const here = e ? vec(await e.GetWorldPosition()) : null;
    return `${record} (${id.hash}) at ${fmt(position ?? at)}, in the world after ${(performance.now() - t0).toFixed(0)} ms, ${attitude}; it is a drone: ${e ? await quiet(e.IsDrone()) : '?'}; read back at ${here ? fmt(here) : '?'}${grid ? '' : ' (no grid yet: build one before the brain)'}`;
  });

const removeDrone = () =>
  step('Remove the drone', async () => {
    await stopBrain(true);
    let n = 0;
    for (const s of world.spawned()) if (await world.remove(s.id).catch(() => false)) n += 1;
    if (dronePin !== null) await world.unpin(dronePin).catch(() => false);
    await drawPath(null);
    drone = dronePin = null;
    return `${n} removed`;
  });

// ---- 3. The brain -----------------------------------------------------------------------

function newBrain() {
  return {
    state: 'patrol',
    path: null,
    at: 0, // metres along the path
    speed: 0,
    intended: null, // where the last move sent the drone
    lastDecide: 0,
    lastReplan: 0,
    lastShot: 0,
    lastReport: performance.now(),
    lastSteer: 0,
    steerTo: -1,
    evadeUntil: 0,
    evadedAt: 0,
    lostSince: 0,
    hp: null,
    inCombat: false,
    los: false,
    moves: 0,
    offSum: 0,
    offMax: 0,
    failed: 0,
    ticking: false,
    timer: null,
    shotNote: false,
  };
}

function pathPoint(path, at) {
  let left = at;
  for (let s = 1; s < path.length; s++) {
    const d = dist(path[s - 1], path[s]);
    if (left <= d) return { point: lerp(path[s - 1], path[s], d ? left / d : 1), leg: s };
    left -= d;
  }
  return { point: path[path.length - 1], leg: path.length - 1, end: true };
}
function pathLength(path) {
  let l = 0;
  for (let s = 1; s < path.length; s++) l += dist(path[s - 1], path[s]);
  return l;
}

function setState(b, state, why) {
  if (b.state === state) return;
  say(`  brain: ${b.state} -> ${state} (${why})`);
  b.state = state;
  b.path = null;
  if (dronePin !== null && drone) {
    world.unpin(dronePin).catch(() => false);
    world.pin({ at: drone.id, title: `Drone: ${state}`, style: { color: state === 'combat' ? '#ff3b3b' : state === 'evade' ? '#ffd400' : '#ff4fd8' } }).then((id) => (dronePin = id), () => (dronePin = null));
  }
}

// Reachable cells that pass `ok`, sampled at random.
function sampleCells(count, ok) {
  const out = [];
  const cells = grid.comp.length;
  for (let tries = 0; tries < count * 40 && out.length < count; tries++) {
    const n = Math.floor(Math.random() * cells);
    if (grid.comp[n] && ok(centreOf(n))) out.push(n);
  }
  return out;
}

async function seesV(from, v) {
  return !(await quiet(world.ray(from, vHead(v), { groups: SOLID })));
}

async function pickGoal(b, d, v) {
  if (b.state === 'patrol') {
    const home = grid.home;
    const c = sampleCells(1, (q) => flat(q, home) < radius * 0.8 && q.z > home.z + 2 && q.z < home.z + 10 && dist(q, d) > 6);
    return c.length ? centreOf(c[0]) : null;
  }
  if (b.state === 'combat') {
    const cands = sampleCells(24, (q) => {
      const r = flat(q, v);
      return r > 8 && r < 14 && q.z > v.z + 2 && q.z < v.z + 9;
    })
      .map((n) => centreOf(n))
      .map((q) => ({ q, score: Math.abs(flat(q, v) - 11) + 0.3 * dist(q, d) + (dist(q, d) < 3 ? 5 : 0) }))
      .sort((x, y) => x.score - y.score)
      .slice(0, 6);
    for (const c of cands) if (await seesV(c.q, v)) return c.q;
    return cands.length ? cands[0].q : null;
  }
  // evade: far from V, high, out of sight if it can
  const cands = sampleCells(20, (q) => flat(q, v) > 14 && q.z > v.z + 4)
    .map((n) => centreOf(n))
    .sort((x, y) => y.z - x.z)
    .slice(0, 6);
  for (const q of cands) if (!(await seesV(q, v))) return q;
  return cands.length ? cands[0] : null;
}

async function replan(b, d, v, why) {
  const goal = await pickGoal(b, d, v);
  b.lastReplan = performance.now();
  if (!goal) {
    say(`  brain (${b.state}): no goal found`);
    return;
  }
  const r = await planPath(d, goal);
  if (!r.path) {
    say(`  brain (${b.state}): ${r.note}`);
    return;
  }
  b.path = r.path;
  b.at = 0;
  b.steerTo = -1;
  say(`  brain (${b.state}): ${why}, to ${fmt(goal)}: ${r.note}`);
  drawPath(r.path).catch(() => {});
}

async function decide(b, e, d, v) {
  b.lastDecide = performance.now();
  if ((await quiet(e.IsDead())) === true) {
    say('  brain: the drone is dead');
    return stopBrain(false, true);
  }
  const sys = await quiet(api.GameInstance.GetStatPoolsSystem(game.instance));
  const eid = await quiet(e.GetEntityID());
  const hp = sys && eid ? await quiet(sys.GetStatPoolValue(eid, 'Health', true)) : null;
  if (typeof hp === 'number') {
    if (b.hp !== null && hp < b.hp - 0.5) say(`  drone hit: health ${b.hp.toFixed(0)}% -> ${hp.toFixed(0)}%`);
    b.hp = hp;
  }
  b.inCombat = (await quiet(e.IsPuppetInCombat())) === true;
  const range = flat(d, v);
  b.los = range < 35 ? await seesV(d, v) : false;
  const now = performance.now();
  if (pilot !== 'brain') return;
  if (b.state === 'patrol' && hostile && (b.inCombat || (range < 25 && b.los) || (b.hp !== null && b.hp < 99.5))) {
    setState(b, 'combat', b.inCombat ? 'the game has it in combat' : b.los ? `sees V at ${range.toFixed(0)} m` : 'it was hit');
  } else if (b.state === 'combat') {
    if (b.hp !== null && b.hp < 35 && now - b.evadedAt > 15000) {
      b.evadeUntil = now + 5000;
      b.evadedAt = now;
      setState(b, 'evade', `health ${b.hp.toFixed(0)}%`);
    } else if (!b.inCombat && range > 30) {
      if (!b.lostSince) b.lostSince = now;
      if (now - b.lostSince > 8000) setState(b, 'patrol', 'lost V for 8 s');
    } else b.lostSince = 0;
  } else if (b.state === 'evade' && now > b.evadeUntil && (!b.path || b.at >= pathLength(b.path))) {
    setState(b, 'combat', 'evaded');
  }
  // A new path: none, the end reached, or a new combat spot every 4 s.
  const ended = b.path && b.at >= pathLength(b.path) - 0.2;
  const stale = b.state === 'combat' && now - b.lastReplan > 4000;
  if (!b.path || stale || (ended && now - b.lastReplan > (b.state === 'patrol' ? 1500 : 800))) {
    await replan(b, d, v, !b.path ? 'a new goal' : stale ? 'a new spot' : 'arrived');
  }
  // Shots while it sees V.
  if (brainShots && b.state === 'combat' && b.los && now - b.lastShot > 2500) {
    b.lastShot = now;
    const ai = await quiet(e.GetAIControllerComponent());
    if (ai) {
      const cmd = await quiet(api.$new('AIShootCommand', { duration: 1.5, once: false, immediately: true }));
      if (cmd) {
        await quiet(ai.SendCommand(cmd));
        if (!b.shotNote) {
          b.shotNote = true;
          await wait(300);
          say(`  AIShootCommand sent: ${await quiet(ai.GetCommandState(cmd))} after 0.3 s`);
        }
      }
    }
  }
}

async function move(b, e, d, v, dt) {
  if (!b.path) return;
  // Speed with a little acceleration, slowing for the last 3 m.
  const want = b.state === 'patrol' ? patrolSpeed : combatSpeed;
  const left = pathLength(b.path) - b.at;
  const cap = Math.min(want, Math.max(1, left));
  b.speed += Math.sign(cap - b.speed) * Math.min(Math.abs(cap - b.speed), 8 * dt);
  // How far off the last move left it (transform, teleport): read now, a tick later.
  if (b.intended && route !== 'steer') {
    const off = dist(d, b.intended);
    b.moves += 1;
    b.offSum += off;
    b.offMax = Math.max(b.offMax, off);
  }
  b.tickN = (b.tickN ?? 0) + 1;
  if (route !== 'steer') {
    b.at = Math.min(pathLength(b.path), b.at + b.speed * dt);
    const point = pathPoint(b.path, b.at).point;
    const ahead = pathPoint(b.path, b.at + 1.5).point;
    const yaw = b.state === 'combat' ? yawTo(point, v) : yawTo(d, ahead);
    if (route === 'transform') {
      const ok = await quiet(world.move(drone.id, point, undefined, yaw));
      if (ok !== true) b.failed += 1;
      b.intended = point;
    } else if (b.tickN % 2 === 0 || !b.intended) {
      // teleport, every second tick: 5 a second
      const ai = await quiet(e.GetAIControllerComponent());
      const cmd = ai ? await quiet(api.$new('AITeleportCommand', { position: { X: point.x, Y: point.y, Z: point.z, W: 1 }, rotation: yaw, doNavTest: false })) : null;
      if (cmd) await quiet(ai.SendCommand(cmd));
      else b.failed += 1;
      b.intended = point;
    }
  } else {
    // steer: the AI's move command to the path's next waypoint, the next one once within 2.5 m.
    // The drone's own progress moves it along the path, not the clock.
    const now = performance.now();
    const last = b.path.length - 1;
    let target = b.steerTo < 1 ? 1 : b.steerTo;
    while (target < last && dist(d, b.path[target]) < 2.5) target += 1;
    if (target === last && dist(d, b.path[last]) < 2) b.at = pathLength(b.path);
    else b.at = pathLength(b.path.slice(0, target));
    const wp = b.path[target];
    if (target !== b.steerTo || now - b.lastSteer > 3000) {
      b.steerTo = target;
      b.lastSteer = now;
      const ai = await quiet(e.GetAIControllerComponent());
      if (ai) {
        await quiet(ai.CancelOrInterruptCommand('AIMoveToCommand', true, true));
        const FIXED = 131072;
        const fx = (n) => ({ Bits: Math.round(n * FIXED) });
        const cmd = await quiet(
          api.$new('AIMoveToCommand', {
            movementTarget: { worldPosition: { x: fx(wp.x), y: fx(wp.y), z: fx(wp.z) } },
            movementType: b.state === 'patrol' ? 'Walk' : 'Sprint',
            ignoreNavigation: true,
            useStart: false,
            useStop: false,
            desiredDistanceFromTarget: 1,
            finishWhenDestinationReached: true,
          }),
        );
        if (cmd) {
          await quiet(ai.SendCommand(cmd));
          b.steerCmd = cmd;
        } else b.failed += 1;
      }
    }
  }
}

async function report(b, e, d, v) {
  b.lastReport = performance.now();
  const alt = d.z - v.z;
  const hls = await quiet(e.GetHighLevelStateFromBlackboard());
  let mover = '';
  if (pilot !== 'brain') mover = "the game's own AI";
  else if (route === 'steer') {
    const ai = await quiet(e.GetAIControllerComponent());
    const s = ai && b.steerCmd ? await quiet(ai.GetCommandState(b.steerCmd)) : null;
    const wp = b.path ? b.path[Math.max(0, b.steerTo)] : null;
    mover = `steer: command ${s ?? '-'}, ${wp ? `${dist(d, wp).toFixed(1)} m to waypoint ${b.steerTo}` : 'no path'}`;
  } else {
    mover = `${route}: ${b.moves} moves, off by ${b.moves ? (b.offSum / b.moves).toFixed(2) : '-'} m on average, ${b.offMax.toFixed(2)} m at most`;
  }
  say(`  ${b.state}, ${mover}${b.failed ? `, ${b.failed} moves refused` : ''}; ${alt.toFixed(1)} m above V, ${flat(d, v).toFixed(1)} m away, sees V: ${b.los}, in combat: ${b.inCombat}, state ${hls ?? '?'}, health ${b.hp === null ? '?' : `${b.hp.toFixed(0)}%`}`);
  b.moves = 0;
  b.offSum = 0;
  b.offMax = 0;
  b.failed = 0;
}

async function tick() {
  const b = brain;
  if (!b || b.ticking) return;
  b.ticking = true;
  try {
    const e = await world.entity(drone.id);
    if (!e) {
      say('  brain: the drone left the world');
      return stopBrain(false, true);
    }
    const d = vec(await e.GetWorldPosition());
    const v = await vPlace();
    const now = performance.now();
    if (now - b.lastDecide > DECIDE_MS) await decide(b, e, d, v);
    if (!brain) return;
    if (pilot === 'brain') await move(b, e, d, v, TICK_MS / 1000);
    if (now - b.lastReport > 2000) await report(b, e, d, v);
  } catch (err) {
    say(`  brain tick failed: ${err.message}`);
  } finally {
    b.ticking = false;
  }
}

const startBrain = () =>
  step('Start', async () => {
    if (!grid && pilot === 'brain') throw new Error('Build the grid first');
    const e = await droneEntity();
    await stopBrain(true);
    const ai = await quiet(e.GetAIControllerComponent());
    let hold = 'left alone';
    if (ai && pilot === 'brain') {
      if (route !== 'steer' && holdOwn) {
        await quiet(ai.SendCommand(await api.$new('AIHoldPositionCommand', { duration: 3600 })));
        hold = 'hold command sent';
      } else {
        await quiet(ai.CancelOrInterruptCommand('AIHoldPositionCommand', true, true));
        hold = 'hold cancelled';
      }
    }
    brain = newBrain();
    brain.timer = setInterval(tick, TICK_MS);
    return pilot === 'brain' ? `the brain flies it by ${route}, ${patrolSpeed} m/s on patrol, ${combatSpeed} m/s in combat; its own AI: ${hold}` : "watching the game's own AI (nothing moved)";
  });

// fromTick: called inside a tick, which must not wait for itself to end.
async function stopBrain(silent, fromTick = false) {
  if (!brain) return;
  clearInterval(brain.timer);
  const b = brain;
  brain = null;
  while (b.ticking && !fromTick) await wait(20);
  await drawPath(null);
  if (!silent) say('  brain stopped');
}

const stopNow = () => step('Stop', async () => (brain ? (await stopBrain(true), 'stopped') : 'not running'));

const forceCombat = () =>
  step('Force combat', async () => {
    if (!brain) throw new Error('Start first');
    setState(brain, 'combat', 'the button');
    return 'the next decision picks a spot near V';
  });

const flyToV = () =>
  step('A path to above V', async () => {
    const d = vec(await (await droneEntity()).GetWorldPosition());
    const v = await vPlace();
    const r = await planPath(d, { x: v.x, y: v.y, z: v.z + 5 });
    await drawPath(r.path);
    if (brain && r.path) {
      brain.path = r.path;
      brain.at = 0;
      brain.lastReplan = performance.now();
    }
    return `${r.note}${brain ? '' : ' (shown only: Start to fly it)'}`;
  });

game.on('npcDowned', (e) => {
  if (drone && String(e.entity) === String(drone.id.hash)) say(`  drone ${e.killed ? 'killed' : 'defeated'}, by ${e.by}`);
});
game.on('combat', (e) => say(`  V ${e.inCombat ? 'entered' : 'left'} combat`));
world.onRespawn((before, after) => {
  if (drone && drone.id.hash === before.hash) drone.id = after;
});

const opt = (pairs) => pairs.map(([value, label]) => ({ value: String(value), label }));
ui.window({
  title: 'Drone navigation spike',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 760,
  height: 920,
  closable: true,
  children: [
    status,
    ui.heading('1. The grid of free space'),
    ui.row(
      ui.select('Across, round V', opt([[16, '16 m'], [24, '24 m'], [32, '32 m'], [40, '40 m']]), { value: String(radius), onChange: (v) => (radius = Number(v)) }),
      ui.select('Cell', opt([[1.5, '1.5 m'], [2, '2 m'], [3, '3 m']]), { value: String(cell), onChange: (v) => (cell = Number(v)) }),
      ui.select('Height above V', opt([[10, '10 m'], [16, '16 m'], [24, '24 m']]), { value: String(height), onChange: (v) => (height = Number(v)) }),
    ),
    ui.toggle('Count Dynamic collision too (cars, props, people)', (on) => (withDynamic = on)),
    ui.row(ui.button('Build the grid here', buildGrid)),
    ui.heading('2. The drone'),
    ui.select('Drone', opt(DRONES), { value: record, onChange: (v) => (record = v) }),
    ui.toggle('Make it hostile to V', (on) => (hostile = on), { checked: true }),
    ui.row(ui.button('Spawn the drone', spawnDrone), ui.button('Remove the drone', removeDrone, { variant: 'ghost' })),
    ui.heading('3. Who flies it'),
    ui.row(
      ui.select('Pilot', opt([['brain', 'The behaviour script'], ['game', "The game's own AI (watch only)"]]), { value: pilot, onChange: (v) => (pilot = v) }),
      ui.select('Move by', opt([['transform', 'Transform, 10 a second'], ['teleport', "The AI's teleport, 5 a second"], ['steer', "The AI's move command to each waypoint"]]), { value: route, onChange: (v) => (route = v) }),
    ),
    ui.row(
      ui.select('Patrol speed', opt([[2, '2 m/s'], [3, '3 m/s'], [5, '5 m/s']]), { value: String(patrolSpeed), onChange: (v) => (patrolSpeed = Number(v)) }),
      ui.select('Combat speed', opt([[4, '4 m/s'], [6, '6 m/s'], [9, '9 m/s']]), { value: String(combatSpeed), onChange: (v) => (combatSpeed = Number(v)) }),
    ),
    ui.toggle("Hold its own AI still (hold command; transform and teleport only)", (on) => (holdOwn = on), { checked: true }),
    ui.toggle('The script orders shots while it sees V (AIShootCommand)', (on) => (brainShots = on), { checked: true }),
    ui.toggle('Show the path as pins', (on) => (showPath = on), { checked: true }),
    ui.row(ui.button('Start', startBrain), ui.button('Stop', stopNow, { variant: 'ghost' })),
    ui.row(ui.button('Force combat', forceCombat, { variant: 'ghost' }), ui.button('A path to above V', flyToV, { variant: 'ghost' })),
    log,
  ],
});
say('Drone navigation spike 0.1.0 ready');
