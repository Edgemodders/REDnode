// World nodes test: #24's spike, S24 (docs/world.md, "World node registry (#24)"). The world node
// registry, ported from RED Hot Tools into REDnode's plugin: which sector and node an object
// in the world comes from, its outline, hiding it for the session. Each button is one call,
// logged with its answer and time; what shows on screen is for the player to say.
//
//   Start      world.nodeRegistry(): attaches the hooks; then load a save so the sectors around V
//              are recorded. Says where the sector's node buffer was found (+0x40 or +0x48)
//   Pick       world.pick() along the camera's view: the nodes whose box it crosses, nearest first,
//              each with its class, sector and index, and whether its box holds the collision hit
//   Outline    world.highlight on the picked node (the one holding the hit, else the nearest)
//   Hide/Show  world.setVisible for the session; hidden nodes show again when the app stops
//   Again      world.node(id): the same node again by its id
//   Timing     20 picks, for the cost
//   N2a (0.2.0): the pick logs what the collision line hit (physicsHit.object: an entity, a node);
//   Choose the hit entity acts on that entity by its id even when no node is known for it;
//   Exclude leaves node classes out; Kinds lists the classes the registry has recorded.
//   N2b (0.3.0): Add to the scene writes the chosen node into a format 3 scene as a remove edit
//   (#51 step 2); Load the scene and Unload the scene run world.load and world.unload on it.
//   N2c (0.4.0): Near lists the nodes within 10 m of the camera (world.nodes); Look up finds a node
//   by its id, a node reference ("#q001_door_v_flat") or a hash (world.lookup); picks log their
//   wait for the registry (waitMs).
//   N2d (0.5.0): Stream 1 km ahead makes the world load around a point 1 km along the camera's view
//   (world.observer, the "stream" permission) and lists the nodes there; Stream back gives it to V.
//
// With the bridge permission, sector and resource hashes are named through REDbridge.

import { kernel, ui, world } from 'rednode';

let max = 50;
let kinds = '';
let exclude = '';
let lookupText = '';
let hitEntity = null; // the entity the last pick's collision line hit, { hash }
let all = false;
let helpers = false;
let picked = []; // the last pick's hits
let chosen = null; // the node the buttons act on
const hidden = new Set();
let busy = '';
let bridge = null;

const state = ui.text('Press Start, then load a save.', { tone: 'dim' });
const target = ui.text('No node chosen.', { tone: 'dim' });
const log = ui.list({ keep: 600 });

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

const names = new Map();
async function nameOf(hash) {
  if (!hash) return '';
  if (names.has(hash)) return names.get(hash);
  let name = '';
  try {
    bridge ??= await kernel.bridge();
    const r = await bridge.call('hash.resolve', { hash });
    name = r?.path ?? r?.Path ?? '';
  } catch {
    // no bridge permission, or REDbridge not found: hashes only
  }
  names.set(hash, name);
  return name;
}

const short = (n) => (typeof n === 'number' ? n.toFixed(1) : '?');
async function describe(n) {
  const sector = (await nameOf(n.sector)) || n.sector;
  const res = n.resource ? (await nameOf(n.resource)) || n.resource : '';
  return `${n.kind} ${n.id}  sector ${sector.split('\\').pop()}  node ${n.index}/${n.nodeCount}, instance ${n.instance}/${n.instanceCount}${
    n.distance !== undefined ? `  at ${short(n.distance)} m` : ''
  }  box from ${n.boundsFrom}${n.volume !== undefined ? ` ${n.volume < 10 ? n.volume.toFixed(2) : Math.round(n.volume)} m3` : ''}${n.holdsHit ? '  HOLDS THE HIT' : ''}${res ? `  ${res.split('\\').pop()}` : ''}${n.appearance ? ` (${n.appearance})` : ''}${
    n.streamed ? `  attached ${n.attached}, visible ${n.visible}` : '  not streamed'
  }${n.hidden ? '  HIDDEN' : ''}${n.entity ? `  entity ${n.entity}` : ''}${n.entityInWorld === false ? '  ENTITY NOT IN THE WORLD' : ''}`;
}

