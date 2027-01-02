/**
 * Placing entities in the world: spawn one with components attached, move it,
 * remove it, and hear its lifecycle. Uses Codeware (1.14 or later) in the game,
 * through REDnode's own script part; without Codeware these calls reject and say so.
 *
 * @module
 */

import { api, invoke, type GameRef } from "./api.js";
import { game, type GameEvent } from "./game.js";
import { readScene, type Scene, type ScenePlan, type SceneRead } from "./scene.js";
import { writeWorkspot, writtenEntries, type WriteWorkspotOptions, type WrittenWorkspot } from "./workspot.js";
import { cleanError, transport } from "./transport.js";
import { tweakdb } from "./tweakdb.js";

/** An entity's ID, as the game API passes it: its 64-bit hash as a string. */
export interface EntityId {
  hash: string;
}

/** A position in the world, in metres. */
export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

/** A rotation as a quaternion, the game's own form. */
export interface WorldRotation {
  i: number;
  j: number;
  k: number;
  r: number;
}

/** What {@link world.spawn} places. */
export interface SpawnOptions {
  /** An entity template's depot path (`.ent`), or its hash. One of `template`, `record` and `mesh`. */
  template?: string;
  /** A TweakDB record, such as `"Character.Panam"`. One of `template`, `record` and `mesh`. */
  record?: string;
  /**
   * A mesh's depot path (`.mesh`): a prop with just that mesh, on a bare entity. One of
   * `template`, `record` and `mesh`; with `template`, the mesh is added to it.
   */
  mesh?: string;
  /** The mesh's own appearance, for `mesh`. Default `"default"`. */
  meshAppearance?: string;
  /** The mesh's size, for `mesh`. Default 1 on each axis. */
  scale?: WorldPoint;
  /** The appearance to use. */
  appearance?: string;
  /**
   * For a person: stand where placed (a hold command) and stay friendly to V. On by
   * default for a `Character.*` record; `false` leaves the game's own behaviour.
   */
  npc?: boolean | { hold?: boolean; friendly?: boolean };
  /** Keep it in the save: it comes back when that save loads (about 8 s after). Default `false`. */
  keep?: boolean;
  position: WorldPoint;
  /**
   * Put it on the ground (#59): a line is cast down from 0.6 m above `position` to 3 m below it
   * (over the `Static`, `Terrain`, `PlayerBlocker` and `Dynamic` collision, so floors baked by
   * EDGEbuilder count), and it is spawned where the line first meets something. With no ground
   * there, `position` is used as given. On by default for a person, since a person plays a
   * workspot from where they were spawned, so one spawned above the ground plays it in the air
   * (the idle alone hides it); off by default for everything else. `false` keeps `position`
   * exactly. {@link Spawned.position} says where it went. Since REDnode 0.71.0.
   */
  ground?: boolean;
  /** A quaternion; or use `yaw`. Default: facing north. */
  orientation?: WorldRotation;
  /** Turn around the vertical axis, in degrees, when `orientation` is not given. */
  yaw?: number;
  /** Components to attach while the entity assembles, made with `api.$new`. */
  components?: GameRef[];
  /**
   * A workspot the person carries (#39): a `.workspot` depot path, played with
   * {@link world.useWorkspot}. The game plays a workspot only in an entity that carries it, so it
   * is given at spawn; a person with one does not get the hold command unless `npc.hold` asks.
   */
  workspot?: string;
  /** More tags for the entity, for your own bookkeeping. */
  tags?: string[];
  /**
   * How long to wait for the entity to be in the world. Default 10 seconds. If it is not in
   * by then, it is removed and `world.spawn` throws: nothing was spawned.
   */
  timeoutMs?: number;
  /**
   * `false` resolves as soon as the entity is created, with `entity: null`, without waiting
   * for it to be in the world (far from V, or still streaming in). It is this package's spawn
   * all the same: {@link world.move}, {@link world.remove}, the respawn after an archive swap
   * and the clean-up when the package stops all work. {@link world.spawned} says when it is
   * in (`attached`), and so does `world.on("Entity/AfterAttach")`. A person is made to hold
   * their place and stay friendly once they attach. Default `true`.
   */
  wait?: boolean;
  /**
   * Ask the game to keep it spawned for the whole session, wherever V is, instead of only while
   * V is around (Codeware's `DynamicEntitySpec.alwaysSpawned`). For objects far from V, such as
   * around an editor camera; use it with `wait: false`. It then stays for the session until
   * removed, wherever V goes, so remove what you no longer show. Default `false`.
   */
  alwaysSpawned?: boolean;
  /**
   * Pins the entity with a label (#43): a title, or a {@link PinLabel}. The pin follows the
   * entity, is spawned again with it after an archive swap, and goes when it is removed.
   */
  label?: string | PinLabel;
}

/** A spawned entity. */
export interface Spawned {
  id: EntityId;
  /** The entity itself, or null if it is gone again. */
  entity: GameRef | null;
  /** Where it was spawned: `position`, or the ground under it ({@link SpawnOptions.ground}). Since REDnode 0.71.0. */
  position: WorldPoint;
}

/** Where {@link world.ray} met the world's collision. */
export interface RayHit {
  point: WorldPoint;
  /** Metres from `from`. */
  distance: number;
  /** The collision group that stopped it, such as `"Static"`. */
  group: string;
}

/** The entity events REDnode passes on. `Entity/Attached` is Codeware's old name for `Entity/AfterAttach`. */
export type EntityEventName = "Entity/Initialize" | "Entity/AfterAttach" | "Entity/Attached" | "Entity/Detach";

/** An entity near V, as {@link world.near} finds it. */
export interface NearEntity {
  entity: GameRef;
  id: EntityId;
  /** Its game class, such as `"NPCPuppet"` or `"VendingMachine"`. */
  type: string;
  /** Metres from V. */
  distance: number;
  /** Its current appearance name. */
  appearance: string;
  /** With `files` or `uses`: the path hashes of the files it uses ("0x..."). */
  files?: string[];
  /** With `uses`: which of those it uses. */
  matches?: string[];
}

/** Options for {@link world.near}. */
export interface NearOptions {
  /** Metres from V. Default 15. */
  radius?: number;
  /** Also read the files each entity uses. */
  files?: boolean;
  /** Only entities that use one of these files: depot paths or path hashes. */
  uses?: string[];
}

/** The files an entity uses, as {@link world.files} reads them. */
export interface EntityFiles {
  /** Its template's path hash, or null. */
  template: string | null;
  /** How many components it has. */
  components: number;
  /** The path hashes of its template and every resource its components name ("0x..."). */
  files: string[];
}

/** A bone's transform: translation, rotation quaternion (x, y, z, w) and scale. */
export interface BoneTransform {
  t: [number, number, number];
  r: [number, number, number, number];
  s: [number, number, number];
}

/** One bone of an animated component, as {@link world.bones} reads it. */
export interface Bone {
  /** Its index in the component's meta rig. */
  index: number;
  name: string;
  /** Its parent's name, or null for a root. */
  parent: string | null;
  /** Which of the animated object's rigs holds it (see {@link ComponentBones.rigs}); -1 when none does. */
  rig: number;
  /**
   * The live pose, relative to the entity's animated root, as the game holds it (the transforms
   * bone slots are placed by), with `space` "model" or "both".
   */
  model?: BoneTransform;
  /** The live pose relative to its parent, worked out from the two model transforms, with `space` "local" or "both". */
  local?: BoneTransform;
  /** Its own rig's bind pose relative to its parent (the rig's A-pose, else its reference pose), with `bind: true`. */
  bind?: BoneTransform;
}

/** One animated component's pose, as {@link world.bones} reads it. */
export interface ComponentBones {
  /** The component's name, such as "root" or "deformations". */
  name: string;
  /** Its rig's path hash ("0x..."). */
  rig: string;
  /** Why it could not be read; the other fields are then missing. */
  error?: string;
  /**
   * The components of one entity share one animated object (a person's root, face_rig and
   * deformations do): the object is read once, and the others name the component that read it.
   */
  sameAs?: string;
  /** Where its animated object came from: the component's own cache, or the game's lookup. */
  object?: "cache" | "lookup";
  /**
   * The animated object's level of detail: its camera distance level, the last level and its
   * distance from the camera. Read at the SDK's offsets for the object, unverified on 2.5.
   */
  lod?: { level: number; last: number; distance: number };
  /**
   * The animated object's rigs, in order (a person's body, face and deformation rigs): how many
   * bones each holds and its depot path hash ("0x...", null if REDnode could not check it is a rig).
   */
  rigs?: { bones: number; path: string | null }[];
  /** How many bones its meta rig has: every rig's bones together. */
  count?: number;
  bones?: Bone[];
}

/** What {@link world.bones} answers. */
export interface BonesRead {
  components: ComponentBones[];
  /** How long the read took on the game thread, in milliseconds. */
  ms: number;
  /**
   * The memory checks of the read (REDnode 0.107.0 or later): how many asked Windows
   * (`queries`, with their time in `ms`) and how many a region checked in the last second
   * answered (`cached`). For finding where a slow read's time goes.
   */
  checks?: { queries: number; cached: number; ms: number };
  /** When the read was answered (Date.now()). */
  at: number;
}

/** Options for {@link world.bones}. */
export interface BonesOptions {
  /** Only these animated components, by name. Default: every one the entity has. */
  components?: string[];
  /** Only these bones, by name. Default: every bone. */
  bones?: string[];
  /** "local" (the default), "model", or "both". */
  space?: "local" | "model" | "both";
  /** Also each bone's bind pose from its own rig. */
  bind?: boolean;
}

/**
 * A node of the world (#24): something a sector placed, a building, a piece of street
 * furniture, a decal, a light, as the world node registry recorded it when its sector loaded.
 * Experimental (S24, the spike): the layouts it reads are RED Hot Tools' for game 2.31, checked
 * at run time on 2.5.
 */
export interface WorldNode {
  /** `"0x<sector path hash>:<instance index>"`: the same each time its sector loads. */
  id: string;
  /** The node's class, such as `"worldInstancedMeshNode"` or `"worldStaticDecalNode"`. */
  kind: string;
  /** Its live instance's class, or null when it is not streamed in. */
  instanceKind: string | null;
  /** The sector's path hash ("0x..."); REDbridge names it from its hash. */
  sector: string;
  /** Its place among the sector's node instances, and how many there are. */
  instance: number;
  instanceCount: number;
  /** The node's index in the sector's node list, and how many nodes the sector has. */
  index: number;
  nodeCount: number;
  /** Its global node id ("0x..."), when it has one. */
  nodeId: string | null;
  proxyId: string | null;
  /** The setup's 16 flag bits after its node index (raw; RED Hot Tools' interior flag is 0x40 there on 2.31, unverified on 2.5). */
  flags: number;
  position: [number, number, number];
  /** A quaternion: i, j, k, r. */
  orientation: [number, number, number, number];
  scale: [number, number, number];
  /** Its box in the world. */
  bounds: { min: [number, number, number]; max: [number, number, number] };
  /**
   * `"mesh"`: from its mesh's box; `"scale"`: a decal's unit box scaled as it is (unverified);
   * `"place"`: a 1 m box at its place (no live instance, or no mesh). In `"fit"` order, mesh
   * boxes come before the others.
   */
  boundsFrom: "mesh" | "scale" | "place";
  /** The resource it shows (a mesh, a material...), as a path hash, or null. */
  resource: string | null;
  /** Its mesh appearance, when it has one. */
  appearance: string | null;
  /** Streamed in now (it has a live instance). */
  streamed: boolean;
  attached: boolean | null;
  visible: boolean | null;
  /** Hidden for the session by {@link world.setVisible}. */
  hidden: boolean;
  /** For {@link world.pick}: metres along the ray to where it enters the node's box. */
  distance?: number;
  /** For {@link world.pick} with a physics hit: whether the node's box holds that point. */
  holdsHit?: boolean;
  /** For {@link world.pick}: its box's volume in cubic metres. */
  volume?: number;
  /** For an entity or device node: its entity's id (`world.entity` reaches it). */
  entity?: string;
  /**
   * For an entity node (a door, a device): whether its working entity is in the world now. A node
   * hidden across a save load could come back as its proxy alone (#52); REDnode 0.97.0 hides such a
   * node again only once its entity has come in. Since REDnode 0.97.0.
   */
  entityInWorld?: boolean;
  /**
   * For {@link world.pick}: this node is what the collision line hit (its own collision, or its
   * entity's), so it comes first. Since REDnode 0.93.0.
   */
  fromHit?: boolean;
}

/** What the collision line of {@link world.pick} hit, from the game's physics. Since REDnode 0.93.0. */
export interface PickHitObject {
  /**
   * `"entity"`: an entity (a door, a person, a car); `"node"`: a node instance the registry knows;
   * `"collision"`: a sector's cooked collision, which holds the collision of many static objects (a
   * street lamp's, a bench's), so the object itself is found by its box: the first hits are the
   * smallest boxes holding the hit point; `"other"`: none of these.
   */
  kind: "entity" | "node" | "collision" | "other";
  /** The hit object's class, such as `"gameObject"` or `"worldStaticMeshNodeInstance"`. */
  class: string;
  /** The registry's node for it, when known: the node itself, the entity node an entity comes from, or the collision node. */
  node: string | null;
  /** The entity's id hash, for an entity: {@link world.highlight} and {@link world.setVisible} take it as `{ hash }`. */
  entity: string | null;
}

/** Options for {@link world.nodes}. Since REDnode 0.95.0. */
export interface NodesOptions {
  /** The point to look around. Default: the camera. */
  at?: WorldPoint;
  /** How far from the point a node's box may be, in metres. Default 30, at most 1000. */
  radius?: number;
  /** How many to answer, nearest first. Default 50. */
  limit?: number;
  /** Only these node classes. */
  kinds?: string[];
  /** Leave these node classes out. */
  exclude?: string[];
  /** Also nodes not streamed in now. Default `false`. */
  all?: boolean;
  /** Also stand-ins and invisible helpers (LOD proxies, collision, occluders). Default `false`. */
  helpers?: boolean;
}

