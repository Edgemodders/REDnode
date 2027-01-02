// Drone navigation spike: 3D navigation the game's AI does not have (the game's navmesh covers
// walkable surfaces only, for Human and Vehicle agents). Through api and world only (world.drawBox
// and world.drawLines from REDnode 0.108.0 when there; older builds show pins). Every call, its answer
// and its time go to the log.
//
//   1 Grid    a voxel grid of free space around V, built from ray casts: the edge between each pair
//             of neighbouring cell centres is cast both ways (a ray that starts inside a wall may not
//             hit it), over Static and Terrain (Dynamic too, with the switch). A cell is safe when
//             none of its six edges is blocked, which keeps a cell's width between the drone and
//             anything solid. The safe cells reachable from the air above V are the graph. Its box
//             is drawn in bright green lines (REDnode 0.108.0).
//   2 Drone   an enemy drone spawned by record in the air (npc: false, so no hold and not made
//             friendly), made hostile to V with the switch, and made tougher (its Health stat
//             multiplied, then its health filled)
//   3 Brain   a behaviour script that decides four times a second:
//               roam     out of combat: flies round the grid by itself, high and low in turn (low
//                        cells are those just above the ground), lingering and looking round between
//               attack   in combat: low and in front of V (a cone of 50 degrees each side of where V
//                        looks, 5 to 9 m out, just above the ground), strafing from side to side
//                        every 2 to 3 s, facing V, ordering shots while it sees V
//               escape   when hit: up and away, to a high cell 12 to 20 m from V on a swerve to one
//                        side, out of V's sight if one is, then hovers there a moment and comes back
//                        from another side; below 35 % health it stays away longer
//             Paths are A* over the graph, straightened where the grid sees a clear line, checked
//             with rays, then turned into a smooth curve (Catmull-Rom) the drone follows with
//             speed that builds and eases, a turn rate, banking into turns, pitching into speed
//             and a slight hover bob, so it does not fly like a cursor.
//             Four ways to move the drone, to compare:
//               transform       world.move (Codeware's SetWorldTransform) 20 times a second
//               transform-noai  the same, with the drone's own AI component switched off, so
//                               nothing of the game's pulls it back (it cannot shoot then)
//               teleport        the AI's AITeleportCommand 5 times a second (held on people)
//               steer           the AI's AIMoveToCommand toward the path's next waypoint
//             The log says how far the drone is from where it was sent and how many moves a second
//             went out: the spike's main question.
//             "The game's own AI" moves nothing and logs what the drone does by itself.

import { api, game, ui, world } from 'rednode';

const VERSION = '0.6.0';
const DRONES = [
  ['Character.arasaka_drone_wyvern_easy', 'Arasaka Wyvern (small attack drone)'],
  ['Character.hil_militech_drone_griffin_easy', 'Militech Griffin'],
  ['Character.arasaka_drone_octant_easy', 'Arasaka Octant (large)'],
  ['Character.ep1_drone_wyvern_friendly_ow', 'Wyvern, friendly (Phantom Liberty)'],
];
const SOLID = ['Static', 'Terrain'];
const RAYS_IN_FLIGHT = 128; // the bridge answers up to 256 calls a frame and queues 4096
const MOVE_MS = 50; // the mover, 20 a second at most
const DECIDE_MS = 250; // the brain
const GREEN = '#39ff14';
const PATH_COLOR = '#00e5ff';

// Settings, from the window.
let radius = 24; // metres round V, across
let cell = 2; // metres
let height = 32; // metres above V's feet: a fight spans 2 m (V's head) to 30 m (the owner, 2027-01-02)
let withDynamic = false;
let record = DRONES[0][0];
let hostile = true;
// Who fights: 'game' makes the drone hostile in the game's eyes, and its combat AI competes with the
// script's move commands (0.5.1: they sat Enqueued); 'script' keeps it neutral to the game, so its
// combat AI never starts, and the script does the fighting moves (and tries its shot orders).
let fightBy = 'game';
let toughness = 5;
let pilot = 'brain'; // brain | game
let route = 'steer'; // steer | teleport | teleport20 | transform | transform-noai (0.2.0's run: only steer and teleport move a drone)
let roamSpeed = 6;
let fightTimes = 3.5; // the owner, 2027-01-02: in a fight 3 to 4 times the roaming speed
let combatSpeed = roamSpeed * fightTimes;
const setSpeeds = () => (combatSpeed = roamSpeed * fightTimes);
let holdOwn = false;
let brainShots = true;
let showPath = true;
let showBounds = true;

let grid = null;
let drone = null; // { id }
let dronePin = null;
let pathMarks = []; // pins, on REDnode before 0.108.0
let pathLines = null; // a line set's id, from REDnode 0.108.0
let boundsLines = null;
let brain = null;
let busy = '';
const hasLines = typeof world.drawLines === 'function';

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
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const DEG = Math.PI / 180;
// The yaw world.spawn and world.move take, in degrees: 0 faces +Y.
const yawTo = (from, to) => Math.atan2(to.y - from.y, to.x - from.x) / DEG - 90;
const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const groups = () => (withDynamic ? [...SOLID, 'Dynamic'] : SOLID);