// The chosen node is shown in the world with a world pin at the foot of its box's centre,
// labelled with its kind and the box's size, so the player sees what was picked (the outline
// is not on game 2.5 yet).
let marker = null;
async function mark(n) {
  if (marker !== null) await world.unpin(marker).catch(() => false);
  marker = null;
  if (!n?.bounds) return;
  const { min, max } = n.bounds;
  const size = [0, 1, 2].map((i) => (max[i] - min[i]).toFixed(1)).join(' x ');
  marker = await world
    .pin({
      at: { x: (min[0] + max[0]) / 2, y: (min[1] + max[1]) / 2, z: min[2] },
      title: n.kind.replace(/^world/, ''),
      text: `${n.boundsFrom === 'mesh' ? 'box' : 'place'} ${size} m`,
      style: { color: n.holdsHit ? '#5ef38c' : '#f3e600' },
    })
    .catch((err) => {
      say(`  (no pin: ${err.message})`);
      return null;
    });
}

function choose(n) {
  chosen = n;
  target.set({ text: n ? `Chosen: ${n.kind} ${n.id}${n.fromHit ? ' (what the line hit)' : ''}` : 'No node chosen.', tone: n ? 'accent' : 'dim' });
  mark(n);
}

// What the outline and hide buttons act on: the chosen node's id, or an entity's { hash }.
const targetOf = (n) => (n.entityOnly ? { hash: n.entityOnly } : n.id);

const start = (instances = true) =>
  step(instances ? 'Start' : 'Start (sectors only)', async () => {
    const s = await world.nodeRegistry({ instances });
    showState(s);
    return `hooks ${s.attached.join(', ') || 'none'}; layout ${s.layout ?? 'not found yet'}; ${s.sectors} sectors, ${s.setups} nodes`;
  });

function showState(s) {
  state.set({
    text: `Hooks: ${s.attached.join(', ') || 'none'}. Layout: ${s.layout ?? '?'}. Sectors ${s.sectors} (${s.badSectors} bad, ${s.forgotten} unloaded), nodes ${s.setups}, live ${s.instances}, hidden ${s.hidden}, refused reads ${s.refused}, ${s.sectorMs} ms recording, ${s.forgetMs} ms unloading. Hide ${s.canHide ? 'yes' : 'NO'}, outline ${s.canHighlight ? 'yes' : 'not yet'}.`,
    tone: s.badSectors ? 'danger' : 'normal',
  });
}

const refresh = () =>
  step('State', async () => {
    const s = await world.nodeRegistry();
    showState(s);
    return JSON.stringify(s);
  });

const pick = () =>
  step(`Pick (${max} m${kinds ? `, ${kinds}` : ''}${all ? ', all' : ''})`, async () => {
    const list = (text) => text.split(',').map((k) => k.trim()).filter(Boolean);
    const r = await world.pick({
      max,
      limit: 12,
      all,
      helpers,
      ...(kinds.trim() ? { kinds: list(kinds) } : {}),
      ...(exclude.trim() ? { exclude: list(exclude) } : {}),
    });
    picked = r.hits;
    const h = r.physicsHit;
    say(`  physics hit: ${h ? `${h.distance.toFixed(1)} m at ${h.point.map((c) => c.toFixed(1)).join(', ')} (${h.group})` : 'none'}`);
    const o = h?.object;
    hitEntity = o?.entity ? { hash: o.entity } : null;
    if (h) say(`  it hit: ${o ? `${o.kind} ${o.class}${o.node ? `, node ${o.node}` : ''}${o.entity ? `, entity ${o.entity}` : ''}` : 'nothing the game names'}`);
    for (const [i, n] of r.hits.entries()) say(`  ${i + 1}. ${await describe(n)}`);
    choose(r.hits[0] ?? null); // nearest fit: the smallest box that holds the hit
    return `${r.found} crossed, ${r.hits.length} shown; ${r.looked} looked at in ${r.ms} ms in the game (waited ${r.waitMs ?? '?'} ms for the registry)`;
  });

const chooseEntity = () => {
  if (!hitEntity) return say('No entity: pick first, aimed at an entity (a street lamp, a door, a person)');
  choose({ id: `entity:${hitEntity.hash}`, kind: 'entity', entityOnly: hitEntity.hash });
  say(`Chose the hit entity ${hitEntity.hash}`);
};

// N2b: a format 3 scene built from chosen nodes, as EDGEbuilder writes its removals (sector
// hash and entry, from the registry's id "0x<sector>:<entry>").
const sceneEdits = [];
const addToScene = () => {
  const n = chosen;
  if (!n || n.entityOnly) return say('Add to the scene: choose a node first (an entity alone is no node)');
  const [sectorHash, entry] = n.id.split(':');
  if (sceneEdits.some((e) => e.node.sectorHash === sectorHash && e.node.entry === Number(entry))) return say(`${n.id} is in the scene already`);
  sceneEdits.push({
    id: `remove_${sceneEdits.length + 1}`,
    action: 'remove',
    what: 'mesh',
    label: `${n.kind} ${n.id}`,
    node: { sector: '', sectorHash, entry: Number(entry), node: n.index, type: n.kind },
  });
  say(`Added ${n.kind} ${n.id} to the scene (${sceneEdits.length} removal${sceneEdits.length === 1 ? '' : 's'})`);
};
const loadScene = () =>
  step('Load the scene', async () => {
    if (!sceneEdits.length) return 'nothing in the scene: Add to the scene first';
    const r = await world.load({ format: 3, name: 'n2b_test', objects: [], worldEdits: sceneEdits });
    for (const note of r.notes) say(`  note: ${note}`);
    return `${r.removed} removed now, ${r.pending} pending (hidden when their area loads)`;
  });