/** What {@link world.nodes} answers. */
export interface NodesResult {
  /** The nodes, nearest first, each with `distance`: metres from the point to its box. */
  nodes: WorldNode[];
  /** How many were within the radius, before `limit`. */
  found: number;
  /** The point looked around. */
  at: [number, number, number];
  /** How many nodes near the point were looked at, how long it took in the game, and how long of that it waited for the registry. */
  looked: number;
  ms: number;
  waitMs: number;
}

/** One node class the registry has recorded, for {@link world.nodeKinds}. */
export interface NodeKind {
  /** The node class, such as `"worldInstancedMeshNode"`: what {@link PickOptions.kinds} and `exclude` take. */
  kind: string;
  /** How many nodes of it the registry knows. */
  count: number;
  /** How many of them are streamed in now. */
  streamed: number;
}

/** Options for {@link world.pick}. */
/** A place found by {@link world.place}. */
export interface Place {
  /** Where it is. A map pin's place is on the floor. */
  position: WorldPoint;
  /** Its facing in degrees (0 facing +Y), when the game gave it; null from a map pin. */
  yaw: number | null;
  /** Whether its node is streamed in, so the game itself gave the place. */
  loaded: boolean;
  /** Where the place came from: the running game, or the world's cooked map pins. */
  from: "game" | "map pins";
  /** Its world node's global hash, as a string, when known (a point of interest names one). */
  node?: string | null;
  /** The journal path's hash, as the game's journal gives it, for a place from a map pin. */
  journalHash?: number;
}

export interface PickOptions {
  /** Where the ray starts. Default: the camera. */
  from?: WorldPoint;
  /** Which way it goes. Default: where the camera looks. */
  dir?: WorldPoint;
  /** How far, in metres. Default 50. */
  max?: number;
  /** How many hits to answer, nearest first. Default 20. */
  limit?: number;
  /** Only these node classes, such as `["worldMeshNode", "worldInstancedMeshNode"]`. */
  kinds?: string[];
  /**
   * Leave these node classes out, such as `["worldStaticDecalNode"]` to pick through decals.
   * {@link world.nodeKinds} lists the classes the registry has seen. Since REDnode 0.93.0.
   */
  exclude?: string[];
  /** Also nodes not streamed in now. Default `false`. */
  all?: boolean;
  /** Also cast against the static collision, so each hit says whether its box holds that point. Default `true`. */
  physics?: boolean;
  /**
   * The collision groups the physics line is cast over; the nearest hit across them wins, and
   * `physicsHit.group` names it. Default `["Static", "Dynamic", "Vehicle", "AI", "Ragdoll"]`
   * (`["Static"]` before REDnode 0.93.0): props and objects baked by EDGEbuilder are in
   * `"Dynamic"`, cars in `"Vehicle"`, people in `"AI"` and `"Ragdoll"`, which a `"Static"` line
   * passes through. Only the game's own group names are taken
   * (`Static`, `Dynamic`, `Terrain`, `PlayerBlocker`, `Vehicle`, `Water` and the rest; another is refused
   * with the list). Each group costs one more ray cast; at most 8. Since REDnode 0.71.0.
   *
   * @example
   * ```ts
   * const { hits, physicsHit } = await world.pick({ groups: ["Static", "Terrain", "PlayerBlocker", "Dynamic"] });
   * console.log(physicsHit?.group, hits.find((h) => h.holdsHit)?.kind);
   * ```
   */
  groups?: string[];
  /**
   * `"fit"` (the default): with a collision hit, the nodes whose box holds the hit point first,
   * the smallest box first (what was aimed at, rather than the road or terrain piece the ray
   * starts inside), then the rest by distance. `"nearest"`: by distance only.
   */
  order?: "fit" | "nearest";
  /**
   * Also stand-ins and invisible helpers: distant LOD proxies (terrain, roads, prefabs,
   * entities), occluders, collision, smart objects, GI spaces and shapes. Default `false`.
   */
  helpers?: boolean;
}

/** What {@link world.pick} answers. */
export interface PickResult {
  /** Every node whose box the ray crosses, nearest first. */
  hits: WorldNode[];
  /** How many crossed it, before `limit`. */
  found: number;
  /** How long the pick waited for the registry, in ms (it is busy while sectors stream in). Since REDnode 0.95.0. */
  waitMs?: number;
  /**
   * Where the collision cast hit, or null; `group` is the collision group that stopped it, and
   * `object` what it hit (since REDnode 0.93.0), or null when the game names nothing.
   */
  physicsHit: { point: [number, number, number]; distance: number; group: string; object: PickHitObject | null } | null;
  /** How many nodes near the ray were looked at, and how long it took in the game. */
  looked: number;
  ms: number;
}

/** What {@link world.nodeRegistry} answers. */
export interface NodeRegistryState {
  /** The hooks attached. */
  attached: string[];
  /** The node buffer's layout the first sectors matched, or null before one did. */
  layout: string | null;
  /** Sectors recorded, and those whose buffer did not check out. */
  sectors: number;
  badSectors: number;
  /** Node setups recorded, and how many have a live instance now. */
  setups: number;
  instances: number;
  /** Nodes hidden for the session. */
  hidden: number;
  /** Reads refused by a memory check (a pointer that did not lead to readable memory). */
  refused: number;
  /** Time spent recording sectors so far, in milliseconds. */
  sectorMs: number;
  /** Sectors unloaded, and the time spent forgetting them. */
  forgotten: number;
  forgetMs: number;
  canHide: boolean;
  canHighlight: boolean;
}

/** How {@link world.highlight} outlines a node. Indices are the game's highlight colours. */
export interface NodeHighlight {
  /** The outline's colour index. Default 1. */
  outline?: number;
  /** The fill's colour index, at least 1 (0 clears the highlight on 2.5). Default 1. */
  fill?: number;
  /** Seen through walls. Default `false`. */
  seeThrough?: boolean;
  /** Default 1. */
  opacity?: number;
}

/** Options for {@link world.useWorkspot}. */
export interface UseWorkspotOptions {
  /**
   * A `.workspot` depot path. When the person carries another one (or none), REDnode spawns them
   * again in the same place carrying this one, and answers the new id ({@link world.onRespawn}
   * hears it too).
   */
  workspot?: string;
  /** `"here"` (the default): where the person stands. `"workspot"`: at the workspot's own place. */
  at?: "here" | "workspot";
  /**
   * An entry to jump to once the workspot has started: a name from {@link world.writeWorkspot}, an
   * animation's name, or an entry id. The jump is instant, blended by the game.
   */
  entry?: string | number;
  /** How long to wait for the person to be in the workspot, in milliseconds. Default 2000. */
  waitMs?: number;
  /**
   * For V only (`"player"`): whether V's first person camera follows the animation (the game's
   * `allowCameraMov`). Default true.
   */
  camera?: boolean;
  /**
   * For V only (`"player"`), experimental: the scene tier V is put in while the workspot plays,
   * as a quest scene does, so the player cannot walk V out of it. 2 is staged gameplay (V walks
   * slowly), 3 limited gameplay, 4 a first person cinematic, 5 a cinematic. Given back to full
   * gameplay (1) when the workspot ends, at {@link world.stopWorkspot} and when the package stops.
   * Unverified until #47's test: which tier keeps V still and what each does to the camera.
   * A raised tier takes V's first person view from the clip's camera (#70): to keep V from
   * fighting at tier 1, use `restrictions` and `blockAim` instead.
   */
  tier?: 2 | 3 | 4 | 5;
  /**
   * For V only (`"player"`, #70): the game's restriction status effects kept on V while the
   * workspot plays, such as `"GameplayRestriction.NoCombat"` (no drawing, swapping or firing a
   * weapon, no quickhacks, no grenades) or `"GameplayRestriction.NoMovement"`. Applied as not
   * saved, so a save made during the hold does not keep them, and lifted however the
   * workspot ends: {@link world.stopWorkspot}, the workspot's own end, a load, the package's
   * stop. One stack each, so a quest's own restriction of the same kind stays. A record that is
   * not a status effect is refused.
   */
  restrictions?: string[];
  /**
   * For V only (`"player"`, #70): V cannot aim (or zoom with aiming) while the workspot plays,
   * which no restriction blocks: aiming with an item in V's right hand, such as a phone a clip
   * holds, would take it out of V's hand. Held through the game's own aim block
   * (`BlockAimingTillTimeStamp` in V's state machine) and lifted as `restrictions` are.
   * Experimental.
   */
  blockAim?: boolean;
}

/** What {@link world.useWorkspot} answers. */
export interface WorkspotResult {
  /** The person's id: a new one when REDnode spawned them again for another workspot. For V, V's own id. */
  id: EntityId;
  /** In the workspot within `waitMs`. */
  started: boolean;
  /** Why not, when it did not start. */
  why?: string;
  /** For V: the device at V's feet that carries the workspot (V has no workspot component). */
  device?: EntityId;
  /** For V: the restrictions held on V and whether aiming is blocked (#70). */
  held?: { restrictions: string[]; blockAim: boolean };
}

/** What {@link world.jumpWorkspot} takes. */
export interface JumpWorkspotOptions {
  /** Go at once (the default), or with `false` wait for the clip playing to reach its end. */
  instant?: boolean;
  /**
   * Start this many seconds into the clip (#68) instead of at its beginning. The clip's own time
   * runs from there from the moment of the jump, under the blend. Experimental; game 2.51.
   */
  at?: number;
  /**
   * Hold the person on that moment (#68): a pose taken from a clip. {@link world.pauseWorkspot}
   * with `false` lets them go on from it. Experimental; game 2.51.
   */
  pause?: boolean;
}

/** What {@link world.stopWorkspot} takes. */
export interface StopWorkspotOptions {
  /** Leave at once (the default); `false` lets the game stop it its own way. */
  fast?: boolean;
  /**
   * For V only (`"player"`, #70): let the clip V plays now finish, then let V go from its last
   * pose. REDnode knows the clip from the last {@link world.jumpWorkspot} to a clip by name (or the
   * workspot's first clip) and reads its length from V's animation controller; when it cannot,
   * the call throws rather than stop early. A clip of a written workspot that loops is stopped at
   * the end of the loop V is in; a clip jumped to by its animation name is taken to play once.
   * Experimental.
   */
  atEnd?: boolean;
  /**
   * For V only (`"player"`, #84): the game's own stop at once, without trying the fast exit first.
   * The fast exit does not take V out of a written workspot's looping clip, so the default tries it
   * for 300 ms, then stops V the game's way (about 0.7 s in all, unverified); `now` skips the try.
   * From REDnode 0.107.5.
   */
  now?: boolean;
}

/** A person's workspot state, as {@link world.workspotState} reads it from the game's workspot system. */
export interface WorkspotState {
  inWorkspot: boolean;
  /** The workspot the person carries (for V, the one REDnode put V in), or null. */
  workspot: string | null;
  /** For V: the scene tier V's state machine is in (1 is full gameplay). */
  tier?: number;
  isActive: boolean;
  entering: boolean;
  exiting: boolean;
  playingSyncAnim: boolean;
  inReaction: boolean;
  inMotion: boolean;
}

/** The weather, as {@link world.weather} reads it (#46). */
export interface WeatherState {
  /** The weather state now, such as `"24h_weather_rain"`, or null when unknown. */
  state: string | null;
  /** True while something holds the weather: the game's own weather cycle waits until a reset. */
  held: boolean;
  /** Who set the weather last: a quest's name, `"REDnode"`, or the game's own cycle (`"RuntimeSystemWeather"`). */
  source: string | null;
  /** The package holding the weather through REDnode, when it is one. */
  by?: string | null;
  /** The priority it was set with, 0 to 7. */
  priority: number;
  /** Every weather state this world has, such as `"24h_weather_sunny"`, in the game's order. */
  states: string[];
}

/** Options for {@link world.setWeather}. */
export interface SetWeatherOptions {
  /** Seconds the change takes. Default 5, as a quest's weather node. */
  blend?: number;
  /** 0 to 7, passed as a quest passes it. Default 0, as the game's own cycle. */
  priority?: number;
}

/** What {@link world.setWeather} answers. */
export interface SetWeatherResult {
  /** True when the weather is now this state and held. */
  applied: boolean;
  /** False when it already was this state from REDnode. */
  changed: boolean;
  state: string;
  /** The state before. */
  was: string | null;
  held: boolean;
}

/** One of this package's spawns, as {@link world.spawned} lists them. */
/** One segment of {@link world.drawLines}: from one point in the world to another. */
export interface LineSegment {
  from: WorldPoint;
  to: WorldPoint;
}

/** How {@link world.drawLines} and {@link world.drawBox} draw. */
export interface LineOptions {
  /** `#rrggbb`. The HUD's cyan by default. */
  color?: string;
  /** In screen pixels at 1080p, 1 to 16. Default 2. */
  width?: number;
}

/**
 * How a pin looks (#43). Every field is optional; a pin starts from the HUD style, then from
 * the style {@link world.pinStyle} set for all of this package's pins, then its own.
 */
export interface PinStyle {
  /** The label's border and title, the post and the edge arrow, as `#rrggbb`. The HUD's cyan by default. */
  color?: string;
  /** The label's font family, such as `"Rajdhani"` (the default) or `"Segoe UI"`. */
  font?: string;
  /** The title's size in pixels at full size, 10 to 48. Default 18. */
  titleSize?: number;
  /** The text line's size in pixels at full size, 8 to 36. Default 14; the distance is a pixel smaller. */
  textSize?: number;
  /** The post's height in metres; the label sits on top of it. Default 3. */
  pinHeight?: number;
  /**
   * How the pin's size follows distance, and what a wall between does:
   *
   * - `"fit"` (default): full size up to 15 m, then shrinks with distance down to
   *   `minScreenSize`, and stays. Behind a wall it is still drawn, dimmed.
   * - `"world"`: a real size, shrinking with distance, too small to see from far away.
   *   Hidden behind a wall.
   * - `"screen"`: the same size on screen at any distance, seen through walls.
   */
  scale?: "fit" | "world" | "screen";
  /** For `"fit"`: the smallest it gets, from 0.1 to 1 of its full size. Default 0.45. */
  minScreenSize?: number;
}

/**
 * What {@link world.surface} takes (#67, experimental): a rectangle held in an entity's own frame,
 * such as the screen of the phone in V's hand, on which a window of this package is drawn.
 */