// Kept references, read again when a call fails or they grow old (a load ends every reference).
const kept = { player: null, playerAt: 0 };
async function player() {
  if (!kept.player || performance.now() - kept.playerAt > 5000) {
    kept.player = await api.GetPlayer(game.instance);
    kept.playerAt = performance.now();
  }
  if (!kept.player) throw new Error('No player: load a save first');
  return kept.player;
}
async function vPlace() {
  try {
    return vec(await (await player()).GetWorldPosition());
  } catch (err) {
    kept.player = null;
    throw err;
  }
}
async function vForward() {
  return vec(await (await player()).GetWorldForward());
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
const cellAt = (q) => {
  const i = Math.round((q.x - grid.o.x) / grid.cell);
  const j = Math.round((q.y - grid.o.y) / grid.cell);
  const k = Math.round((q.z - grid.o.z) / grid.cell);
  return inside(i, j, k) ? index(i, j, k) : -1;
};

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

// The grid's box, from the outer cells' outer faces.
function bounds() {
  const h = grid.cell / 2;
  return {
    min: { x: grid.o.x - h, y: grid.o.y - h, z: grid.o.z - h },
    max: { x: grid.o.x + (grid.nx - 1) * grid.cell + h, y: grid.o.y + (grid.ny - 1) * grid.cell + h, z: grid.o.z + (grid.nz - 1) * grid.cell + h },
  };
}
async function drawBounds() {
  if (boundsLines !== null) await quiet(world.clearLines(boundsLines));
  boundsLines = null;
  if (!grid || !showBounds) return '';
  if (!hasLines) return 'the green box needs REDnode 0.108.0';
  const b = bounds();
  boundsLines = await world.drawBox(b.min, b.max, { color: GREEN, width: 3 });
  return `the box drawn in green, ${fmt(b.min)} to ${fmt(b.max)}`;
}

const buildGrid = () =>
  step('Build the grid here', async () => {
    await stopBrain(true);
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
    // Low cells: reachable, with the cell below not (the ground, a roof, or the grid's floor).
    // High cells: the top third of the reachable heights.
    grid.low = [];
    grid.high = [];
    let top = 0;
    for (let n = 0; n < cells; n++) if (grid.comp[n]) top = Math.max(top, cellIJK(n)[2]);
    for (let n = 0; n < cells; n++) {
      if (!grid.comp[n]) continue;
      const [i, j, k] = cellIJK(n);
      if (k === 0 || !grid.comp[index(i, j, k - 1)]) grid.low.push(n);
      if (k >= top - Math.max(1, Math.floor(top / 3))) grid.high.push(n);
    }
    const drawn = await drawBounds();
    status.set({ text: `Grid: ${reach} reachable cells of ${cells}. Spawn the drone next.` });
    return `${rays} rays in ${(ms / 1000).toFixed(1)} s (${Math.round(rays / (ms / 1000))} a second), ${blocked} edges blocked, ${errors} errors; ${safe} safe cells, ${reach} reachable from above V (${grid.low.length} low, ${grid.high.length} high)${drawn ? `; ${drawn}` : ''}`;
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
    const n = cellAt(lerp(a, b, s / Math.max(1, steps)));
    if (n < 0 || !grid.comp[n]) return false;
  }
  return true;
}
// A smooth curve through the points (centripetal Catmull-Rom), sampled about every 0.5 m. Where a
// stretch of the curve leaves the reachable cells, that stretch is kept straight.
function smoothCurve(points) {
  if (points.length < 3) return densify(points);
  const out = [points[0]];
  for (let s = 0; s < points.length - 1; s++) {
    const p0 = points[Math.max(0, s - 1)];
    const p1 = points[s];
    const p2 = points[s + 1];
    const p3 = points[Math.min(points.length - 1, s + 2)];
    const n = Math.max(2, Math.ceil(dist(p1, p2) / 0.5));
    const part = [];
    for (let t = 1; t <= n; t++) {
      const u = t / n;
      const u2 = u * u;
      const u3 = u2 * u;
      const c = (a, b, c0, d) => 0.5 * (2 * b + (-a + c0) * u + (2 * a - 5 * b + 4 * c0 - d) * u2 + (-a + 3 * b - 3 * c0 + d) * u3);
      part.push({ x: c(p0.x, p1.x, p2.x, p3.x), y: c(p0.y, p1.y, p2.y, p3.y), z: c(p0.z, p1.z, p2.z, p3.z) });
    }
    const ok = part.every((q) => {
      const k = cellAt(q);
      return k >= 0 && grid.comp[k];
    });
    out.push(...(ok ? part : densify([p1, p2]).slice(1)));
  }
  return out;
}
function densify(points) {
  const out = [points[0]];
  for (let s = 1; s < points.length; s++) {
    const n = Math.max(1, Math.ceil(dist(points[s - 1], points[s]) / 0.5));
    for (let t = 1; t <= n; t++) out.push(lerp(points[s - 1], points[s], t / n));
  }
  return out;
}
// A leg longer than 6 m gets a bow: a middle point pushed sideways (and a little up or down) by up
// to a quarter of its length, so even a straight run flies as an arc (the owner saw only straight
// lines in 0.2.0). Each bow's two halves must stay in reachable cells and pass a ray; else the leg
// stays straight.
async function bowLegs(points) {
  const out = [points[0]];
  for (let s = 1; s < points.length; s++) {
    const a = points[s - 1];
    const c = points[s];
    const len = dist(a, c);
    if (len > 6) {
      const flatLen = Math.hypot(c.x - a.x, c.y - a.y);
      const nx = flatLen > 0.5 ? -(c.y - a.y) / flatLen : 1;
      const ny = flatLen > 0.5 ? (c.x - a.x) / flatLen : 0;
      const side = Math.random() < 0.5 ? -1 : 1;
      let placed = null;
      for (const share of [0.25, 0.16, 0.09]) {
        const amt = Math.min(8, len * share);
        for (const sgn of [side, -side]) {
          const mid = lerp(a, c, 0.5);
          const q = { x: mid.x + nx * amt * sgn, y: mid.y + ny * amt * sgn, z: mid.z + amt * rand(-0.3, 0.4) };
          if (!gridSees(a, q) || !gridSees(q, c)) continue;
          if (await quiet(world.ray(a, q, { groups: grid.groups }))) continue;
          if (await quiet(world.ray(q, c, { groups: grid.groups }))) continue;
          placed = q;
          break;
        }
        if (placed) break;
      }
      if (placed) out.push(placed);
    }
    out.push(c);
  }
  return out;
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
  // Straighten: from each anchor, the farthest point the grid sees straight.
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
  // Each straight leg checked with a real ray; a blocked one keeps the grid's own steps.
  const corners = [raw[0]];
  let kept = 0;
  for (let s = 1; s < anchors.length; s++) {
    const p = raw[anchors[s - 1]];
    const q = raw[anchors[s]];
    const straight = anchors[s] - anchors[s - 1] === 1 || !(await quiet(world.ray(p, q, { groups: grid.groups })));
    if (straight) corners.push(q);
    else {
      kept += 1;
      for (let j = anchors[s - 1] + 1; j <= anchors[s]; j++) corners.push(raw[j]);
    }
  }
  const bowed = await bowLegs(corners);
  const path = smoothCurve(bowed);
  const length = pathLength(path);
  return {
    path,
    corners,
    length,
    note: `${cells.length} cells, ${expanded} searched, ${corners.length - 1} legs${kept ? ` (${kept} kept stepped: a ray hit)` : ''}, a curve of ${length.toFixed(1)} m, ${(performance.now() - t0).toFixed(0)} ms`,
  };
}

async function drawPath(path) {
  if (pathLines !== null) await quiet(world.clearLines(pathLines));
  pathLines = null;
  for (const id of pathMarks) await world.unpin(id).catch(() => false);
  pathMarks = [];
  if (!showPath || !path || path.length < 2) return;
  if (hasLines) {
    const segs = [];
    const every = Math.max(1, Math.ceil(path.length / 200));
    for (let s = every; s < path.length; s += every) segs.push({ from: path[s - every], to: path[s] });
    pathLines = await quiet(world.drawLines(segs, { color: PATH_COLOR, width: 2 }));
    return;
  }
  const every = Math.max(1, Math.ceil(path.length / 8));
  for (let s = every; s < path.length; s += every) {
    const id = await world.pin({ at: path[s], title: String(s), style: { color: PATH_COLOR } }).catch(() => null);
    if (id !== null) pathMarks.push(id);
  }
}

// ---- 2. The drone -----------------------------------------------------------------------

const droneRef = { entity: null, at: 0, ai: null };
async function droneEntity(fresh = false) {
  if (!drone) throw new Error('Spawn the drone first');
  if (fresh || !droneRef.entity || performance.now() - droneRef.at > 3000) {
    droneRef.entity = await world.entity(drone.id);
    droneRef.ai = droneRef.entity ? await quiet(droneRef.entity.GetAIControllerComponent()) : null;
    droneRef.at = performance.now();
  }
  if (!droneRef.entity) throw new Error('the drone is not in the world');
  return droneRef.entity;
}
async function statsIdOf(e) {
  return api.$call('Cast;EntityID;StatsObjectID', await e.GetEntityID());
}

async function setAttitude(e, toward) {
  const agent = await e.GetAttitudeAgent();
  const vAgent = await (await player()).GetAttitudeAgent();
  await agent.SetAttitudeTowards(vAgent, toward);
}

// Tougher: the Health stat multiplied, then the pool filled (its maximum follows the stat).
async function toughen(e) {
  if (toughness <= 1) return 'normal health';
  const sid = await statsIdOf(e);
  const stats = await api.GameInstance.GetStatsSystem(game.instance);
  const mod = await api.gameRPGManager.CreateStatModifier('Health', 'Multiplier', toughness);
  const added = await stats.AddModifier(sid, mod);
  const pools = await api.GameInstance.GetStatPoolsSystem(game.instance);
  await quiet(pools.RequestSettingStatPoolValue(sid, 'Health', 100, api.$null, true));
  const max = await quiet(pools.GetStatPoolMaxPointValue(sid, 'Health'));
  return `health x${toughness} (${added ? 'added' : 'refused'}; most ${typeof max === 'number' ? max.toFixed(0) : '?'} points)`;
}

let restartAfterSpawn = false;
const spawnDrone = () =>
  step('Spawn the drone', async () => {
    restartAfterSpawn = !!brain && pilot === 'brain';
    await stopBrain(true);
    if (drone) await world.remove(drone.id).catch(() => false);
    drone = null;
    const p = await vPlace();
    const f = await vForward();
    let at = { x: p.x + f.x * 8, y: p.y + f.y * 8, z: p.z + 5 };
    if (grid) {
      const n = nearestSafe(at);
      if (n !== null) at = centreOf(n);
    }
    const t0 = performance.now();
    const { id, position } = await world.spawn({ record, position: at, yaw: yawTo(at, p), npc: false, ground: false, tags: ['drone-nav-spike'] });
    drone = { id };
    const e = await droneEntity(true).catch(() => null);
    let attitude = 'left as the game has it';
    if (e && hostile && fightBy === 'game') attitude = (await quiet(setAttitude(e, 'AIA_Hostile').then(() => true))) ? 'hostile (set)' : 'hostile (refused)';
    else if (e && hostile) attitude = (await quiet(setAttitude(e, 'AIA_Neutral').then(() => true))) ? 'neutral to the game, the script fights' : 'neutral (refused)';
    const tough = e ? await toughen(e).catch((err) => `toughness failed: ${err.message}`) : '';
    if (dronePin !== null) await world.unpin(dronePin).catch(() => false);
    dronePin = await world.pin({ at: id, title: 'Drone', style: { color: '#ff4fd8' } }).catch(() => null);
    if (restartAfterSpawn && grid) setTimeout(() => startBrain(), 500); // the script flew the last one: it flies this one too
    return `${record} (${id.hash}) at ${fmt(position ?? at)}, in the world after ${(performance.now() - t0).toFixed(0)} ms, ${attitude}, ${tough}${grid ? '' : ' (no grid yet: build one before the brain)'}${restartAfterSpawn && grid ? '; the script starts again' : ''}`;
  });

const removeDrone = () =>
  step('Remove the drone', async () => {
    await stopBrain(true);
    let n = 0;
    for (const s of world.spawned()) if (await world.remove(s.id).catch(() => false)) n += 1;
    if (dronePin !== null) await world.unpin(dronePin).catch(() => false);
    await drawPath(null);
    drone = dronePin = null;
    droneRef.entity = droneRef.ai = null;
    return `${n} removed`;
  });

// ---- 3. The brain -----------------------------------------------------------------------

function newBrain() {
  return {
    state: 'roam',
    path: null,
    at: 0, // metres along the path
    speed: 0,
    pos: null, // the drone's place, last read
    intended: null, // where the last move sent it
    yaw: null,
    roll: 0,
    pitch: 0,
    lastYaw: null,
    t0: performance.now(),
    lastDecide: 0,
    lastReplan: 0,
    lastShot: 0,
    lastReport: performance.now(),
    lastSteer: 0,
    steerTo: -1,
    steerCmd: null,
    holdUntil: 0, // lingering or hovering, no path wanted until then
    side: 1, // the side the next strafe goes to
    roamHigh: true,
    escapeCool: 0,
    comeBack: 0,
    lostSince: 0,
    hp: null,
    inCombat: false,
    los: false,
    moves: 0,
    reads: 0,
    offSum: 0,
    offMax: 0,
    failed: 0,
    moving: false,
    deciding: false,
    moveTimer: null,
    decideTimer: null,
    shotNote: false,
  };
}

function pathLength(path) {
  let l = 0;
  for (let s = 1; s < path.length; s++) l += dist(path[s - 1], path[s]);
  return l;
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

const STATE_COLORS = { roam: '#ff4fd8', attack: '#ff3b3b', escape: '#ffd400', hover: '#ffd400' };
function setState(b, state, why) {
  if (b.state === state) return;
  say(`  brain: ${b.state} -> ${state} (${why})`);
  b.state = state;
  b.path = null;
  b.next = null;
  b.holdUntil = 0;
  if (dronePin !== null && drone) {
    world.unpin(dronePin).catch(() => false);
    world.pin({ at: drone.id, title: `Drone: ${state}`, style: { color: STATE_COLORS[state] ?? '#ff4fd8' } }).then((id) => (dronePin = id), () => (dronePin = null));
  }
}

// Cells from a list (or all reachable ones) that pass `ok`, sampled at random.
function sampleCells(count, ok, from = null) {
  const out = [];
  const cells = grid.comp.length;
  for (let tries = 0; tries < count * 40 && out.length < count; tries++) {
    const n = from ? from[Math.floor(Math.random() * from.length)] : Math.floor(Math.random() * cells);
    if (n !== undefined && grid.comp[n] && ok(centreOf(n))) out.push(n);
  }
  return out;
}

async function seesV(from, v) {
  return !(await quiet(world.ray(from, vHead(v), { groups: SOLID })));
}

async function pickGoal(b, d, v) {
  const home = grid.home;
  if (b.state === 'roam') {
    // High and low in turn, spread round the grid.
    b.roamHigh = !b.roamHigh;
    const list = b.roamHigh ? grid.high : grid.low;
    const c = sampleCells(1, (q) => flat(q, home) < radius * 0.9 && dist(q, d) > 8, list.length ? list : null);
    return c.length ? centreOf(c[0]) : null;
  }
  if (b.state === 'attack') {
    // Constant maneuvers (the owner, 2027-01-02): dive, strafe, pop up and jink in turn, each to a
    // place with a clear line to V if one is; with V out of sight, reposition for a clear shot first.
    const f = await vForward();
    const fyaw = Math.atan2(f.y, f.x);
    const relOf = (q) => wrap((Math.atan2(q.y - v.y, q.x - v.x) - fyaw) / DEG);
    const MOVES = ['dive', 'strafe', 'pop', 'jink'];
    b.move = b.los ? MOVES[(b.moveIdx = ((b.moveIdx ?? -1) + 1) % MOVES.length)] : 'reposition';
    if (b.move === 'strafe') b.side = -b.side;
    const rules = {
      dive: (q) => { const r = flat(q, v); return r >= 4 && r <= 8 && q.z <= v.z + 3 && Math.abs(relOf(q)) < 50; },
      strafe: (q) => { const r = flat(q, v); const rel = relOf(q); return r >= 5 && r <= 10 && Math.abs(q.z - d.z) <= 3 && Math.abs(rel) < 70 && Math.sign(rel || 1) === b.side; },
      pop: (q) => { const r = flat(q, v); return r >= 7 && r <= 14 && q.z >= v.z + 6 && q.z <= v.z + 12 && Math.abs(relOf(q)) < 80; },
      jink: (q) => { const h = dist(q, d); return h >= 3 && h <= 7 && Math.abs(flat(q, v) - flat(d, v)) < 4; },
      reposition: (q) => { const r = flat(q, v); return r >= 5 && r <= 14 && q.z <= v.z + 12; },
    };
    const score = {
      dive: (q) => Math.abs(flat(q, v) - 6),
      strafe: (q) => Math.abs(flat(q, v) - 7) + 0.1 * dist(q, d),
      pop: (q) => Math.abs(q.z - v.z - 9),
      jink: () => Math.random(),
      reposition: (q) => dist(q, d),
    };
    const list = b.move === 'dive' && grid.low.length ? grid.low : null;
    const cands = sampleCells(40, rules[b.move], list)
      .map((n) => centreOf(n))
      .sort((x, y) => score[b.move](x) - score[b.move](y))
      .slice(0, 6);
    for (const q of cands) if (await seesV(q, v)) return q;
    if (cands.length && b.move !== 'reposition') return cands[0];
    // Nothing for that move: any cell 5 to 10 m from V with a clear line, as low as it comes.
    const any = sampleCells(25, (q) => flat(q, v) > 5 && flat(q, v) < 10).map((n) => centreOf(n)).sort((x, y) => x.z - y.z);
    for (const q of any.slice(0, 6)) if (await seesV(q, v)) return q;
    return any[0] ?? cands[0] ?? null;
  }
  // escape: up and away, swerving to one side, out of sight if it can be
  const away = Math.atan2(d.y - v.y, d.x - v.x) + rand(35, 75) * DEG * (Math.random() < 0.5 ? -1 : 1);
  const cands = sampleCells(30, (q) => {
    const r = flat(q, v);
    if (r < 12 || r > 24) return false;
    return Math.abs(wrap((Math.atan2(q.y - v.y, q.x - v.x) - away) / DEG)) < 40;
  }, grid.high.length ? grid.high : null)
    .map((n) => centreOf(n))
    .sort((x, y) => y.z - x.z)
    .slice(0, 6);
  // As high as it can (up to 30 m and more): out of V's sight only among the cells near the top.
  for (const q of cands) if (cands[0].z - q.z <= 3 && !(await seesV(q, v))) return q;
  if (cands.length) return cands[0];
  const any = sampleCells(20, (q) => flat(q, v) > 10, grid.high.length ? grid.high : null).map((n) => centreOf(n));
  return any[0] ?? null;
}

// The path the drone follows now, from its start.
function setPath(b, path) {
  b.path = path;
  b.at = 0;
  b.steerTo = -1;
  b.lastStateText = '';
  b.nextDecided = false;
  b.nearIdx = 0;
}

// A new path from where the drone is now (the owner, 2027-01-02: a maneuver, a repositioning or an
// escape starts from its current position), or with `queue` one connected to the end of the path it
// follows, taken when it gets there.
async function replan(b, d, v, why, { queue = false } = {}) {
  const goal = await pickGoal(b, queue ? b.path[b.path.length - 1] : d, v);
  b.lastReplan = performance.now();
  if (!goal) {
    say(`  brain (${b.state}): no goal found`);
    return;
  }
  // From the drone's own place: on the move-command route the script never moves it itself, so what
  // it last sent (intended) is old (0.4.0 planned every path from where it stood at Start).
  const from = queue ? b.path[b.path.length - 1] : route === 'steer' ? d : (b.intended ?? d);
  const r = await planPath(from, goal);
  if (!r.path) {
    say(`  brain (${b.state}): ${r.note}`);
    return;
  }
  say(`  brain (${b.state}${b.state === 'attack' && b.move ? `, ${b.move}` : ''}): ${why}, to ${fmt(goal)}: ${r.note}`);
  if (queue) {
    b.next = r.path;
    return;
  }
  b.next = null;
  setPath(b, r.path);
  drawPath(r.path).catch(() => {});
}

async function readHealth(e) {
  const sid = await quiet(statsIdOf(e));
  if (!sid) return null;
  const pools = await quiet(api.GameInstance.GetStatPoolsSystem(game.instance));
  const hp = pools ? await quiet(pools.GetStatPoolValue(sid, 'Health', true)) : null;
  return typeof hp === 'number' ? hp : null;
}

async function decide() {
  const b = brain;
  if (!b || b.deciding || !b.pos) return;
  b.deciding = true;
  try {
    const e = await droneEntity();
    const d = b.pos;
    const now = performance.now();
    const slow = now - b.lastDecide > 1000; // the costlier reads once a second
    const [v, hp, dead, inCombat] = await Promise.all([
      vPlace(),
      readHealth(e),
      slow ? quiet(e.IsDead()) : false,
      slow ? quiet(e.IsPuppetInCombat()) : b.inCombat,
    ]);
    if (slow) b.lastDecide = now;
    if (dead === true) {
      say('  brain: the drone is dead');
      return stopBrain(false, true);
    }
    let hit = false;
    if (typeof hp === 'number') {
      if (b.hp !== null && hp < b.hp - 1) {
        say(`  drone hit: health ${b.hp.toFixed(0)}% -> ${hp.toFixed(0)}%`);
        hit = true;
      }
      b.hp = hp;
    }
    b.inCombat = inCombat === true;
    const range = flat(d, v);
    b.los = range < 35 ? await seesV(d, v) : false;
    if (pilot !== 'brain') return;
    // Changes of state.
    if (b.state === 'roam' && hostile && (b.inCombat || (range < 25 && b.los) || hit)) {
      setState(b, 'attack', b.inCombat ? 'the game has it in combat' : hit ? 'it was hit' : `sees V at ${range.toFixed(0)} m`);
    } else if ((b.state === 'attack' || b.state === 'hover') && hit && now > b.escapeCool) {
      b.escapeCool = now + 5000;
      b.comeBack = now + (b.hp !== null && b.hp < 35 ? 7000 : 3000);
      setState(b, 'escape', b.hp !== null && b.hp < 35 ? `hit, health ${b.hp.toFixed(0)}%: away for longer` : 'hit');
    } else if (b.state === 'attack' && !b.inCombat && range > 30) {
      if (!b.lostSince) b.lostSince = now;
      if (now - b.lostSince > 8000) setState(b, 'roam', 'lost V for 8 s');
    } else if (b.state === 'attack') b.lostSince = 0;
    if (b.state === 'escape' && b.path && b.at >= pathLength(b.path) - 0.3) {
      setState(b, 'hover', 'away: hovering, watching V');
      b.holdUntil = Math.max(now + rand(2000, 4000), b.comeBack);
    } else if (b.state === 'hover' && now > b.holdUntil) {
      setState(b, 'attack', 'coming back from another side');
    }
    // At a path's end it never stops (the owner, 2027-01-02): onto the path connected to that end
    // if there is one, else straight back along the same path. A fight starts a new path from where
    // the drone is for each maneuver; a patrol connects a new path to the end half the time.
    const ended = b.path && b.at >= pathLength(b.path) - 0.3;
    if (b.state === 'hover') {
      // no path: it stays where it is, watching V
    } else if (!b.path) {
      await replan(b, d, v, 'a new goal');
    } else if (b.state === 'attack' && (ended || now - b.lastReplan > rand(1200, 2000))) {
      // in a fight the next maneuver is the path after this one, from where the drone is
      await replan(b, d, v, 'maneuver');
    } else if (ended && b.next) {
      setPath(b, b.next);
      b.next = null;
      say(`  brain (${b.state}): onto the connected path`);
      drawPath(b.path).catch(() => {});
    } else if (ended) {
      setPath(b, b.path.slice().reverse());
      say(`  brain (${b.state}): no path after this one: back along it`);
    }
    if (b.state === 'roam' && b.path && !b.next && !b.nextDecided && b.at > pathLength(b.path) * 0.5) {
      b.nextDecided = true;
      if (Math.random() < 0.5) await replan(b, d, v, 'a path connected to the end', { queue: true });
    }
    // Shots while it sees V.
    if (brainShots && route !== 'transform-noai' && (b.state === 'attack' || b.state === 'hover') && b.los && now - b.lastShot > 2000) {
      b.lastShot = now;
      const ai = droneRef.ai;
      const cmd = ai ? await quiet(api.$new('AIShootCommand', { duration: 1.2, once: false, immediately: true })) : null;
      if (cmd) {
        await quiet(ai.SendCommand(cmd));
        if (!b.shotNote) {
          b.shotNote = true;
          wait(300).then(() => quiet(ai.GetCommandState(cmd))).then((s) => say(`  AIShootCommand sent: ${s} after 0.3 s`));
        }
      }
    }
    b.v = v;
  } catch (err) {
    say(`  brain decision failed: ${err.message}`);
    droneRef.entity = null;
  } finally {
    b.deciding = false;
  }
}

// The orientation: yaw, then pitch about the drone's own right, then roll about its own forward.
function quat(yawDeg, pitchDeg, rollDeg) {
  const h = (a) => (a * DEG) / 2;
  const qz = { r: Math.cos(h(yawDeg)), i: 0, j: 0, k: Math.sin(h(yawDeg)) };
  const qx = { r: Math.cos(h(pitchDeg)), i: Math.sin(h(pitchDeg)), j: 0, k: 0 };
  const qy = { r: Math.cos(h(rollDeg)), i: 0, j: Math.sin(h(rollDeg)), k: 0 };
  const mul = (a, b) => ({
    r: a.r * b.r - a.i * b.i - a.j * b.j - a.k * b.k,
    i: a.r * b.i + a.i * b.r + a.j * b.k - a.k * b.j,
    j: a.r * b.j - a.i * b.k + a.j * b.r + a.k * b.i,
    k: a.r * b.k + a.i * b.j - a.j * b.i + a.k * b.r,
  });
  return mul(mul(qz, qx), qy);
}

async function moveTick() {
  const b = brain;
  if (!b || b.moving) return;
  b.moving = true;
  const now = performance.now();
  const dt = Math.min(0.2, (now - (b.lastMove ?? now - MOVE_MS)) / 1000);
  b.lastMove = now;
  try {
    const e = await droneEntity();
    if (pilot !== 'brain' || route === 'steer' || !b.path) {
      // Only read where it is: the game's AI, the steer route, or waiting for a path.
      b.pos = vec(await e.GetWorldPosition());
      b.reads += 1;
      if (pilot === 'brain' && route === 'steer') await steer(b, e, now);
      else if (pilot === 'brain' && !b.path && b.intended) await hoverInPlace(b, now, dt);
      return;
    }
    // Speed builds and eases: slower round tight corners and for the last metres.
    const want = b.state === 'escape' ? combatSpeed * 1.4 : b.state === 'attack' ? combatSpeed : roamSpeed;
    const left = pathLength(b.path) - b.at;
    const aheadA = pathPoint(b.path, b.at + 2).point;
    const aheadB = pathPoint(b.path, b.at + 5).point;
    const here = pathPoint(b.path, b.at).point;
    const bend = Math.abs(wrap(yawTo(here, aheadB) - yawTo(here, aheadA)));
    const cap = Math.min(want * (bend > 40 ? 0.6 : 1), Math.max(1.2, left * 1.5));
    const accel = b.state === 'escape' ? 14 : 6;
    b.speed += Math.sign(cap - b.speed) * Math.min(Math.abs(cap - b.speed), accel * dt);
    const lastSpeed = b.lastSpeed ?? b.speed;
    b.lastSpeed = b.speed;
    b.at = Math.min(pathLength(b.path), b.at + b.speed * dt);
    const point = pathPoint(b.path, b.at).point;
    // A slight bob, as a hovering drone has.
    const t = (now - b.t0) / 1000;
    point.z += Math.sin(t * 2.1) * 0.12;
    const v = b.v ?? grid.home;
    const faceV = b.state === 'attack' || b.state === 'hover';
    await place(b, e, point, faceV ? yawTo(point, v) : yawTo(point, pathPoint(b.path, b.at + 2).point), (b.speed - lastSpeed) / Math.max(dt, 0.01), dt);
  } catch (err) {
    b.failed += 1;
    droneRef.entity = null;
    if (!b.moveError) {
      b.moveError = true;
      say(`  mover: ${err.message}`);
    }
  } finally {
    b.moving = false;
    if (brain && performance.now() - brain.lastReport > 2000) report(brain).catch(() => {});
  }
}

// Stays where it stopped: the bob, and a slow look round while roaming.
async function hoverInPlace(b, now, dt) {
  const t = (now - b.t0) / 1000;
  const p = { ...b.intended, z: b.intended.z + Math.sin(t * 2.1) * 0.12 - (b.bobLast ?? 0) };
  b.bobLast = Math.sin(t * 2.1) * 0.12;
  const v = b.v ?? grid.home;
  const yaw = b.state === 'hover' || b.state === 'attack' ? yawTo(p, v) : (b.yaw ?? 0) + 25 * dt;
  await place(b, droneRef.entity, p, yaw, 0, dt, true);
}

// Sends the drone to a point, turning it at a limited rate, banking into turns and pitching with speed.
async function place(b, e, point, wantYaw, accel, dt, keepIntended = false) {
  const turnMax = 150 * dt;
  if (b.yaw === null) b.yaw = wantYaw;
  const turn = Math.max(-turnMax, Math.min(turnMax, wrap(wantYaw - b.yaw)));
  b.yaw = wrap(b.yaw + turn);
  const yawRate = turn / Math.max(dt, 0.01);
  b.roll += (Math.max(-25, Math.min(25, -yawRate * 0.18)) - b.roll) * Math.min(1, 6 * dt);
  b.pitch += (Math.max(-14, Math.min(14, -accel * 1.6 - (b.speed ?? 0) * 0.8)) - b.pitch) * Math.min(1, 4 * dt);
  // How far off the last move left it: read now, one tick after.
  const reading = quiet(e.GetWorldPosition());
  let sent;
  if (route === 'teleport' || route === 'teleport20') {
    b.tickN = (b.tickN ?? 0) + 1;
    // 5 a second (0.2.0, held but jumpy), or every tick, up to 20 a second
    if (route === 'teleport20' || b.tickN % 4 === 0 || !b.intended) {
      const ai = droneRef.ai;
      const cmd = ai ? await quiet(api.$new('AITeleportCommand', { position: { X: point.x, Y: point.y, Z: point.z, W: 1 }, rotation: b.yaw, doNavTest: false })) : null;
      sent = cmd ? quiet(ai.SendCommand(cmd)).then(() => true) : Promise.resolve(false);
    } else sent = Promise.resolve(true);
  } else {
    sent = quiet(world.move(drone.id, point, quat(b.yaw, b.pitch, b.roll)));
  }
  const [pos, ok] = await Promise.all([reading, sent]);
  if (pos) {
    b.pos = vec(pos);
    b.reads += 1;
    if (b.intended) {
      const off = dist(b.pos, b.intended);
      b.offSum += off;
      b.offMax = Math.max(b.offMax, off);
    }
  }
  if (ok !== true) b.failed += 1;
  else b.moves += 1;
  if (!keepIntended || !b.intended) b.intended = { x: point.x, y: point.y, z: point.z };
}

// The drone's own pace for the move command. The game's drone settings (BaseMovementParams.DroneWalk
// and DroneSprint) cap Walk at 2 m/s and Sprint at 11 m/s, with slow acceleration for Walk: 0.2.0's
// roaming crawled. Set through AIHumanComponent.SetMovementParams for Sprint, which every move uses.
async function setPace(b, ai, speed) {
  if (b.paceSet === speed) return;
  b.paceSet = speed;
  const accel = Math.max(12, speed * 1.5);
  await quiet(ai.SetMovementParams({ type: 'Sprint', maxSpeed: speed, acceleration: accel, deceleration: accel, rotationSpeed: 99999 }));
  const back = await quiet(ai.GetMovementParams('Sprint'));
  say(`  pace: ${speed} m/s asked; the drone's Sprint now reads ${back && typeof back.maxSpeed === 'number' ? `${back.maxSpeed.toFixed(1)} m/s` : 'nothing'}`);
}

// In a fight the game's behaviour tree ignores move commands (IgnoreMoveCommandInCombatCondition in
// aiMoveToCommandHandler.swift) unless the AI's action blackboard has ignoreInCombatMoveCommand set:
// 0.3.0's commands sat "Enqueued" for a minute in combat. Set it at Start and again in a fight.
async function letCommandsInCombat(ai) {
  const defs = await api.$call('GetAllBlackboardDefs');
  const action = await defs.$get('AIAction');
  const id = await action.$get('ignoreInCombatMoveCommand');
  const bb = await ai.GetActionBlackboard();
  await bb.SetBool(id, true);
  return bb.GetBool(id);
}

// The steer route: the AI's move command to a point about 10 m ahead on the path, moved on once
// the drone is within 5 m of it, so it never brakes for a waypoint on the way.
async function steer(b, e, now) {
  if (!b.path) return;
  const d = b.pos;
  const last = b.path.length - 1;
  const ahead = 20; // the curve has a point every 0.5 m: aim 10 m past the drone
  // Where the drone is along the path: the nearest point from the last one on (0.5.0 waited to be
  // within 5 m of its target, and the game stopped it 5.5 m short and called it Success: stuck).
  let near = b.nearIdx ?? 0;
  for (let k = near, best = Infinity; k < Math.min(last + 1, near + 80); k++) {
    const dk = dist(d, b.path[k]);
    if (dk < best) {
      best = dk;
      near = k;
    }
  }
  // A command that ended short still moves the target on.
  if (b.lastStateText === 'Success' && b.steerTo >= 0 && b.steerTo < last) near = Math.max(near, b.steerTo);
  b.nearIdx = near;
  // Keep the aim point until the drone is within 6 m of it, it passed it, or the game said it
  // arrived; then jump it 10 m on. 0.5.1 moved it with the drone every tick: about 5 commands a
  // second, each cancelling the move before, and the drone weaved (the owner: "zig-zaggy").
  let target = b.steerTo;
  if (target < 0 || target > last || near >= target || b.lastStateText === 'Success' || dist(d, b.path[target]) < 6) target = Math.min(last, near + ahead);
  // At the end: within 3.5 m, or the last command reported Success (it stops short: 2.4 m in 0.4.0's run).
  const arrived = target === last && (dist(d, b.path[last]) < 3.5 || (b.steerTo === last && b.lastStateText === 'Success'));
  b.at = arrived ? pathLength(b.path) : pathLength(b.path.slice(0, near + 1));
  const ai = droneRef.ai;
  if (!ai) return void (b.failed += 1);
  if (arrived) return;
  if (b.inCombat && now - (b.flagAt ?? 0) > 2000) {
    b.flagAt = now;
    const on = await quiet(letCommandsInCombat(ai));
    if (on !== true && !b.flagNote) {
      b.flagNote = true;
      say(`  the combat flag for move commands reads ${on}`);
    }
  }
  await setPace(b, ai, b.state === 'roam' ? roamSpeed : b.state === 'escape' ? Math.round(combatSpeed * 1.2) : Math.round(combatSpeed));
  // In a fight the game's own combat AI interrupts the command (0.2.0's run): read its state twice a
  // second and send it again at once when it was interrupted or ended, not only every 3 s.
  const fighting = b.state !== 'roam';
  let ended = false;
  if (b.steerCmd && now - (b.lastState ?? 0) > 500) {
    b.lastState = now;
    const s = String(await quiet(ai.GetCommandState(b.steerCmd)));
    b.lastStateText = s;
    ended = /Interrupted|Failure|Cancelled|Success/.test(s);
    if (/Interrupted/.test(s)) b.interrupts = (b.interrupts ?? 0) + 1;
  }
  // The same aim point is sent again only when its command ended or was interrupted, or in a
  // fight after 1.5 s (the combat AI may have dropped it without saying).
  if (target === b.steerTo && !ended && (!fighting || now - b.lastSteer < 1500)) return;
  b.steerTo = target;
  b.lastSteer = now;
  const wp = b.path[target];
  await quiet(ai.CancelOrInterruptCommand('AIMoveToCommand', true, true));
  const FIXED = 131072;
  const fx = (n) => ({ Bits: Math.round(n * FIXED) });
  const cmd = await quiet(
    api.$new('AIMoveToCommand', {
      movementTarget: { worldPosition: { x: fx(wp.x), y: fx(wp.y), z: fx(wp.z) } },
      movementType: 'Sprint', // its pace set by setPace
      // not ignoreInCombat: 0.5.0 set it and every command sat Enqueued in a fight (it likely means the
      // command is ignored in combat)
      removeAfterCombat: false,
      ignoreNavigation: true,
      useStart: false,
      useStop: false,
      desiredDistanceFromTarget: target === last ? 1 : 3,
      finishWhenDestinationReached: target === last,
    }),
  );
  if (cmd) {
    await quiet(ai.SendCommand(cmd));
    b.steerCmd = cmd;
    b.moves += 1;
  } else b.failed += 1;
}

async function report(b) {
  b.lastReport = performance.now();
  const secs = 2;
  const d = b.pos;
  const v = b.v;
  if (!d) return;
  let mover;
  if (pilot !== 'brain') mover = "the game's own AI";
  else if (route === 'steer') {
    const s = droneRef.ai && b.steerCmd ? await quiet(droneRef.ai.GetCommandState(b.steerCmd)) : null;
    const wp = b.path ? b.path[Math.max(0, b.steerTo)] : null;
    mover = `steer: ${b.moves} commands (${b.interrupts ?? 0} interrupted), the last ${s ?? '-'}, ${wp ? `${dist(d, wp).toFixed(1)} m to the waypoint` : 'no path'}`;
    b.interrupts = 0;
  } else {
    mover = `${route}: ${(b.moves / secs).toFixed(1)} moves a second, off by ${b.reads ? (b.offSum / b.reads).toFixed(2) : '-'} m on average, ${b.offMax.toFixed(2)} m at most`;
  }
  const hls = droneRef.entity ? await quiet(droneRef.entity.GetHighLevelStateFromBlackboard()) : null;
  say(`  ${b.state}, ${mover}${b.failed ? `, ${b.failed} refused` : ''}; ${v ? `${(d.z - v.z).toFixed(1)} m above V, ${flat(d, v).toFixed(1)} m away, ` : ''}sees V: ${b.los}, in combat: ${b.inCombat}, state ${hls ?? '?'}, health ${b.hp === null ? '?' : `${b.hp.toFixed(0)}%`}`);
  b.moves = b.reads = b.offSum = b.offMax = b.failed = 0;
}

async function setOwnAI(on) {
  const ai = droneRef.ai;
  if (!ai) return 'no AI component found';
  const ok = await quiet(ai.Toggle(on));
  return `its AI component switched ${on ? 'on' : 'off'}${ok === null ? ' (the call answered nothing)' : ''}`;
}

const startBrain = () =>
  step('Start', async () => {
    if (!grid && pilot === 'brain') throw new Error('Build the grid first');
    await stopBrain(true);
    const e = await droneEntity(true);
    const ai = droneRef.ai;
    const notes = [];
    if (ai && pilot === 'brain') {
      if (route === 'transform-noai') notes.push(await setOwnAI(false));
      else if (route !== 'steer' && holdOwn) {
        await quiet(ai.SendCommand(await api.$new('AIHoldPositionCommand', { duration: 3600 })));
        notes.push('hold command sent');
      } else {
        await quiet(ai.CancelOrInterruptCommand('AIHoldPositionCommand', true, true));
        notes.push('no hold');
      }
      if (route === 'steer') notes.push(`move commands in a fight: ${(await quiet(letCommandsInCombat(ai))) === true ? 'allowed' : 'flag not set'}`);
    }
    brain = newBrain();
    brain.pos = vec(await e.GetWorldPosition());
    brain.intended = { ...brain.pos };
    brain.hp = await readHealth(e);
    brain.moveTimer = setInterval(moveTick, MOVE_MS);
    brain.decideTimer = setInterval(decide, DECIDE_MS);
    return pilot === 'brain'
      ? `the script flies it by ${route}, ${roamSpeed} m/s roaming, ${combatSpeed} m/s in a fight; ${notes.join(', ')}; health ${brain.hp === null ? 'not read' : `${brain.hp.toFixed(0)}%`}`
      : "watching the game's own AI (nothing moved)";
  });

// fromTick: called inside a tick, which must not wait for itself to end.
async function stopBrain(silent, fromTick = false) {
  if (!brain) return;
  clearInterval(brain.moveTimer);
  clearInterval(brain.decideTimer);
  const b = brain;
  brain = null;
  while ((b.moving || b.deciding) && !fromTick) await wait(20);
  if (route === 'transform-noai' && droneRef.ai) await setOwnAI(true).then((t) => say(`  ${t}`));
  await drawPath(null);
  if (!silent) say('  brain stopped');
}

const stopNow = () => step('Stop', async () => (brain ? (await stopBrain(true), 'stopped') : 'not running'));

const forceAttack = () =>
  step('Force combat', async () => {
    if (!brain) throw new Error('Start first');
    setState(brain, 'attack', 'the button');
    return 'the next decision picks a spot low in front of V';
  });

const forceEscape = () =>
  step('Force an escape', async () => {
    if (!brain) throw new Error('Start first');
    brain.comeBack = performance.now() + 3000;
    setState(brain, 'escape', 'the button');
    return 'the next decision picks a high place away from V';
  });

const toggleBounds = (on) => {
  showBounds = on;
  drawBounds().then((t) => t && say(`  ${t}`), (err) => say(`  bounds: ${err.message}`));
};

game.on('npcDowned', (e) => {
  if (drone && String(e.entity) === String(drone.id.hash)) say(`  drone ${e.killed ? 'killed' : 'defeated'}, by ${e.by}`);
});
game.on('combat', (e) => say(`  V ${e.inCombat ? 'entered' : 'left'} combat`));
world.onRespawn((before, after) => {
  if (drone && drone.id.hash === before.hash) {
    drone.id = after;
    droneRef.entity = null;
  }
});

const opt = (pairs) => pairs.map(([value, label]) => ({ value: String(value), label }));
ui.window({
  title: 'Drone navigation spike',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 780,
  height: 940,
  closable: true,
  children: [
    status,
    ui.heading('1. The grid of free space'),
    ui.row(
      ui.select('Across, round V', opt([[16, '16 m'], [24, '24 m'], [32, '32 m'], [40, '40 m']]), { value: String(radius), onChange: (v) => (radius = Number(v)) }),
      ui.select('Cell', opt([[1.5, '1.5 m'], [2, '2 m'], [3, '3 m']]), { value: String(cell), onChange: (v) => (cell = Number(v)) }),
      ui.select('Height above V', opt([[16, '16 m'], [24, '24 m'], [32, '32 m'], [40, '40 m']]), { value: String(height), onChange: (v) => (height = Number(v)) }),
    ),
    ui.toggle('Count Dynamic collision too (cars, props, people)', (on) => (withDynamic = on)),
    ui.toggle("Show the grid's box in green lines (REDnode 0.108.0)", toggleBounds, { checked: true }),
    ui.row(ui.button('Build the grid here', buildGrid)),
    ui.heading('2. The drone'),
    ui.row(
      ui.select('Drone', opt(DRONES), { value: record, onChange: (v) => (record = v) }),
      ui.select('Toughness', opt([[1, 'Normal'], [5, 'Health x5'], [20, 'Health x20']]), { value: String(toughness), onChange: (v) => (toughness = Number(v)) }),
    ),
    ui.toggle('Make it hostile to V', (on) => (hostile = on), { checked: true }),
    ui.select('Who fights', opt([['game', "The game's combat AI (hostile to the game)"], ['script', 'The script only (neutral to the game)']]), { value: fightBy, onChange: (v) => (fightBy = v) }),
    ui.row(ui.button('Spawn the drone', spawnDrone), ui.button('Remove the drone', removeDrone, { variant: 'ghost' })),
    ui.heading('3. Who flies it'),
    ui.row(
      ui.select('Pilot', opt([['brain', 'The behaviour script'], ['game', "The game's own AI (watch only)"]]), { value: pilot, onChange: (v) => (pilot = v) }),
      ui.select(
        'Move by',
        opt([
          ['transform', 'Transform, 20 a second'],
          ['transform-noai', 'Transform, its own AI off'],
          ['teleport', "The AI's teleport, 5 a second"],
          ['teleport20', "The AI's teleport, 20 a second"],
          ['steer', "The AI's move command along the path"],
        ]),
        { value: route, onChange: (v) => (route = v) },
      ),
    ),
    ui.row(
      ui.select('Roaming speed', opt([[4, '4 m/s'], [6, '6 m/s'], [8, '8 m/s'], [12, '12 m/s']]), { value: String(roamSpeed), onChange: (v) => ((roamSpeed = Number(v)), setSpeeds()) }),
      ui.select('In a fight', opt([[2, '2x roaming'], [3, '3x roaming'], [3.5, '3.5x roaming'], [4, '4x roaming']]), { value: String(fightTimes), onChange: (v) => ((fightTimes = Number(v)), setSpeeds()) }),
    ),
    ui.toggle('Hold its own AI still (hold command; transform and teleport)', (on) => (holdOwn = on)),
    ui.toggle('The script orders shots while it sees V (AIShootCommand)', (on) => (brainShots = on), { checked: true }),
    ui.toggle(hasLines ? 'Show the path as a cyan line' : 'Show the path as pins', (on) => (showPath = on), { checked: true }),
    ui.row(ui.button('Start', startBrain), ui.button('Stop', stopNow, { variant: 'ghost' })),
    ui.row(ui.button('Force combat', forceAttack, { variant: 'ghost' }), ui.button('Force an escape', forceEscape, { variant: 'ghost' })),
    log,
  ],
});
say(`Drone navigation spike ${VERSION} ready${hasLines ? '' : ' (REDnode before 0.108.0: no green box, the path as pins)'}`);