const unloadScene = () =>
  step('Unload the scene', async () => {
    await world.unload('n2b_test');
    return 'its removals shown again';
  });
const clearScene = () => {
  sceneEdits.length = 0;
  say('The scene is empty (a loaded copy stays until Unload)');
};

const near = () =>
  step('Near (10 m)', async () => {
    const r = await world.nodes({ radius: 10, limit: 12, ...(exclude.trim() ? { exclude: exclude.split(',').map((k) => k.trim()).filter(Boolean) } : {}) });
    picked = r.nodes;
    for (const [i, n] of r.nodes.entries()) say(`  ${i + 1}. ${await describe(n)}  ${n.distance?.toFixed(1)} m from the camera`);
    return `${r.found} within 10 m, ${r.nodes.length} shown; ${r.looked} looked at in ${r.ms} ms (waited ${r.waitMs} ms)`;
  });
const lookUp = () =>
  step('Look up', async () => {
    const text = (lookupText || (chosen && !chosen.entityOnly ? chosen.nodeId ?? chosen.id : '')).trim();
    if (!text) return 'type a node id, a node reference or a hash first (or choose a node with a global id)';
    const r = await world.lookup(text);
    for (const n of r.nodes) say(`  ${await describe(n)}`);
    if (r.nodes[0]) choose(r.nodes[0]);
    return `"${text}": ${r.nodes.length} node${r.nodes.length === 1 ? '' : 's'}${r.hash ? ` (hash ${r.hash}${r.by === 'game' ? ', resolved by the game' : ''})` : ''}`;
  });

let streamAt = null;
const streamAhead = () =>
  step('Stream 1 km ahead', async () => {
    const view = await world.pick({ max: 1, limit: 1, physics: false });
    const at = { x: view.from[0] + view.dir[0] * 1000, y: view.from[1] + view.dir[1] * 1000, z: view.from[2] };
    await world.observer(at);
    streamAt = at;
    const before = await world.nodes({ at, radius: 60, limit: 1, all: true });
    return `streaming around ${at.x.toFixed(0)}, ${at.y.toFixed(0)}, ${at.z.toFixed(0)}; ${before.found} nodes known within 60 m of it now (press Nodes there in a few seconds)`;
  });
const nodesThere = () =>
  step('Nodes there', async () => {
    if (!streamAt) return 'press Stream 1 km ahead first';
    const r = await world.nodes({ at: streamAt, radius: 60, limit: 5 });
    for (const n of r.nodes) say(`  ${await describe(n)}`);
    return `${r.found} streamed-in nodes within 60 m of the point (${r.ms} ms)`;
  });
const streamBack = () =>
  step('Stream back to V', async () => {
    await world.observer(null);
    streamAt = null;
    return 'the world streams around V again';
  });

const listKinds = () =>
  step('Kinds', async () => {
    const kinds = await world.nodeKinds();
    for (const k of kinds.slice(0, 25)) say(`  ${k.kind}: ${k.count} (${k.streamed} streamed in)`);
    return `${kinds.length} classes${kinds.length > 25 ? ', the 25 most shown' : ''}`;
  });

const pickNth = (i) => {
  if (!picked[i]) return say(`No hit ${i + 1}: pick first`);
  choose(picked[i]);
  say(`Chose ${i + 1}: ${picked[i].kind} ${picked[i].id}`);
};

const need = () => {
  if (!chosen) throw new Error('Pick first');
  return chosen;
};
const outline = (on) =>
  step(on ? 'Outline' : 'Outline off', async () => {
    const n = need();
    const done = await world.highlight(targetOf(n), on ? { outline: 1, seeThrough: false } : null);
    return `${n.id}: ${done ? 'done' : 'not done (see the warning line)'}`;
  });