export interface SurfaceOptions {
  /** The window to draw: a `ui.window`'s `id` in a Node mod. Leave it out for an overlay app's page. */
  window?: string;
  /** The entity whose frame holds the rectangle, such as the item in one of V's slots. */
  entity: EntityId | string;
  /** The rectangle's centre in the entity's frame, metres. Defaults to the entity's origin. */
  offset?: [number, number, number];
  /**
   * The rectangle's turn in the entity's frame, degrees: yaw about +Z, then pitch about +X, then
   * roll about +Y. Unturned, the picture faces the entity's -Y with its top towards +Z.
   */
  euler?: [number, number, number];
  /** The same turn as a quaternion (i, j, k, r), in place of `euler`. */
  rotation?: [number, number, number, number];
  /** Width and height, metres. Defaults to 0.07 by 0.14, about a phone's screen. */
  size?: [number, number];
  /**
   * A field of view of its own, degrees, in place of the camera's. The first-person view may draw
   * V's arms and what V holds with a field of view of its own (unverified; the spike measures it).
   */
  fov?: number;
  /** Also draw the window where it is on the screen. Off: only on the surface. */
  flat?: boolean;
  /**
   * The mouse on the drawn face reaches the window (#78): while the overlay takes the mouse (F10,
   * or `ui.takeMouse`), a click, the wheel or a move over the face goes to the window at the
   * matching point of its picture, and a press held there keeps going to it (a drag) until let go.
   * The window's flat place takes no input then, unless `flat` draws it there too. A face turned
   * away or out of view takes none, and a window drawn flat over the face is in front of it.
   * Off by default: input stays with the window where it is on the screen. From REDnode 0.104.0.
   */
  input?: boolean;
  /**
   * Experimental: moves the face along the entity's last movement by this many frames, from -1
   * (a frame behind) to 3. REDnode reads the entity's place once a frame, which may be a frame
   * behind the one drawn while it moves (a phone taken out of a pocket); 1 makes up one frame.
   * 0 by default. From REDnode 0.107.3; which value matches is unverified.
   */
  lead?: number;
}

/** What {@link world.pin} takes (#43). */
export interface PinOptions {
  /**
   * Where the post stands: a place in world metres (its foot), or an entity's id, which the pin
   * follows wherever it goes (its foot at the entity's position). With an entity id, `x`, `y`
   * and `z` beside `hash` are where it is drawn until REDnode finds the entity.
   */
  at: WorldPoint | EntityId | (EntityId & WorldPoint);
  /** The label's first line, up to 80 characters. */
  title: string;
  /** An optional second line, up to 160 characters. */
  text?: string;
  /** How it looks: colour, font, sizes, the post's height and its scale. */
  style?: PinStyle;
  /**
   * The pin's id in a `.pins.json` file, up to 40 characters (#50): {@link world.pinSet}'s
   * `save` writes it, and makes one for a pin without it. A scene names a pin by it, since the
   * title may change.
   */
  key?: string;
  /** The way the pin faces, in degrees (0 faces +Y, as {@link world.spawn}'s `yaw`). Saved with the pin; nothing is drawn for it. */
  yaw?: number;
  /** WP1's name for `style.color`, still read. */
  color?: string;
  /** WP1's name for `style.pinHeight`, still read. */
  height?: number;
}

/** A pin, as {@link world.pins} lists it. */
export interface PinEntry {
  id: number;
  /** The package that dropped it. */
  owner: string | null;
  /** Where it is: its own place, or where the entity it follows was last seen. Null for an entity not found yet. */
  at: WorldPoint | null;
  /** The entity it follows, or null. */
  entity: EntityId | null;
  title: string;
  text: string;
  /** Its whole style, with every default filled in. */
  style: Required<Omit<PinStyle, "font">> & { font: string | null };
  /** `style.color`, as WP1 listed it. */
  color: string;
  /** `style.pinHeight`, as WP1 listed it. */
  height: number;
  /** Metres from the camera, or null before REDnode has read the camera. */
  distance: number | null;
  /** The set it was loaded in with {@link world.pinSet}, or null. */
  set: string | null;
  /** Hidden with its set ({@link world.pinSet}'s `show`). */
  hidden: boolean;
  /** Its id in a `.pins.json` file, when it came from one or was saved to one (#50). */
  key?: string;
  /** The way it faces, in degrees, when it has one: Drop a pin here saves V's facing (#50). */
  yaw?: number;
}

/** Where {@link world.goTo} put V. */
export interface GoToResult {
  x: number;
  y: number;
  z: number;
  /** The way V faces, in degrees (0 faces +Y). */
  yaw: number;
}

/** What {@link world.pinSet}'s `save` wrote. */
export interface PinSetSaved {
  /** The file's full path. */
  file: string;
  /** The set's name in the file. */
  name: string;
  count: number;
}

/** What {@link world.pinSet}'s `load` added. */
export interface PinSetLoaded {
  /** The set's name: the one given, or the file's own. */
  name: string;
  /** The new pins' ids, in the file's order. */
  ids: number[];
  file: string;
}

/** A label for what {@link world.spawn} or {@link world.load} spawns: a pin that goes with the entity. */
export interface PinLabel {
  title: string;
  text?: string;
  style?: PinStyle;
}

export interface SpawnedEntry {
  id: EntityId;
  options: SpawnOptions;
  /** True while the entity is in the world (it attached, and has not detached since). */
  attached: boolean;
  /** The scene it belongs to, when {@link world.load} spawned it. */
  scene?: string;
  /** The id of its label's pin, with `label`. */
  pin?: number;
}

/** What {@link world.load} did. */
export interface LoadResult {
  name: string;
  /** Each scene object spawned, by its id in the scene. */
  spawned: { object: string; id: EntityId }[];
  /** Objects not spawned, and why. */
  skipped: { object: string; why: string }[];
  notes: string[];
  /**
   * The scene's `remove` world edits (format 3) hidden now: their nodes are streamed in and the
   * world node registry hid them. Since REDnode 0.94.0.
   */
  removed: number;
  /**
   * Removals whose node is not streamed in now (its sector is not loaded, or loaded before the
   * registry started): each is hidden when its sector loads. Since REDnode 0.94.0.
   */
  pending: number;
  ms: number;
}

const NEEDS_CODEWARE = "needs Codeware 1.14 or later in the game (REDnode's world support compiles only with it)";

// Calls REDnode's script part; a missing class means Codeware is not installed.
async function script(fn: string, ...args: unknown[]): Promise<unknown> {
  try {
    return await api.$static("REDnodeWorld", fn, ...args);
  } catch (err) {
    const message = (err as Error).message;
    if (/no game class "REDnodeWorld"|has no static function/.test(message)) throw new Error(`world.${fn.toLowerCase()} ${NEEDS_CODEWARE}`);
    throw err;
  }
}

const vector = (p: WorldPoint) => ({ X: p.x, Y: p.y, Z: p.z, W: 1 });
function rotation(o?: WorldRotation, yaw?: number): WorldRotation {
  if (o) return o;
  const half = (((yaw ?? 0) * Math.PI) / 180) / 2;
  return { i: 0, j: 0, k: Math.sin(half), r: Math.cos(half) };
}
const idOf = (id: EntityId | string) => (typeof id === "string" ? { hash: id } : { hash: String(id.hash) });

// A spawn's label as a pin on the entity, drawn at its spawn place until REDnode finds it.
async function pinSpawn(id: EntityId, options: SpawnOptions): Promise<number | undefined> {
  if (!options.label) return undefined;
  const label: PinLabel = typeof options.label === "string" ? { title: options.label } : options.label;
  return world.pin({ at: { hash: id.hash, ...options.position }, title: label.title, text: label.text, style: label.style });
}

// A bare entity with no components or appearances, for a mesh on its own (W1's World test).
// The workspot component a person carries (#39), named so useWorkspot finds it.
const WORKSPOT_COMPONENT = "rednode_workspot";
const BARE_TEMPLATE = "base\\gameplay\\loot\\containers\\common_suitcases\\appearances\\suitcase_small_placeholder.ent";
// How long a person holds their place, in seconds (H2c-a used an hour; unverified beyond it).
const HOLD_SECONDS = 86400;

// This package's spawns, by id hash: what they were spawned with, so a swap can spawn them
// again (the host sends "world-refresh" with the ones that use a swapped file).
const mine = new Map<string, SpawnedEntry>();
const scenes = new Map<string, string[]>(); // scene name -> id hashes
const sceneHidden = new Map<string, string[]>(); // scene name -> the registry's node ids its removals hid (N2b)
const respawnHandlers = new Set<(before: EntityId, after: EntityId) => void>();
// A swap's respawn under way, by the old id; and what each was respawned as, for a short while.
// A package that removes the old id itself (to spawn its own, as EDGEfab's Shadow Box does on
// show) would otherwise leave the respawned copy standing beside its own (EDGEweb, 2026-12-30).
const respawning = new Map<string, { cancelled: boolean }>();
const replacedBy = new Map<string, { after: EntityId; at: number }>();
const REPLACED_KEEP_MS = 10000;
const unsettled = new Set<string>(); // people spawned with wait: false, settled once they attach
let listening = false;

function listen(): void {
  if (listening) return;
  listening = true;
  // Whether each spawn is in the world, for spawned() and for people spawned with wait: false.
  game.on<GameEvent>("Entity/AfterAttach", (e) => {
    const entry = e.entityId ? mine.get(String(e.entityId)) : undefined;
    if (!entry) return;
    entry.attached = true;
    if (unsettled.delete(entry.id.hash)) settleLater(entry);
  });
  game.on<GameEvent>("Entity/Detach", (e) => {
    const entry = e.entityId ? mine.get(String(e.entityId)) : undefined;
    if (entry) entry.attached = false;
  });
  transport().listen((m) => {
    if (m.event !== "world-refresh" || !Array.isArray(m.entities)) return;
    for (const hash of m.entities as string[]) {
      const entry = mine.get(String(hash));
      if (entry) respawn(entry).catch(() => {});
    }
  });
}

// Where an entity is now, read in the game: moved by world.move, physics or a script.
async function placeOf(id: EntityId): Promise<{ position: WorldPoint; orientation: WorldRotation } | null> {
  const entity = (await world.entity(id).catch(() => null)) as Record<string, () => Promise<unknown>> | null;
  if (!entity) return null;
  const p = (await entity.GetWorldPosition().catch(() => null)) as { X?: number; Y?: number; Z?: number } | null;
  const o = (await entity.GetWorldOrientation().catch(() => null)) as Partial<WorldRotation> | null;
  const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (!p || !o || ![p.X, p.Y, p.Z, o.i, o.j, o.k, o.r].every(ok)) return null;
  return { position: { x: p.X!, y: p.Y!, z: p.Z! }, orientation: { i: o.i!, j: o.j!, k: o.k!, r: o.r! } };
}

// Removes the entity and spawns it again with the same options, where it is now (#27):
// it loads its files anew.
async function respawn(entry: SpawnedEntry, changes: Partial<SpawnOptions> = {}): Promise<EntityId> {
  const old = entry.id.hash;
  const state = { cancelled: false };
  respawning.set(old, state);
  try {
    const place = await placeOf(entry.id);
    const options: SpawnOptions = { ...(place ? { ...entry.options, ...place, yaw: undefined } : entry.options), ...changes };
    await removeSpawn(entry.id).catch(() => false);
    const { id } = await world.spawn(options);
    if (state.cancelled) {
      // The package removed the old one meanwhile: it is not wanted again.
      await removeSpawn(id).catch(() => false);
      return id;
    }
    const after = mine.get(id.hash);
    if (after && entry.scene) {
      after.scene = entry.scene;
      const list = scenes.get(entry.scene);
      if (list) list.splice(list.indexOf(old), 1, id.hash);
    }
    for (const h of respawnHandlers) h(entry.id, id);
    // Noted after the handlers, so one that removes the old id to tidy up keeps the new one.
    replacedBy.set(old, { after: id, at: Date.now() });
    for (const [k, v] of replacedBy) if (Date.now() - v.at > REPLACED_KEEP_MS) replacedBy.delete(k);
    return id;
  } finally {
    respawning.delete(old);
  }
}

// Removes one of this package's spawns (its pin, its notes, the entity).
async function removeSpawn(id: EntityId | string): Promise<boolean> {
  const hash = idOf(id).hash;
  const pin = mine.get(hash)?.pin;
  if (pin !== undefined) await world.unpin(pin).catch(() => false);
  mine.delete(hash);
  unsettled.delete(hash);
  lastJump.delete(hash);
  return (await script("Delete", idOf(id))) === true;
}

// #59: the collision a spawn's ground line looks for, and how far up and down it looks.
const GROUND_GROUPS = ["Static", "Terrain", "PlayerBlocker", "Dynamic"];
const GROUND_ABOVE = 0.6;
const GROUND_BELOW = 3;

async function groundUnder(p: WorldPoint): Promise<WorldPoint | null> {
  const hit = await world
    .ray({ x: p.x, y: p.y, z: p.z + GROUND_ABOVE }, { x: p.x, y: p.y, z: p.z - GROUND_BELOW }, { groups: GROUND_GROUPS })
    .catch(() => null);
  return hit ? { x: p.x, y: p.y, z: hit.point.z } : null;
}

function isPerson(options: SpawnOptions): boolean {
  if (options.npc === false) return false;
  return !!options.npc || (options.record ?? "").startsWith("Character.");
}

// Each person REDnode spawns carries a tag of its own (2026-12-12, #69), kept across respawns in its
// options: a scene finds a person in the world by a tag, and world.speak's scenes find them by this one.
const PERSON_TAG = "rednode_p_";
function withPersonTag(options: SpawnOptions): SpawnOptions {
  if (!isPerson(options) || (options.tags ?? []).some((t) => t.startsWith(PERSON_TAG))) return options;
  const token = Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, "0")).join("");
  return { ...options, tags: [...(options.tags ?? []), `${PERSON_TAG}${token}`] };
}

/** The tag of its own a person spawned by this package carries, or undefined. @internal */
export function personTagOf(id: EntityId | string): string | undefined {
  return mine.get(idOf(id).hash)?.options.tags?.find((t) => t.startsWith(PERSON_TAG));
}

// Stand still and stay friendly to V: the calls H2c-a tried (AIHoldPositionCommand through
// the AI controller, AIA_Friendly through the attitude agents).
async function settlePerson(entity: GameRef, options: SpawnOptions): Promise<void> {
  const want = typeof options.npc === "object" ? options.npc : {};
  const e = entity as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  if (want.hold === true || (want.hold !== false && !options.workspot)) {
    const ai = (await e.GetAIControllerComponent().catch(() => null)) as Record<string, (...a: unknown[]) => Promise<unknown>> | null;
    if (ai) await ai.SendCommand(await api.$new("AIHoldPositionCommand", { duration: HOLD_SECONDS })).catch(() => {});
  }
  if (want.friendly !== false) {
    const agent = (await e.GetAttitudeAgent().catch(() => null)) as Record<string, (...a: unknown[]) => Promise<unknown>> | null;
    const player = (await api.$call("GetPlayer", game.instance).catch(() => null)) as Record<string, (...a: unknown[]) => Promise<unknown>> | null;
    const vAgent = player ? await player.GetAttitudeAgent().catch(() => null) : null;
    if (agent && vAgent) await agent.SetAttitudeTowards(vAgent, "AIA_Friendly").catch(() => {});
  }
}

// A person spawned with wait: false, once in the world: hold and stay friendly, as spawn does.
function settleLater(entry: SpawnedEntry): void {
  world
    .entity(entry.id)
    .then((entity) => (entity ? settlePerson(entity, entry.options) : undefined))
    .catch(() => {});
}

// ---- #47: V in a workspot --------------------------------------------------------------
// V has no workspot component, so a bare device at V's feet, facing V's way, carries the
// workspot and the game plays it on V (PlayInDeviceSimple(device, V)), as the game's own
// devices do: way A of #47's spike, which played the game's player workspots on V.

const PLAYER = "player";
// A bare gameObject with no components (base\spawner\empty_entity.ent is not in game 2.5).
const DEVICE_TEMPLATE = "base\\quest\\minor_quests\\mq061\\entities\\mq061_empty_entity.ent";
const TIER_NAMES = ["Undefined", "Tier1_FullGameplay", "Tier2_StagedGameplay", "Tier3_LimitedGameplay", "Tier4_FPPCinematic", "Tier5_Cinematic"];
const ACTING_CHECK_MS = 1000;

interface PlayerActing {
  device: EntityId;
  workspot: string;
  tier: number | null;
  timer: ReturnType<typeof setInterval> | null;
  // The clip V plays now, for stopWorkspot's atEnd (#70): its animation name, when known, and
  // when it started.
  clip: { anim: string | null; at: number; loop: boolean | null };
}
let acting: PlayerActing | null = null;

type Calls = Record<string, (...a: unknown[]) => Promise<unknown>>;
const isPlayer = (id: unknown): boolean => id === PLAYER;

async function playerRef(): Promise<Calls> {
  const v = (await api.$call("GetPlayer", game.instance)) as Calls | null;
  if (!v) throw new Error("No player: load a save first");
  return v;
}
const workspotSystem = async () => (await api.GameInstance.GetWorkspotSystem(game.instance)) as unknown as Calls;

// ---- #50: moving a person --------------------------------------------------------------
// A spawned person is held in place by their AI: Codeware's SetWorldTransform and the game's
// TeleportationFacility move the body for a moment and the AI puts it back. The AI's own
// teleport command, as quests move people, holds (the 2026-12-06 test: under 200 ms, no wait
// after the workspot's stop, the hold command kept). A person in a workspot leaves it first and
// plays it again at the new place, on the entry last jumped to.

const MOVE_EXIT_MS = 10000;
const MOVE_COMMAND_MS = 3000;
const lastJump = new Map<string, string | number>();

// ---- #68: holding a person in a clip ----------------------------------------------------
// The plugin puts a signal in the workspot system's queue (workspot.cpp), taken at its next
// update. Two signals for one person before that are joined, and a jump on a held person would
// start at a wrong moment, so a held person is let go first and the jump waits for an update.
const held = new Set<string>(); // entity id hashes
const SIGNAL_WAIT_MS = 100;

async function letGo(hash: string): Promise<void> {
  if (!held.delete(hash)) return;
  await invoke("workspot.signal", { id: hash, pause: false }).catch(() => {});
  await new Promise((r) => setTimeout(r, SIGNAL_WAIT_MS));
}
const hashOf = async (v: Calls): Promise<string> => ((await v.GetEntityID()) as EntityId).hash;

interface PersonMove {
  aim: { position: WorldPoint; turn: WorldRotation };
  done: Promise<boolean>;
}
const personMoves = new Map<string, PersonMove>();

// The yaw, in degrees, of a rotation (Z up).
function yawOf(q: WorldRotation): number {
  const siny = 2 * (q.r * q.k + q.i * q.j);
  const cosy = 1 - 2 * (q.j * q.j + q.k * q.k);
  return (Math.atan2(siny, cosy) * 180) / Math.PI;
}

async function aiTeleport(person: Calls, position: WorldPoint, turn: WorldRotation): Promise<boolean> {
  const ai = (await person.GetAIControllerComponent().catch(() => null)) as Calls | null;
  if (!ai) return false;
  const cmd = await api.$new("AITeleportCommand", { position: vector(position), rotation: yawOf(turn), doNavTest: false });
  await ai.SendCommand(cmd);
  for (const until = Date.now() + MOVE_COMMAND_MS; Date.now() < until; ) {
    const state = String(await ai.GetCommandState(cmd).catch(() => ""));
    if (/Success/.test(state)) return true;
    if (/Failure|Cancelled|Interrupted/.test(state)) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

// One move at a time per person; a move asked for while one runs replaces its aim, so a drag's
// last place wins and the workspot is left and played again once.
function movePerson(entry: SpawnedEntry, position: WorldPoint, turn: WorldRotation): Promise<boolean> {
  const key = entry.id.hash;
  const running = personMoves.get(key);
  if (running) {
    running.aim = { position, turn };
    return running.done;
  }
  const job: PersonMove = { aim: { position, turn }, done: Promise.resolve(false) };
  personMoves.set(key, job);
  job.done = (async () => {
    try {
      const person = (await world.entity(entry.id)) as unknown as Calls | null;
      if (!person) return false;
      const ws = await workspotSystem();
      const inWorkspot = async () => (await ws.IsActorInWorkspot(person).catch(() => false)) === true;
      const was = await inWorkspot();
      if (was) {
        await letGo(key);
        await ws.SendFastExitSignal(person, { X: 0, Y: 0, Z: 0 }, false, true, false, false).catch(() => {});
        for (const until = Date.now() + MOVE_EXIT_MS; Date.now() < until && (await inWorkspot()); ) {
          await new Promise((r) => setTimeout(r, 50));
        }
        if (await inWorkspot()) await ws.StopNpcInWorkspot(person).catch(() => {});
      }
      let moved = false;
      let aim: PersonMove["aim"] | null = null;
      while (aim !== job.aim) {
        aim = job.aim;
        moved = await aiTeleport(person, aim.position, aim.turn);
        if (!moved) moved = (await script("Move", entry.id, vector(aim.position), aim.turn)) === true;
      }
      if (moved && aim) entry.options = { ...entry.options, position: { ...aim.position }, orientation: aim.turn, yaw: undefined };
      if (was && entry.options.workspot) {
        const to = lastJump.get(key);
        await world.useWorkspot(entry.id, to === undefined ? {} : { entry: to }).catch(() => undefined);
      }
      return moved;
    } finally {
      personMoves.delete(key);
    }
  })();
  return job.done;
}

// The scene tier as the game's quest nodes set it: a SceneTier holding the tier's data, put in
// V's state machine as its permanent "SceneTier" parameter (read by the PSM's SceneTier states).
async function setSceneTier(v: Calls, tier: number): Promise<void> {
  const data = (await api.$new(`gameSceneTier${tier}Data`, { tier: TIER_NAMES[tier], emptyHands: tier >= 3 })) as GameRef;
  const holder = (await api.$new("gameSceneTier")) as unknown as Calls & GameRef;
  await holder.SetTierData(data);
  const event = (await api.$new("gamestateMachineeventPostponedParameterScriptable", { id: "SceneTier", aspect: "Permanent" })) as GameRef;
  await event.$set("value", holder);
  await v.QueueEvent(event);
}

/**
 * The scene tier V's state machine is in (1 is full gameplay). The tier states write it to
 * the blackboard's `HighLevel` (gamePSMHighLevel: SceneTier1 to SceneTier5 are 1 to 5), which
 * the game's own scripts read; its `SceneTier` entry is not written by them (0.78.0 read that
 * and saw 1 at every tier).
 */
async function sceneTierOf(v: Calls): Promise<number> {
  const defs = (await api.$call("GetAllBlackboardDefs")) as GameRef;
  const psm = (await defs.$get("PlayerStateMachine")) as GameRef;
  const id = await psm.$get("HighLevel");
  const bb = (await v.GetPlayerStateMachineBlackboard()) as Calls;
  return Number(await bb.GetInt(id));
}

// V is out of the workspot: the tier back to full gameplay, the device removed, the host told.
async function endActing(why: string): Promise<void> {
  const was = acting;
  if (!was) return;
  acting = null;
  if (was.timer) clearInterval(was.timer);
  if (was.tier) {
    const v = await playerRef().catch(() => null);
    if (v) await setSceneTier(v, 1).catch(() => {});
  }
  await world.remove(was.device).catch(() => false);
  await invoke("actor.note", { playing: false, why }).catch(() => {});
}

async function playerWorkspot(options: UseWorkspotOptions): Promise<WorkspotResult> {
  if (!options.workspot) throw new Error('world.useWorkspot("player") needs a workspot: pass workspot, a .workspot path');
  const tier = options.tier ?? null;
  if (tier !== null && ![2, 3, 4, 5].includes(tier)) throw new Error(`world.useWorkspot("player"): tier is 2, 3, 4 or 5, not ${tier}`);
  const restrictions = options.restrictions ?? [];
  if (!Array.isArray(restrictions) || restrictions.some((r) => typeof r !== "string" || !r.trim())) {
    throw new Error('world.useWorkspot("player"): restrictions is a list of TweakDB records, such as ["GameplayRestriction.NoCombat"]');
  }
  const blockAim = options.blockAim === true;
  if (acting) await world.stopWorkspot(PLAYER);
  const v = await playerRef();
  const vId = (await v.GetEntityID()) as EntityId;
  const p = (await v.GetWorldPosition()) as { X: number; Y: number; Z: number };
  const f = (await v.GetWorldForward()) as { X: number; Y: number };
  const yaw = (Math.atan2(f.Y, f.X) * 180) / Math.PI - 90;
  const { id: device, entity } = await world.spawn({
    template: DEVICE_TEMPLATE,
    position: { x: p.X, y: p.Y, z: p.Z },
    yaw,
    workspot: options.workspot,
    ground: false,
    tags: ["rednode-player-workspot"],
  });
  // Noted first, so the host gives V back even if the package stops halfway.
  const first = writtenEntries(options.workspot)?.values().next().value;
  acting = { device, workspot: options.workspot, tier, timer: null, clip: { anim: first?.anim ?? null, at: Date.now(), loop: first?.loop ?? null } };
  let held: WorkspotResult["held"];
  try {
    // The host applies the restrictions and the aim block, and lifts them however V is given back.
    const noted = (await invoke("actor.note", { playing: true, tier, device: device.hash, restrictions, blockAim })) as {
      restrictions?: string[];
      blockAim?: boolean;
    };
    held = { restrictions: noted?.restrictions ?? [], blockAim: noted?.blockAim === true };
  } catch (err) {
    await endActing("its restrictions were refused");
    throw err;
  }
  if (tier !== null) await setSceneTier(v, tier);
  const ws = await workspotSystem();
  await ws.PlayInDeviceSimple(entity ?? (await world.entity(device)), v, options.camera !== false, WORKSPOT_COMPONENT, "", "", 0.3,
    options.at === "workspot" ? "PlayAtResourcePosition" : "DontPlayAtResourcePosition", api.$null);
  const until = Date.now() + (options.waitMs ?? 2000);
  let started = false;
  while (!started && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 100));
    started = (await ws.IsActorInWorkspot(v)) === true;
  }
  if (acting) acting.clip.at = Date.now();
  if (!started) {
    await endActing("V did not enter the workspot");
    return { id: vId, started, device, why: "V did not enter the workspot: check its path, and that its clips are on V's skeleton (player_woman_skeleton.rig or player_man_skeleton.rig)" };
  }
  // The workspot's end gives V back too: a workspot that does not loop ends by itself.
  const mine = acting;
  mine.timer = setInterval(() => {
    if (acting !== mine) return;
    ws.IsActorInWorkspot(v)
      .then((inside) => (inside === false && acting === mine ? endActing("the workspot ended") : undefined))
      // V's reference is gone (a save loaded, the game ended): nothing to give back but the rest.
      .catch(() => (acting === mine ? endActing("V is gone") : undefined));
  }, ACTING_CHECK_MS);
  if (options.entry !== undefined) await world.jumpWorkspot(PLAYER, options.entry);
  return { id: vId, started, device, held };
}

function planOptions(p: ScenePlan): SpawnOptions {
  return {
    ...(p.template ? { template: p.template } : {}),
    ...(p.record ? { record: p.record } : {}),
    ...(p.mesh ? { mesh: p.mesh, ...(p.appearance ? { meshAppearance: p.appearance } : {}), ...(p.scale ? { scale: p.scale } : {}) } : {}),
    ...(p.appearance && !p.mesh ? { appearance: p.appearance } : {}),
    position: p.position,
    orientation: p.orientation,
    ...(p.npc ? { npc: p.npc } : {}),
  };
}

/**
 * Entities in the world, for builders and anything that places things.
 *
 * @example
 * ```ts
 * import { api, world } from "rednode";
 *
 * const mesh = await api.$new("entMeshComponent", {
 *   name: "crate",
 *   mesh: "base\\environment\\props\\crate_a.mesh",
 *   meshAppearance: "default",
 * });
 * const { id } = await world.spawn({
 *   template: "base\\quest\\minor_quests\\mq061\\entities\\mq061_empty_entity.ent", // a bare gameObject
 *   position: { x: -1234, y: 987, z: 12 },
 *   components: [mesh as GameRef],
 * });
 * await world.move(id, { x: -1234, y: 988, z: 12 }, undefined, 90);
 * await world.remove(id);
 * ```
 */