const outlineRed = () =>
  step('Outline, see-through, fill', async () => {
    const n = need();
    const done = await world.highlight(targetOf(n), { outline: 2, fill: 2, seeThrough: true, opacity: 0.6 });
    return `${n.id}: ${done ? 'done' : 'not done'}`;
  });
const hide = () =>
  step('Hide', async () => {
    const n = need();
    const done = await world.setVisible(targetOf(n), false);
    if (done) hidden.add(n.entityOnly ? `entity:${n.entityOnly}` : n.id);
    return `${n.id}: ${done ? 'hidden' : 'not done (see the warning line)'}`;
  });
const showAll = () =>
  step('Show all hidden', async () => {
    let n = 0;
    for (const id of hidden) if (await world.setVisible(id, true)) n += 1;
    hidden.clear();
    return `${n} shown`;
  });
const again = () =>
  step('Again by id', async () => {
    const n = need();
    if (n.entityOnly) return `${n.id}: an entity, not a node`;
    const again = await world.node(n.id);
    return again ? await describe(again) : `${n.id}: its sector is not loaded`;
  });
const timing = () =>
  step('20 picks', async () => {
    const ms = [];
    for (let i = 0; i < 20; i++) ms.push((await world.pick({ max, limit: 5, physics: false })).ms);
    ms.sort((a, b) => a - b);
    return `in the game: median ${ms[10].toFixed(2)} ms, worst ${ms[19].toFixed(2)} ms`;
  });

ui.window({
  title: 'World nodes test',
  anchor: 'left',
  x: 40,
  y: 60,
  width: 760,
  height: 880,
  closable: true,
  children: [
    state,
    ui.row(
      ui.button('Start', () => start(true)),
      ui.button('Start (sectors only)', () => start(false), { variant: 'ghost' }),
      ui.button('State', refresh, { variant: 'ghost' }),
    ),
    ui.heading('Pick (aim with the camera first, then F10)'),
    ui.slider('Reach (m)', (v) => (max = v), { min: 5, max: 200, step: 5, value: max }),
    ui.input({ placeholder: 'Only these kinds, comma separated (e.g. worldMeshNode, worldInstancedMeshNode)', onChange: (v) => (kinds = v), onSubmit: (v) => (kinds = v) }),
    ui.input({ placeholder: 'Leave out these kinds, comma separated (e.g. worldStaticDecalNode)', onChange: (v) => (exclude = v), onSubmit: (v) => (exclude = v) }),
    ui.toggle('Also nodes not streamed in', (on) => (all = on)),
    ui.toggle('Also stand-ins and helpers (LOD proxies, occluders, collision)', (on) => (helpers = on)),
    ui.row(
      ui.button('Pick', pick),
      ui.button('Choose the hit entity', chooseEntity, { variant: 'ghost' }),
      ui.button('Kinds', listKinds, { variant: 'ghost' }),
      ui.button('20 picks (timing)', timing, { variant: 'ghost' }),
    ),
    ui.row(...[1, 2, 3, 4, 5, 6].map((i) => ui.button(`Choose ${i}`, () => pickNth(i - 1), { variant: 'ghost' }))),
    ui.row(
      ui.button('Near (10 m)', near),
      ui.input({ placeholder: 'Look up: a node id, "#node_reference" or a hash (empty: the chosen node\'s id)', onChange: (v) => (lookupText = v), onSubmit: (v) => { lookupText = v; lookUp(); } }),
      ui.button('Look up', lookUp, { variant: 'ghost' }),
    ),
    target,
    ui.heading('The chosen node'),
    ui.row(
      ui.button('Outline', () => outline(true)),
      ui.button('See-through, filled', outlineRed, { variant: 'ghost' }),
      ui.button('Outline off', () => outline(false), { variant: 'ghost' }),
    ),
    ui.row(
      ui.button('Hide', hide),
      ui.button('Show all hidden', showAll, { variant: 'ghost' }),
      ui.button('Again by id', again, { variant: 'ghost' }),
    ),
    ui.heading('The world around another point (N2d)'),
    ui.row(
      ui.button('Stream 1 km ahead', streamAhead),
      ui.button('Nodes there', nodesThere, { variant: 'ghost' }),
      ui.button('Stream back to V', streamBack, { variant: 'ghost' }),
    ),
    ui.heading('A scene that removes the chosen nodes (N2b)'),
    ui.row(
      ui.button('Add to the scene', addToScene),
      ui.button('Load the scene', loadScene),
      ui.button('Unload the scene', unloadScene, { variant: 'ghost' }),
      ui.button('Empty the scene', clearScene, { variant: 'ghost' }),
    ),
    log,
  ],
});

say('World nodes test ready. Press Start, then load a save.');