// A node id as the registry takes it: "0x<sector>:<instance>", or "entity:<hash>" for an entity id.
function nodeKey(id: string | EntityId): string {
  return typeof id === "string" ? id : `entity:${id.hash}`;
}

export const world = {
  /** True when REDnode's world support runs: Codeware is installed and a game is loaded. */
  async available(): Promise<boolean> {
    try {
      return (await api.$static("REDnodeWorld", "Ready")) === true;
    } catch {
      return false;
    }
  },

  /**
   * Spawns an entity and resolves once it is in the world (Codeware's
   * `Entity/AfterAttach`). Components are attached while it assembles, before the
   * game gathers its components, the moment Codeware documents for it.
   *
   * If it is not in the world within `timeoutMs`, it is removed and the call throws, so a
   * failed spawn leaves nothing behind. With `wait: false` it resolves at once, `entity`
   * null, and the entity comes in when the game streams it in (far from V, for example).
   *
   * @example
   * ```ts
   * // A preview far from V: kept, and shown once V gets near.
   * const { id } = await world.spawn({ mesh: "base\\environment\\props\\crate_a.mesh", position: far, wait: false });
   * world.spawned().find((s) => s.id.hash === id.hash)?.attached; // false until it comes in
   * ```
   */
  async spawn(options: SpawnOptions): Promise<Spawned> {
    if ((options.template ? 1 : 0) + (options.record ? 1 : 0) + (options.mesh && !options.template ? 1 : 0) !== 1) {
      throw new Error("world.spawn needs one of template, record and mesh");
    }
    const at = options.position as { x?: unknown; y?: unknown; z?: unknown } | undefined;
    if (!at || ![at.x, at.y, at.z].every((n) => typeof n === "number" && Number.isFinite(n))) {
      throw new Error("world.spawn needs a position: { x, y, z } in metres, such as V's own from game.player.position()");
    }
    // #72: a car spawned from its .ent alone crashed the game as its vehicle code started (likely it wants
    // its TweakDB record). The game's vehicles live under a "vehicles" folder; a mod's elsewhere is not caught.
    if (options.template && /(^|[\\/])vehicles[\\/]/i.test(options.template)) {
      throw new Error(`world.spawn: ${options.template} is a vehicle's template, which crashed the game when spawned on its own (#72): spawn the vehicle by its record instead, such as record: "Vehicle.v_sport1_quadra_turbo_r_player"`);
    }
    listen();
    options = withPersonTag(options);
    // #59: a person (or anything asked to) goes on the ground under the place given.
    if (options.ground ?? isPerson(options)) {
      const ground = await groundUnder(options.position);
      if (ground) options = { ...options, position: ground };
    }
    const components = [...(options.components ?? [])];
    if (options.mesh) {
      const s = options.scale ?? { x: 1, y: 1, z: 1 };
      components.push(
        (await api.$new("entMeshComponent", {
          name: "rednode_mesh",
          mesh: options.mesh,
          meshAppearance: options.meshAppearance ?? "default",
          visualScale: { X: s.x, Y: s.y, Z: s.z },
        })) as GameRef,
      );
    }
    if (options.workspot) {
      components.push((await api.$new("workWorkspotResourceComponent", { name: WORKSPOT_COMPONENT, workspotResource: options.workspot })) as GameRef);
    }
    const template = options.template ?? (options.mesh ? BARE_TEMPLATE : undefined);
    const spec = await api.$new("DynamicEntitySpec", {
      ...(template ? { templatePath: template } : { recordID: options.record }),
      ...(options.appearance ? { appearanceName: options.appearance } : {}),
      position: vector(options.position),
      orientation: rotation(options.orientation, options.yaw),
      spawnInView: true,
      active: true,
      tags: options.tags ?? [],
      ...(options.keep ? { persistState: true, persistSpawn: true } : {}),
      ...(options.alwaysSpawned ? { alwaysSpawned: true } : {}),
    });
    // Listen before spawning: the events can come before the ID does.
    const attached = new Set<string>();
    let wake: (() => void) | null = null;
    const stop = game.on<GameEvent>("Entity/AfterAttach", (e) => {
      if (e.entityId) attached.add(e.entityId);
      wake?.();
    });
    try {
      const id = (await script("Spawn", spec, components)) as EntityId | null;
      if (!id || id.hash === "0") throw new Error(`world.spawn failed: no entity was created (${NEEDS_CODEWARE}, and a loaded game)`);
      if (options.wait === false) {
        // Listed now, so it can be moved and removed; the listener in listen() follows it from here.
        const entry: SpawnedEntry = { id, options, attached: attached.has(id.hash) };
        mine.set(id.hash, entry);
        entry.pin = await pinSpawn(id, options).catch(() => undefined);
        if (isPerson(options)) {
          if (entry.attached) settleLater(entry);
          else unsettled.add(id.hash);
        }
        return { id, entity: null, position: options.position };
      }
      const timeout = options.timeoutMs ?? 10000;
      const until = Date.now() + timeout;
      while (!attached.has(id.hash)) {
        const left = until - Date.now();
        if (left <= 0) {
          // Created but not in: removed, so a failed spawn leaves nothing behind (#35).
          await script("Delete", id).catch(() => false);
          throw new Error(
            `world.spawn: the entity was created but not in the world after ${timeout} ms (it may be out of view or still loading), so it was removed. Pass wait: false to keep it until it comes in`,
          );
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, Math.min(left, 250));
        });
      }
      const entry: SpawnedEntry = { id, options, attached: true };
      mine.set(id.hash, entry);
      entry.pin = await pinSpawn(id, options).catch(() => undefined);
      const entity = await world.entity(id);
      if (entity && isPerson(options)) await settlePerson(entity, options);
      return { id, entity, position: options.position };
    } finally {
      stop();
    }
  },

  /**
   * Drops a pin in the world (#43): a glowing post at `at` with a label above it (the title, an
   * optional line of text, and the distance from the camera), found again from far away. Out of
   * view, the label waits at the screen's edge with an arrow to turn toward. REDnode's overlay
   * draws it, so it changes nothing in the game and needs no permission.
   *
   * `at` is a place, or an entity's id: the pin then follows the entity. `style` sets its look
   * and how its size follows distance ({@link PinStyle}).
   *
   * Answers the pin's id. A package's pins go when it stops, and every pin goes when the game
   * session ends. Pins hide with the game's menus, in photo mode and in the overlay's hidden mode.
   *
   * @example
   * ```ts
   * const here = await game.player.position();
   * const id = await world.pin({ at: here, title: "Scene 3", text: "the drums by the stairs" });
   * await world.pin({ at: { x: here.x, y: here.y + 200, z: here.z }, title: "Far", style: { color: "#ff4fd8", scale: "screen" } });
   * await world.unpin(id);
   * ```
   *
   * @example
   * ```ts
   * // A pin that follows what you spawned (or use world.spawn's label).
   * const { id } = await world.spawn({ record: "Character.Judy", position: here });
   * await world.pin({ at: id, title: "Judy" });
   * ```
   */
  async pin(options: PinOptions): Promise<number> {
    return (await transport().call("pins.add", options)) as number;
  },

  /**
   * Draws a window of this package as a picture on a rectangle in the world that follows an
   * entity, each frame (#67, experimental). The overlay draws it, so nothing in the game covers it
   * and the game does not light it; input stays with the window where it is on the screen, unless
   * `input: true` lets the mouse use the drawn face (#78). Call it
   * again to change the rectangle or the entity; {@link world.clearSurface} ends it, and it ends
   * when the package stops.
   *
   * @example
   * // The page of window "screen" on whatever V holds in the right hand.
   * const v = await api.GetPlayer(game.instance);
   * const ts = await api.GameInstance.GetTransactionSystem(game.instance);
   * const held = await ts.GetItemInSlot(v, "AttachmentSlots.WeaponRight");
   * if (held) await world.surface({ window: "screen", entity: await held.GetEntityID(), offset: [0, 0, 0.05], size: [0.07, 0.14] });
   */
  async surface(options: SurfaceOptions): Promise<boolean> {
    const { entity, ...rest } = options ?? ({} as SurfaceOptions);
    if (!entity) throw new Error("world.surface needs the entity to follow (its id)");
    return (await transport().call("surface.set", { ...rest, entity: idOf(entity) })) as boolean;
  },

  /** Ends {@link world.surface} for a window (`ui.window`'s `id`, or none for the page). */
  async clearSurface(window?: string): Promise<boolean> {
    return (await transport().call("surface.clear", { window })) as boolean;
  },

  /** Removes one of this package's pins. Answers false when there was none with that id. */
  async unpin(id: number): Promise<boolean> {
    return (await transport().call("pins.remove", { id })) as boolean;
  },

  /**
   * Restyles a pin, or with no id sets the style every pin of this package starts from, its
   * pins now and later (each pin's own style still wins). Answers how many pins changed.
   *
   * @example
   * ```ts
   * await world.pinStyle({ scale: "screen", color: "#ffcf3f" }); // all of this package's pins
   * await world.pinStyle(id, { titleSize: 26 });                 // one
   * ```
   */
  async pinStyle(idOrStyle: number | PinStyle, style?: PinStyle): Promise<number> {
    const params = typeof idOrStyle === "number" ? { id: idOrStyle, style: style ?? {} } : { style: idOrStyle };
    return (await transport().call("pins.style", params)) as number;
  },

  /** This package's pins, with each one's distance from the camera in metres (null until known). */
  async pins(): Promise<PinEntry[]> {
    return (await transport().call("pins.list", {})) as PinEntry[];
  },

  /** Removes every pin of this package. Answers how many there were. */
  async clearPins(): Promise<number> {
    return (await transport().call("pins.clear", {})) as number;
  },

  /**
   * Draws lines in the world, over the game like the pins (they change nothing in the game): each
   * segment from one point to another, in a colour and a width in screen pixels, drawn by the plugin
   * every frame so they never lag the camera. Seen through walls; hidden with the pins in menus,
   * photo mode and the overlay's hidden mode. At most 4096 segments at once over every package.
   * Answers the set's id for {@link world.clearLines}; they go when the package stops. Since REDnode 0.108.0.
   *
   * @example
   * ```ts
   * const p = await game.player.position();
   * const id = await world.drawLines([{ from: p, to: { ...p, z: p.z + 10 } }], { color: "#39ff14", width: 3 });
   * ```
   */
  async drawLines(segments: LineSegment[], options: LineOptions = {}): Promise<number> {
    if (!Array.isArray(segments) || !segments.length) throw new Error("world.drawLines needs at least one segment: { from, to }");
    const seg: number[] = [];
    for (const s of segments) seg.push(s.from.x, s.from.y, s.from.z, s.to.x, s.to.y, s.to.z);
    return (await transport().call("pins.lines", { seg, ...options })) as number;
  },

  /**
   * Draws the outline of a box lined up with the world's axes: its twelve edges, between `min` and
   * `max` (the opposite corners), as {@link world.drawLines} draws lines. Answers the set's id.
   * Since REDnode 0.108.0.
   *
   * @example
   * ```ts
   * const p = await game.player.position();
   * await world.drawBox({ x: p.x - 10, y: p.y - 10, z: p.z }, { x: p.x + 10, y: p.y + 10, z: p.z + 8 }, { color: "#39ff14" });
   * ```
   */
  async drawBox(min: WorldPoint, max: WorldPoint, options: LineOptions = {}): Promise<number> {
    const c = (x: number, y: number, z: number): WorldPoint => ({ x: x ? max.x : min.x, y: y ? max.y : min.y, z: z ? max.z : min.z });
    const edges: LineSegment[] = [];
    // Corners 0 to 3 round the floor: bit 0 is x, bit 1 is y.
    for (const [a, b] of [[0, 1], [0, 2], [1, 3], [2, 3]])
      for (const z of [0, 1]) edges.push({ from: c(a & 1, a >> 1, z), to: c(b & 1, b >> 1, z) });
    for (const k of [0, 1, 2, 3]) edges.push({ from: c(k & 1, k >> 1, 0), to: c(k & 1, k >> 1, 1) });
    return world.drawLines(edges, options);
  },

  /** Removes one of this package's line sets (its id), or all of them. Answers how many went. Since REDnode 0.108.0. */
  async clearLines(id?: number): Promise<number> {
    return (await transport().call("pins.clearLines", id === undefined ? {} : { id })) as number;
  },

  /**
   * Moves V beside a pin, on the side V comes from and facing it, as the Pins window's
   * **Go there** does. Any pin may be gone to, a package's own or not. A pin that follows an
   * entity is gone to where the entity was last seen.
   *
   * @example
   * ```ts
   * const [first] = await world.pins();
   * if (first) await world.goTo(first.id);
   * ```
   */
  async goTo(id: number): Promise<GoToResult> {
    return (await transport().call("pins.goTo", { id })) as GoToResult;
  },

  /**
   * Sets of pins kept in `.pins.json` files, the same files the player's Pins window opens.
   * A file holds places, titles, text and looks; a pin that follows an entity is saved at the
   * place it had. A file name without a folder is in the package's data folder (`pkg.dataDir`).
   *
   * Loaded pins belong to the package, as any it drops, and go when it stops.
   *
   * @example
   * ```ts
   * await world.pin({ at: here, title: "Stairs" });
   * await world.pinSet.save("spots.pins.json");                 // every pin of this package
   * const { ids } = await world.pinSet.load("spots.pins.json", "Spots");
   * await world.pinSet.show("Spots", false);                    // hide them, keep them
   * ```
   */
  pinSet: {
    /**
     * Writes this package's pins to a `.pins.json` file: those of one set when `set` is given,
     * else every one. `title` names the set in the file when no set is given.
     */
    async save(file: string, options: { set?: string; title?: string } = {}): Promise<PinSetSaved> {
      return (await transport().call("pins.saveSet", { file, name: options.set, title: options.title })) as PinSetSaved;
    },
    /** Drops a file's pins as a set of this package's, named `name` or the file's own name. Loading the same set again replaces it. */
    async load(file: string, name?: string): Promise<PinSetLoaded> {
      return (await transport().call("pins.loadSet", { file, name })) as PinSetLoaded;
    },
    /** Shows or hides one of this package's sets, keeping its pins. Answers how many pins it has. */
    async show(name: string, on = true): Promise<number> {
      return (await transport().call("pins.showSet", { name, on })) as number;
    },
    /** Removes one of this package's sets. Answers how many pins it had. */
    async remove(name: string): Promise<number> {
      return (await transport().call("pins.clear", { set: name })) as number;
    },
  },

  /** This package's spawns that are still listed: what each was spawned with, and its scene. */
  spawned(): SpawnedEntry[] {
    return [...mine.values()].map((e) => ({ ...e, options: { ...e.options } }));
  },

  /**
   * Calls the handler when REDnode spawned one of this package's entities again, with its
   * old and new id. It does so after an archive swap that changed a file the entity uses,
   * so the entity shows the new version (see `archives.reload`). Returns a function that stops it.
   * If your package removes the old id itself meanwhile (to spawn its own copy), the respawn is
   * dropped and its new copy goes too, also when the remove comes up to 10 s after the respawn,
   * so no second copy is left (REDnode 0.107.1).
   */
  onRespawn(handler: (before: EntityId, after: EntityId) => void): () => void {
    listen();
    respawnHandlers.add(handler);
    return () => respawnHandlers.delete(handler);
  },

  /**
   * The entities near V, nearest first, read in the game in one call. With `files`, each
   * one's files; with `uses`, only the ones that use one of the given files.
   *
   * @example
   * ```ts
   * const users = await world.near({ radius: 30, uses: ["base\\environment\\decoration\\containers\\cages\\vending_machine_cage\\vending_machine_cage_b.mesh"] });
   * ```
   */
  async near(options: NearOptions = {}): Promise<NearEntity[]> {
    const r = (await invoke("world.near", {
      radius: options.radius ?? 15,
      files: !!options.files,
      ...(options.uses ? { hashes: options.uses } : {}),
    })) as { entities: (Omit<NearEntity, "id"> & { id: string | null })[] };
    return r.entities.map((e) => ({ ...e, id: { hash: String(e.id ?? "0") } }));
  },

  /**
   * Starts the world node registry (#24) if it is not running, and answers its state. Its hooks
   * record each sector as it loads, so after the first start, load a save (or travel) for the
   * sectors around V to be known. Experimental.
   */
  async nodeRegistry(options: { instances?: boolean } = {}): Promise<NodeRegistryState> {
    await invoke("nodes.start", options.instances === false ? { instances: false } : {});
    return (await invoke("nodes.state", {})) as NodeRegistryState;
  },

  /**
   * The world's nodes along a ray, nearest first: what the camera (or any ray) looks at,
   * buildings, decals, lights and objects without collision included, each with the sector and
   * node it comes from. Experimental (#24): start the node registry first with
   * {@link world.nodeRegistry}, then let the sectors around V load (a save load).
   *
   * @example
   * ```ts
   * await world.nodeRegistry();
   * // ... after a save loads
   * const { hits } = await world.pick({ max: 30 });
   * console.log(hits[0]?.kind, hits[0]?.id);
   * ```
   */
  async pick(options: PickOptions = {}): Promise<PickResult> {
    const v = (p?: WorldPoint) => (p ? [p.x, p.y, p.z] : undefined);
    return (await invoke("nodes.pick", {
      ...(options.from ? { from: v(options.from) } : {}),
      ...(options.dir ? { dir: v(options.dir) } : {}),
      max: options.max ?? 50,
      limit: options.limit ?? 20,
      ...(options.kinds ? { kinds: options.kinds } : {}),
      ...(options.exclude ? { exclude: options.exclude } : {}),
      all: !!options.all,
      physics: options.physics !== false,
      ...(options.groups ? { groups: options.groups } : {}),
      ...(options.order ? { order: options.order } : {}),
      ...(options.helpers ? { helpers: true } : {}),
    })) as PickResult;
  },

  /**
   * A line through the world's collision, from `from` to `to`: where it first meets something,
   * or null. `groups` are the collision groups it is cast over (default `["Static"]`; EDGEbuilder's
   * baked objects are `"Dynamic"`), one ray cast each, the nearest hit winning. Needs no node
   * registry. Since REDnode 0.71.0.
   *
   * @example
   * ```ts
   * const p = await game.player.position();
   * const floor = await world.ray({ ...p, z: p.z + 1 }, { ...p, z: p.z - 5 }, { groups: ["Static", "Terrain", "Dynamic"] });
   * console.log(floor ? `ground at z ${floor.point.z.toFixed(2)} (${floor.group})` : "nothing below");
   * ```
   */
  async ray(from: WorldPoint, to: WorldPoint, options: { groups?: string[] } = {}): Promise<RayHit | null> {
    const r = (await invoke("world.ray", {
      from: [from.x, from.y, from.z],
      to: [to.x, to.y, to.z],
      ...(options.groups ? { groups: options.groups } : {}),
    })) as { hit: boolean; point?: [number, number, number]; distance?: number; group?: string };
    if (!r?.hit || !r.point) return null;
    return { point: { x: r.point[0], y: r.point[1], z: r.point[2] }, distance: r.distance ?? 0, group: r.group ?? "" };
  },

  /**
   * Where a place is, by its world node reference or by a journal entry's path, even when it is
   * far from V (#63). A node reference is `"#name"` as quest files give it (EDGEquest's
   * `quest_find`), a `"$/…"` path, or its hash as a string; the game resolves it and gives its
   * place while the node is streamed in. Otherwise, and for a journal path such as
   * `"points_of_interest/safehouses/judys_apartment"`, the world's cooked map pins give it (read
   * through REDbridge the first time; a point of interest also names its node, so the game's own
   * place wins when it is loaded). Null when neither knows it: some pins follow a person and are
   * never cooked. Since REDnode 0.82.0.
   *
   * @example
   * ```ts
   * const place = await world.place({ journal: "points_of_interest/safehouses/judys_apartment" });
   * if (place) await world.pin({ at: place.position, title: "Judy's apartment" });
   * ```
   */
  async place(where: { nodeRef: string } | { journal: string }): Promise<Place | null> {
    return (await transport().call("world.place", where)) as Place | null;
  },

  /** One node again by its id, or null when its sector is not loaded. Experimental (#24). */
  async node(id: string): Promise<WorldNode | null> {
    return (await invoke("nodes.get", { id })) as WorldNode | null;
  },

  /**
   * The world's nodes around a point, nearest first: buildings, props, decals, lights, each with
   * its sector and id, and `distance`, metres from the point to its box. Default: around the
   * camera, 30 m. A node is looked at when its centre is within the radius plus 50 m, so a very
   * large one (a terrain piece) may be left out. Experimental (#24); since REDnode 0.95.0.
   *
   * @example
   * ```ts
   * const { nodes } = await world.nodes({ radius: 10, exclude: ["worldStaticDecalNode"] });
   * for (const n of nodes) console.log(n.kind, n.id, n.distance?.toFixed(1));
   * ```
   */
  async nodes(options: NodesOptions = {}): Promise<NodesResult> {
    return (await invoke("nodes.near", {
      ...(options.at ? { at: [options.at.x, options.at.y, options.at.z] } : {}),
      radius: options.radius ?? 30,
      limit: options.limit ?? 50,
      ...(options.kinds ? { kinds: options.kinds } : {}),
      ...(options.exclude ? { exclude: options.exclude } : {}),
      all: !!options.all,
      ...(options.helpers ? { helpers: true } : {}),
    })) as NodesResult;
  },

  /**
   * A node by what names it: a registry id (`"0x<sector>:<entry>"`), a node reference as quest
   * files and EDGEbuilder give it (`"#q001_door_v_flat"`, `"$/03_night_city/..."`), or a node's
   * global id hash in decimal or `0x` hex. Answers the nodes whose global id matches (usually one),
   * or an empty list. Only nodes in sectors loaded since the registry started are known. A node
   * reference is resolved by the game itself (its `ResolveNodeRef`, as quests resolve theirs), so an
   * alias such as `"#q001_door_v_flat"` finds its node (since REDnode 0.95.1); `by` says whether the
   * game resolved it (`"game"`) or its text was hashed (`"hash"`). Experimental (#24); since REDnode 0.95.0.
   *
   * @example
   * ```ts
   * const { nodes } = await world.lookup("#q001_door_v_flat");
   * if (nodes[0]) await world.highlight(nodes[0].id, { outline: 2 });
   * ```
   */
  async lookup(text: string): Promise<{ hash: string | null; by?: "game" | "hash"; nodes: WorldNode[] }> {
    return (await invoke("nodes.lookup", { text })) as { hash: string | null; by?: "game" | "hash"; nodes: WorldNode[] };
  },

  /**
   * Makes the game load the world around another point than V, such as an editor's free camera
   * far from V, or gives it back to V with `null`. While it is on, the area around the point
   * streams in at full detail as it would around V, and V's own area may unload around V. Call it
   * again as the point moves (a camera's place each frame is fine). One package at a time: it
   * needs the `stream` permission, the launcher shows a STREAM line with End while it lasts, and
   * it is given back to V when your package stops, and when a save loads or the game goes to the
   * main menu (call it again after a load). Since REDnode 0.96.2 the world loads around both
   * places, V's and the point, so V stands on loaded ground meanwhile (the answer's `mode` is
   * `"both"`). Should the game's streaming code not be found, it is `"only"`: the point alone
   * loads, V's ground unloads, and REDnode puts V back where V stood when it gives the streaming
   * back. Experimental (#24); since REDnode 0.96.0.
   *
   * @example
   * ```ts
   * // rednode-app.json: "permissions": ["stream"]
   * await world.observer({ x: -1200, y: 1500, z: 30 }); // the world loads there
   * const { nodes } = await world.nodes({ at: { x: -1200, y: 1500, z: 30 }, radius: 40 });
   * await world.observer(null); // back to V
   * ```
   */
  async observer(point: WorldPoint | null): Promise<{ active: boolean; at: [number, number, number]; mode?: "both" | "only" }> {
    type Answer = { active: boolean; at: [number, number, number]; mode?: "both" | "only" };
    if (point === null) return (await invoke("stream.clear", {})) as Answer;
    return (await invoke("stream.set", { at: [point.x, point.y, point.z] })) as Answer;
  },

  /**
   * The node classes the registry has recorded, most first, with how many are streamed in: the
   * names {@link PickOptions.kinds} and `exclude` take. Experimental (#24); since REDnode 0.93.0.
   *
   * @example
   * ```ts
   * const kinds = await world.nodeKinds();
   * console.log(kinds.slice(0, 5).map((k) => `${k.kind} ${k.count}`).join(", "));
   * const { hits } = await world.pick({ exclude: ["worldStaticDecalNode"] });
   * ```
   */
  async nodeKinds(): Promise<NodeKind[]> {
    return ((await invoke("nodes.kinds", {})) as { kinds: NodeKind[] }).kinds;
  },

  /**
   * Outlines a node with the game's highlight, or takes it off with `null`. Cleared when your
   * package stops. Experimental (#24): on game 2.5, meshes, decals and bent meshes; an entity
   * node (a street lamp, a door) is outlined through its entity. Since REDnode 0.93.0 it also
   * takes an entity id, `{ hash }`, as {@link PickHitObject.entity} gives it, and outlines the
   * whole entity. Other kinds answer `false` with the reason as a warning.
   *
   * @example
   * ```ts
   * const { physicsHit } = await world.pick();
   * const target = physicsHit?.object?.node ?? (physicsHit?.object?.entity ? { hash: physicsHit.object.entity } : null);
   * if (target) await world.highlight(target, { outline: 2 });
   * ```
   */
  async highlight(id: string | EntityId, style: NodeHighlight | null = {}): Promise<boolean> {
    const key = nodeKey(id);
    const r = (await invoke("nodes.highlight", { id: key, on: style !== null, ...(style ?? {}) })) as { done: boolean; why?: string };
    if (!r.done && r.why) console.warn(`world.highlight ${key}: ${r.why}`);
    return r.done;
  },

  /**
   * Hides a node for the session, or shows it again. A hidden node that streams out and back in
   * is hidden again; an entity node (a door) once its entity has come in, so showing it later
   * brings back the working entity, not its proxy alone (#52, since REDnode 0.97.0).
   * Everything your package hid shows again when it stops. Experimental (#24).
   * Since REDnode 0.93.0 it also takes an entity id, `{ hash }`: the entity's visual components
   * are hidden (the game's TemporaryHide; reading them needs Codeware), and shown again when your
   * package stops. A hidden entity that streams out and back in is not hidden again.
   */
  async setVisible(id: string | EntityId, visible: boolean): Promise<boolean> {
    const key = nodeKey(id);
    const r = (await invoke("nodes.visible", { id: key, visible })) as { done: boolean; why?: string };
    if (!r.done && r.why) console.warn(`world.setVisible ${key}: ${r.why}`);
    return r.done;
  },

  /**
   * Plays a workspot on a person this package spawned (#39): a pose or loop from the game's own
   * workspots, such as `base\\workspots\\common\\ground\\generic__stand_ground_arms_crossed__stand_around__02.workspot`.
   * The person carries the workspot (spawn them with `workspot`, or pass it here and REDnode spawns
   * them again carrying it) and plays it in place. Gameplay workspots loop and walk in by
   * themselves. A quest's workspot plays outside its scene too, but once, for a moment, after a
   * T pose (A1's test): it is made for a scene to drive.
   *
   * It plays from where the person stands, so a person spawned in the air plays it in the air
   * (the idle alone puts the feet down and hides it). `world.spawn` puts a person on the ground
   * by default since REDnode 0.71.0 (#59); with `ground: false`, give a place on the ground.
   *
   * @example
   * ```ts
   * const { id } = await world.spawn({ record: "Character.trauma_team_paramedic", ...here,
   *   workspot: "base\\workspots\\common\\ground\\generic__stand_ground_arms_crossed__stand_around__02.workspot" });
   * const r = await world.useWorkspot(id);
   * if (!r.started) console.warn(r.why);
   * // later
   * await world.stopWorkspot(id);
   * ```
   *
   * **V as an actor (#47):** pass `"player"` as the id and a `workspot`. REDnode spawns a bare
   * device at V's feet, facing V's way, carrying it, and the game plays it on V, as its own
   * devices do. The game's player workspots play this way, and so do workspots written with
   * {@link world.writeWorkspot} whose clips are on V's skeleton
   * (`base\\characters\\entities\\player\\player_woman_skeleton.rig`, or the man's): clips made on
   * the NPC rig give V a T pose. {@link world.jumpWorkspot}, {@link world.stopWorkspot} and
   * {@link world.workspotState} take `"player"` too. V is given back (out of the workspot, the
   * `tier` back to full gameplay, the device removed) when the workspot ends, at `stopWorkspot`,
   * and when the package stops. V plays it in first person; a third person view is not part of
   * REDnode yet (#47's test tries a camera).
   *
   * ```ts
   * const ws = await world.writeWorkspot("v_wave", {
   *   rig: "base\\characters\\entities\\player\\player_woman_skeleton.rig",
   *   clips: [{ set: "base\\animations\\player\\interactive_scene\\player_male__stand_thorton_mackinaw__2h_on_sides__01.anims", anim: "stand_thorton_mackinaw__2h_on_sides__01", name: "idle" }],
   * });
   * await world.useWorkspot("player", { workspot: ws.path, tier: 3 });
   * // later
   * await world.stopWorkspot("player");
   * ```
   */
  async useWorkspot(id: EntityId | string, options: UseWorkspotOptions = {}): Promise<WorkspotResult> {
    if (isPlayer(id)) return playerWorkspot(options);
    let entry = mine.get(idOf(id).hash);
    if (!entry) throw new Error("world.useWorkspot plays on a person this package spawned with world.spawn");
    if (options.workspot && options.workspot !== entry.options.workspot) {
      const after = await respawn(entry, { workspot: options.workspot });
      entry = mine.get(after.hash);
      if (!entry) throw new Error("world.useWorkspot: the person was spawned again but is not in the world yet");
    }
    if (!entry.options.workspot) {
      throw new Error("world.useWorkspot needs a workspot: spawn the person with workspot, or pass workspot here");
    }
    const person = await world.entity(entry.id);
    if (!person) return { id: entry.id, started: false, why: "the person is not in the world" };
    const ws = (await api.GameInstance.GetWorkspotSystem(game.instance)) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    await ws.PlayInDeviceSimple(person, person, false, WORKSPOT_COMPONENT, "", "", 0.3,
      options.at === "workspot" ? "PlayAtResourcePosition" : "DontPlayAtResourcePosition", api.$null);
    const until = Date.now() + (options.waitMs ?? 2000);
    let started = false;
    while (!started && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 100));
      started = (await ws.IsActorInWorkspot(person)) === true;
    }
    if (!started) {
      return { id: entry.id, started, why: "the person did not enter the workspot: check its path, and that it fits the person's body (a male rig for a male workspot)" };
    }
    if (options.entry !== undefined) await world.jumpWorkspot(entry.id, options.entry);
    return { id: entry.id, started };
  },

  /**
   * Moves a person in a workspot to another of its entries: a name {@link world.writeWorkspot}
   * gave, an animation's name, or an entry id. `instant` (the default) goes at once, blended from
   * the current pose by the game; `instant: false` waits for the clip playing to reach its end,
   * which can be many seconds. Timing a scene's jumps from the package lands them in the same frame
   * for every actor (the Director spike, #46). Answers false, and jumps nowhere, when the person is
   * not in the world or not in a workspot yet: start it with {@link world.useWorkspot} first.
   *
   * With `at` the clip starts that many seconds in, and with `pause` the person holds there (#68).
   * A person held by {@link world.pauseWorkspot} is let go by a jump.
   *
   * @example
   * ```ts
   * await world.jumpWorkspot(id, "arms_crossed");
   * await world.jumpWorkspot(id, "wave", { at: 1.2 });               // from 1.2 s in
   * await world.jumpWorkspot(id, "wave", { at: 1.2, pause: true });  // held on that pose
   * ```
   */
  async jumpWorkspot(id: EntityId | string, to: string | number, options: JumpWorkspotOptions = {}): Promise<boolean> {
    const you = isPlayer(id);
    if (you && !acting) return false;
    const hash = you ? "" : idOf(id).hash;
    const person = you ? await playerRef().catch(() => null) : await world.entity(idOf(id));
    if (!person) return false;
    const ws = (await api.GameInstance.GetWorkspotSystem(game.instance)) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    if ((await ws.IsActorInWorkspot(person)) !== true) return false;
    const instant = options.instant !== false;
    const path = you ? acting?.workspot : mine.get(hash)?.options.workspot;
    const known = typeof to === "string" && path ? writtenEntries(path)?.get(to) : undefined;
    const at = options.at ?? 0;
    if (!(typeof at === "number" && at >= 0 && at <= 3600)) throw new Error("world.jumpWorkspot: at is a number of seconds, 0 or more");
    const key = you ? await hashOf(person as unknown as Calls) : hash;
    await letGo(key);
    if (at > 0 || options.pause) {
      const where = typeof to === "number" ? { entry: to } : known ? { entry: known.entry } : { anim: to };
      await invoke("workspot.signal", { id: key, ...where, at, instant, ...(options.pause ? { pause: true } : {}) });
      if (options.pause) held.add(key);
    } else if (typeof to === "number" || known) await ws.SendJumpCommandEnt(person, typeof to === "number" ? to : known!.entry, instant);
    else await ws.SendJumpToAnimEnt(person, to, instant);
    if (!you) lastJump.set(hash, to);
    else if (acting) acting.clip = { anim: known ? known.anim : typeof to === "string" ? to : null, at: Date.now() - at * 1000, loop: known ? known.loop : null };
    return true;
  },

  /**
   * Holds a person in a workspot where they are in their clip, and with `false` lets them go on
   * from that same moment (#68): the game's own workspot pause. V too, with `"player"`. Answers
   * false when the person is not in the world or not in a workspot. A jump, a stop, a move and
   * the package's end let them go. Experimental; needs game 2.51.
   *
   * @example
   * ```ts
   * await world.pauseWorkspot(id);         // still, in the middle of a gesture
   * await world.pauseWorkspot(id, false);  // and on
   * ```
   */
  async pauseWorkspot(id: EntityId | string, paused = true): Promise<boolean> {
    const you = isPlayer(id);
    if (you && !acting) return false;
    const person = you ? await playerRef().catch(() => null) : await world.entity(idOf(id));
    if (!person) return false;
    const ws = await workspotSystem();
    if ((await ws.IsActorInWorkspot(person)) !== true) return false;
    const key = you ? await hashOf(person as unknown as Calls) : idOf(id).hash;
    if (!paused) {
      await letGo(key);
      return true;
    }
    if (held.has(key)) return true;
    await invoke("workspot.signal", { id: key, pause: true });
    held.add(key);
    return true;
  },

  /**
   * Writes a workspot of the package's own for one person's clips and swaps it into the running
   * game, so a person spawned with it plays those clips: any animation set, quest clips too, each
   * clip looping until {@link world.jumpWorkspot} moves on. Written through REDbridge from one of
   * the game's workspots, on the player's PC, into the package's own archive
   * (`zzz_rednode_ws_<package>.archive`, in its data folder) and swapped in with REDswap; writing
   * the same name again replaces it. The package needs the `bridge` and `archives` permissions,
   * and `"redbridge": ">=0.12"` in `requires`.
   *
   * A workspot file's first play shows the person's bind pose (a T pose) for a moment, while the
   * game prepares it; a second play has none. Start each actor's workspot once while the actor is
   * out of view, before the scene shows them (unverified for a new person on a file already played).
   *
   * @example
   * ```ts
   * const ws = await world.writeWorkspot("medic", {
   *   clips: [
   *     { set: "base\\animations\\npc\\generic_characters\\male_average\\interactive_scene\\generic_male_average__stand__2h_on_sides__01.anims", anim: "stand__2h_on_sides__01", name: "stand" },
   *     { set: "base\\animations\\quest_custom\\q001\\q001_00c_rescuing_girl\\q001_00c_trauma_arrives\\q001_00c_trauma_arrives_male_average.anims", anim: "q001_00c_trauma_arrives___med_1_idle__01", name: "worried" },
   *   ],
   * });
   * const { id } = await world.spawn({ record: "Character.trauma_team_paramedic", position, workspot: ws.path });
   * await world.useWorkspot(id);
   * await world.jumpWorkspot(id, "worried");
   * ```
   */
  async writeWorkspot(name: string, options: WriteWorkspotOptions): Promise<WrittenWorkspot> {
    return writeWorkspot(name, options);
  },

  /**
   * The weather now: its state, whether it is held, who set it, and every state the world has
   * (#46).
   *
   * @example
   * ```ts
   * const { state, states } = await world.weather();
   * ui.log(`${state} of ${states.join(", ")}`);
   * ```
   */
  async weather(): Promise<WeatherState> {
    return (await invoke("weather.state", {})) as WeatherState;
  },

  /**
   * Sets the weather and holds it, as a quest's weather node does (#46): the game's own weather
   * cycle waits until {@link world.resetWeather}, the package stops, a quest sets its own or a
   * save loads. The state is one of {@link world.weather}'s `states`, or a `WeatherPresets`
   * record (`"WeatherPresets.Rain"` is `"24h_weather_rain"`).
   *
   * A save loaded afterwards brings its own weather: set it again after a load if the package
   * still wants it. A save made while REDnode holds the weather is given back to the game's cycle
   * when it loads, unless a package holds the weather then.
   *
   * @example
   * ```ts
   * await world.setWeather("24h_weather_rain", { blend: 10 });
   * // later
   * await world.resetWeather();
   * ```
   */
  async setWeather(state: string, options: SetWeatherOptions = {}): Promise<SetWeatherResult> {
    let name = String(state ?? "").trim();
    if (!name) throw new Error("world.setWeather needs a state, such as \"24h_weather_rain\"");
    if (name.startsWith("WeatherPresets.")) {
      const flat = await tweakdb.get(`${name}.name`).catch(() => null);
      if (typeof flat !== "string" || !flat || flat === "None") throw new Error(`world.setWeather: no weather preset ${name}`);
      name = flat;
    }
    return (await invoke("weather.set", { state: name, blend: options.blend, priority: options.priority })) as SetWeatherResult;
  },

  /**
   * Gives the weather back (#46). REDnode blends back over 10 s to the weather from before it
   * first held one, then gives it to the game's own cycle, so the sky a mod set does not stay
   * until the cycle next moves on. `restored` names the weather it blends back to. With
   * `restore: false` it only releases the hold, as a quest's reset node does: the weather then
   * stays until the cycle moves on in its own time. A package's weather is given back the same
   * way when it stops.
   *
   * @example
   * ```ts
   * await world.setWeather("24h_weather_rain", { blend: 10 });
   * // later: the sky clears back to what it was
   * await world.resetWeather();
   * ```
   */
  async resetWeather(options: { restore?: boolean } = {}): Promise<{ held: false; was: "held" | "cycle"; restored: string | null }> {
    return (await invoke("weather.reset", options.restore === false ? { restore: false } : {})) as {
      held: false;
      was: "held" | "cycle";
      restored: string | null;
    };
  },

  /**
   * Ends a person's workspot. `fast` (the default) leaves it at once; `fast: false` lets the
   * game stop it its own way. For V, `atEnd` lets the clip V plays now finish first (#70), and
   * `now` stops V the game's way at once (#84).
   *
   * @example
   * ```ts
   * await world.jumpWorkspot("player", "put_away");          // a clip written with loop: false
   * await world.stopWorkspot("player", { atEnd: true });     // V goes from its last pose
   * ```
   */
  async stopWorkspot(id: EntityId | string, options: StopWorkspotOptions = {}): Promise<boolean> {
    if (options.atEnd && !isPlayer(id)) throw new Error('world.stopWorkspot: atEnd is for V ("player") only');
    if (options.now && !isPlayer(id)) throw new Error('world.stopWorkspot: now is for V ("player") only');
    if (isPlayer(id)) {
      // V: out of the workspot, then the tier back, the device removed (endActing).
      const v = await playerRef().catch(() => null);
      if (v && options.atEnd && acting) {
        const mine = acting;
        const anim = mine.clip.anim;
        if (!anim) throw new Error("world.stopWorkspot: atEnd needs the clip V plays: jump to it by name with world.jumpWorkspot first");
        const controller = (await v.GetAnimationControllerComponent().catch(() => null)) as Calls | null;
        const length = controller ? Number(await controller.GetAnimationDuration(anim).catch(() => NaN)) : NaN;
        if (!Number.isFinite(length) || length <= 0) throw new Error(`world.stopWorkspot: atEnd could not read the length of ${anim} on V`);
        // A clip that loops ends at the end of the loop V is in; any other at the end of its one play.
        const since = Date.now() - mine.clip.at;
        const left = mine.clip.loop ? length * 1000 - (since % (length * 1000)) : length * 1000 - since;
        if (left > 0) await new Promise((r) => setTimeout(r, left));
        // Another stop or a new workspot came while waiting: that one decides.
        if (acting !== mine) return false;
      }
      if (v) {
        const ws = await workspotSystem();
        if (held.size) await letGo(await hashOf(v));
        if ((await ws.IsActorInWorkspot(v).catch(() => false)) === true) {
          // #84: the fast exit does not take V out of a written workspot's looping clip (EDGEdirector's
          // Test O: V let go 2.4 to 2.5 s after the call, when this wait was 2 s), so it is tried for
          // 300 ms only, and `now` skips it.
          const stopNow = options.fast === false || options.atEnd || options.now;
          if (stopNow) await ws.StopInDevice(v).catch(() => {});
          else await ws.SendFastExitSignal(v, { X: 0, Y: 0, Z: 0 }, false, true, false, false).catch(() => {});
          for (const until = Date.now() + (stopNow ? 1000 : 300); Date.now() < until; ) {
            await new Promise((r) => setTimeout(r, 50));
            if ((await ws.IsActorInWorkspot(v).catch(() => false)) !== true) break;
          }
          // Still in after the exit signal: the game's own stop, as the spike's Give V back did.
          if ((await ws.IsActorInWorkspot(v).catch(() => false)) === true) await ws.StopInDevice(v).catch(() => {});
        }
      }
      const had = !!acting;
      await endActing("stopped");
      return had;
    }
    const person = await world.entity(idOf(id));
    if (!person) return false;
    await letGo(idOf(id).hash);
    const ws = (await api.GameInstance.GetWorkspotSystem(game.instance)) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    if (options.fast === false) await ws.StopNpcInWorkspot(person);
    else await ws.SendFastExitSignal(person, { X: 0, Y: 0, Z: 0 }, false, true, false, false);
    return true;
  },

  /** A person's workspot state, read from the game's workspot system. */
  async workspotState(id: EntityId | string): Promise<WorkspotState> {
    const you = isPlayer(id);
    const hash = you ? "" : idOf(id).hash;
    const person = you ? ((await playerRef()) as unknown as GameRef) : await world.entity(idOf(id));
    if (!person) throw new Error("world.workspotState: the person is not in the world");
    const ws = (await api.GameInstance.GetWorkspotSystem(game.instance)) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const info = (await ws.GetExtendedInfo(person).catch(() => null)) as { $get(p: string): Promise<unknown> } | null;
    const flag = async (k: string) => (info ? (await info.$get(k).catch(() => false)) === true : false);
    return {
      inWorkspot: (await ws.IsActorInWorkspot(person)) === true,
      workspot: you ? acting?.workspot ?? null : mine.get(hash)?.options.workspot ?? null,
      isActive: await flag("isActive"),
      entering: await flag("entering"),
      exiting: await flag("exiting"),
      playingSyncAnim: await flag("playingSyncAnim"),
      inReaction: await flag("inReaction"),
      inMotion: await flag("inMotion"),
      ...(you ? { tier: await sceneTierOf(person as unknown as Calls).catch(() => 0) } : {}),
    };
  },

  /** The files an entity uses: its template and every resource its components name, as path hashes. Needs Codeware. */
  async files(entity: GameRef | EntityId | string): Promise<EntityFiles> {
    const self = typeof entity === "object" && "$ref" in entity ? entity : null;
    return (await invoke("world.files", self ? { self } : { id: idOf(entity as EntityId | string).hash })) as EntityFiles;
  },

  /**
   * The live pose of an entity's skeleton (#62): every bone of its animated object, the body's,
   * the face's and the muscle and twist helpers' (a person's root, face_rig and deformations
   * components share the object; the first one read answers, the others say `sameAs`). With
   * `space: "model"` or `"both"`, each bone as the game holds it, relative to the animated root;
   * with `"local"` (the default) or `"both"`, relative to its parent. With `bind: true`, also its
   * rig's bind pose. Read only, on the game thread; the pose is the last one the game's
   * animation wrote. Needs Codeware.
   *
   * @example
   * ```ts
   * const read = await world.bones(id, { components: ["deformations"], space: "both" });
   * for (const c of read.components) console.log(c.name, c.count, c.bones?.[0]);
   * ```
   */
  async bones(entity: GameRef | EntityId | string, options: BonesOptions = {}): Promise<BonesRead> {
    const self = typeof entity === "object" && "$ref" in entity ? entity : null;
    const r = (await invoke("world.bones", {
      ...(self ? { self } : { id: idOf(entity as EntityId | string).hash }),
      ...(options.components ? { components: options.components } : {}),
      ...(options.bones ? { bones: options.bones } : {}),
      space: options.space ?? "local",
      ...(options.bind ? { bind: true } : {}),
    })) as Omit<BonesRead, "at">;
    return { ...r, at: Date.now() };
  },

  /**
   * Loads an EDGEbuilder scene into the running game: its meshes, entities and NPCs (lights
   * are not spawned yet). Pass the scene, or a `.scene.json` file's path (absolute, or in
   * your package's folder). People stand where placed and stay friendly to V. Loading a
   * scene of the same name again replaces it. With `wait: false`, objects are spawned without
   * waiting for each to be in the world, as {@link world.spawn} does with it, so a scene far
   * from V loads in full and shows once V gets near. `alwaysSpawned` asks for every object what
   * {@link world.spawn}'s option of that name asks for one. `label: true` pins every object with
   * its id in the scene (a function picks each label, or null for none), as `world.spawn`'s
   * `label` does.
   *
   * `kinds` loads only objects of those kinds (`"mesh"`, `"entity"`, `"npc"`, `"light"`), such
   * as a baked scene's people, whose props are already in the game's own world; an unknown kind
   * is refused. `skip` leaves out objects by their id in the scene, such as the people a
   * package spawns itself. Objects left out are in the answer's `skipped`, as `not in kinds` or
   * `skipped by id`.
   *
   * A format 3 scene's `remove` world edits (#51) hide the game's own objects it names, through
   * the world node registry (started if it is not running): `removed` counts those hidden now,
   * `pending` those whose sector is not loaded, hidden when it loads. {@link world.unload} shows
   * them again, and so does your package stopping. The registry knows only the sectors that load
   * after it starts, so a removal in an area already loaded waits until it loads again (a save
   * load, a fast travel), unless a package with `"worldNodes": true` started it with the game.
   * `edits: false` leaves the removals out. Door states are not applied yet. Since REDnode 0.94.0.
   *
   * @example
   * ```ts
   * const r = await world.load("scenes/my_alley.scene.json");
   * // later
   * await world.unload(r.name);
   *
   * // A baked scene: its props are in the game's world already, so only its people.
   * await world.load("scenes/my_alley.scene.json", { kinds: ["npc"], wait: false, name: "alley_people" });
   * ```
   */
  async load(
    scene: Scene | string,
    options: {
      name?: string;
      wait?: boolean;
      alwaysSpawned?: boolean;
      label?: boolean | ((object: string) => string | PinLabel | null);
      kinds?: ("mesh" | "entity" | "npc" | "light")[];
      skip?: string[];
      edits?: boolean;
    } = {},
  ): Promise<LoadResult> {
    const started = Date.now();
    let read: SceneRead;
    try {
      const data = typeof scene === "string" ? await transport().call("world.scene", { file: scene }) : scene;
      read = readScene(data, { kinds: options.kinds, skip: options.skip });
    } catch (err) {
      throw cleanError(err);
    }
    const name = options.name ?? read.name;
    if (scenes.has(name)) await world.unload(name);
    const ids: string[] = [];
    scenes.set(name, ids);
    const spawned: LoadResult["spawned"] = [];
    const skipped = [...read.skipped];
    for (const plan of read.plans) {
      try {
        const label = options.label === true ? plan.object : typeof options.label === "function" ? options.label(plan.object) : null;
        const { id } = await world.spawn({
          ...planOptions(plan),
          ...(options.wait === false ? { wait: false } : {}),
          ...(options.alwaysSpawned ? { alwaysSpawned: true } : {}),
          ...(label ? { label } : {}),
        });
        ids.push(id.hash);
        const entry = mine.get(id.hash);
        if (entry) entry.scene = name;
        spawned.push({ object: plan.object, id });
      } catch (err) {
        skipped.push({ object: plan.object, why: (err as Error).message });
      }
    }
    // N2b (#51 step 2): the scene's removals, hidden through the world node registry.
    const notes = [...read.notes];
    let removed = 0;
    let pending = 0;
    if (read.removals.length && options.edits === false) {
      notes.push(`${read.removals.length} removal${read.removals.length === 1 ? "" : "s"} of the game's own objects left out (edits: false)`);
    } else if (read.removals.length) {
      const hidden: string[] = [];
      sceneHidden.set(name, hidden);
      try {
        await invoke("nodes.start", {});
        for (const r of read.removals) {
          for (const id of [r.node, ...r.proxies]) {
            const res = (await invoke("nodes.visible", { id, visible: false })) as { done: boolean };
            hidden.push(id);
            if (id === r.node) (res.done ? removed++ : pending++);
          }
        }
      } catch (err) {
        notes.push(`removals not applied: ${(err as Error).message}`);
      }
    }
    return { name, spawned, skipped, notes, removed, pending, ms: Date.now() - started };
  },

  /**
   * Removes what {@link world.load} spawned for that scene, and shows again the game's objects
   * its removals hid. Resolves with how many spawned objects were removed.
   */
  async unload(name: string): Promise<number> {
    const ids = scenes.get(name) ?? [];
    scenes.delete(name);
    let n = 0;
    for (const hash of ids) if (await world.remove(hash).catch(() => false)) n += 1;
    const hidden = sceneHidden.get(name) ?? [];
    sceneHidden.delete(name);
    for (const id of hidden) await invoke("nodes.visible", { id, visible: true }).catch(() => null);
    return n;
  },

  /**
   * Places an entity. Cheap enough for once a frame, while the player drags it. For this
   * package's own spawns it also keeps the new place, so a respawn after an archive swap
   * puts the entity where it was moved to.
   *
   * **A person this package spawned** (#50) is moved by their AI's own teleport, as quests move
   * people, since their AI puts them back after any other move. In a workspot, they leave it
   * (the fast exit), are moved, and play it again at the new place, on the entry
   * {@link world.jumpWorkspot} last moved them to. That takes as long as leaving the workspot
   * (about 0.7 to 4 s in the test, with a brief T pose as it starts again, #46c), so move a
   * person when a drag ends, not on every frame; a move asked for while one runs replaces its
   * place, so the last one wins. The answer comes when the person stands at the new place.
   *
   * @example
   * ```ts
   * const { id } = await world.spawn({ record: "Character.CitizenRichMale", position, workspot });
   * await world.useWorkspot(id);
   * // later: a step aside, a quarter turn; the workspot plays again there
   * await world.move(id, { x: position.x + 1, y: position.y, z: position.z }, undefined, 90);
   * ```
   */
  async move(id: EntityId | string, position: WorldPoint, orientation?: WorldRotation, yaw?: number): Promise<boolean> {
    const turn = rotation(orientation, yaw);
    const own = mine.get(idOf(id).hash);
    if (own && isPerson(own.options)) return movePerson(own, position, turn);
    const moved = (await script("Move", idOf(id), vector(position), turn)) === true;
    const entry = moved ? mine.get(idOf(id).hash) : undefined;
    if (entry) entry.options = { ...entry.options, position: { ...position }, orientation: turn, yaw: undefined };
    return moved;
  },

  /** Removes an entity spawned with {@link world.spawn}. */
  async remove(id: EntityId | string): Promise<boolean> {
    const hash = idOf(id).hash;
    // Removed while a swap respawns it, or just after: the respawned copy goes too.
    const pending = respawning.get(hash);
    if (pending) pending.cancelled = true;
    const replaced = replacedBy.get(hash);
    if (replaced) {
      replacedBy.delete(hash);
      if (Date.now() - replaced.at <= REPLACED_KEEP_MS && mine.has(replaced.after.hash)) await removeSpawn(replaced.after).catch(() => false);
    }
    return removeSpawn(id);
  },

  /** Entity events for an entity spawned elsewhere (by its ID), as {@link world.on} delivers them. */
  async watch(id: EntityId | string): Promise<boolean> {
    return (await script("Watch", idOf(id))) === true;
  },

  /** The entity with this ID, or null if it is not in the world. */
  async entity(id: EntityId | string): Promise<GameRef | null> {
    return (await api.$static("GameInstance", "FindEntityByID", game.instance, idOf(id))) as GameRef | null;
  },

  /**
   * Installs REDnode's speaking slots into the game (experimental, #69): a few line ids registered
   * once, each with a fixed voice file path, played through a quest phase. **Restart the game after
   * it**: the game reads line ids only at its start. Needs the `bridge` and `archives` permissions.
   * Then {@link world.speak} says made lines with no restart.
   *
   * @example
   * ```ts
   * const r = await world.speakSetup({ slots: 4 });
   * console.log(`${r.slots.length} slots installed: restart the game`);
   * ```
   */
  async speakSetup(options?: import("./speak.js").SpeakSetupOptions): Promise<import("./speak.js").SpeakSetupResult> {
    return (await import("./speak.js")).speakSetup(options);
  },

  /**
   * A person this package spawned says a made line, with voice, lips and subtitle, while a written
   * workspot keeps their body (experimental, #69). The line is files on disk: a lip sync set with its
   * clip (REDcode's `makeLine` writes one) and the voice as a `.wem` (EDGEwave makes them). REDnode puts
   * them into a free slot, swaps it into the running game (about 110 ms) and plays it, answering when
   * the line's scene has ended. Needs {@link world.speakSetup} once, and a game restart after it. The
   * subtitle shows "…": a slot's text is fixed at the game's start.
   *
   * @example
   * ```ts
   * const { id } = await world.spawn({ record: "Character.mq306_angie", position, workspot });
   * await world.useWorkspot(id);
   * const r = await world.speak(id, { set: made.setFile, wem: made.wem, seconds: made.seconds });
   * console.log(r.ended ? `spoken in slot ${r.slot}` : "no end heard");
   * ```
   */
  async speak(person: EntityId | string, line: import("./speak.js").SpeakLine, options?: import("./speak.js").SpeakOptions): Promise<import("./speak.js").SpeakResult> {
    return (await import("./speak.js")).speakLine(person, line, options);
  },

  /**
   * Plays an effect (an `.effect` file in a mounted archive, one swapped in with `archives.reload` too) on an
   * entity or at a place, holds it, and ends it as asked (#76, experimental, from REDnode 0.103.0). On an
   * entity it attaches to a slot (`"Chest"` by default) and moves with them, or with `where: "spot"` stays
   * where they stood; it ends by itself after its own length (30 s at most), a set time, or when a status
   * effect's tag goes (`until: "Overheat"`), and a second after the entity dies unless `atDeath` says otherwise.
   * A save load ends every effect. Its owner, an empty entity REDnode spawns, goes when the package stops.
   * Rejects with the reason when it cannot start (the entity is gone, no handle for the path).
   *
   * In a quickhack's `onLand`, `target.playEffect(path, options)` does the same on the target.
   *
   * @example
   * ```ts
   * const fx = await world.playEffect("mymod\\fx\\blue_fire.effect", { at: { x, y, z }, until: { seconds: 5 } });
   * console.log(await fx.ended); // "time"
   *
   * const burn = await world.playEffect("mymod\\fx\\blue_fire.effect", { on: event.entityId, until: "Overheat" });
   * await burn.stop();
   * ```
   */
  async playEffect(path: string, options: import("./effects.js").PlayEffectOptions): Promise<import("./effects.js").PlayingEffect> {
    return (await import("./effects.js")).playEffect(path, options);
  },

  /**
   * Calls the handler for an entity event of REDnode's entities and watched ones.
   * The event has `entityId` and `entityType`. Returns a function that stops it.
   */
  on(name: EntityEventName, handler: (event: GameEvent) => void): () => void {
    return game.on<GameEvent>(name === "Entity/Attached" ? "Entity/AfterAttach" : name, handler);
  },
};
