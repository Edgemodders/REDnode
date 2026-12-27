// Effects played on a person or at a place, held and ended by REDnode (#76, for EDGEhack's Visuals and EDGEfx).
//
// An effect's handle from the effects system is lost before the next call (EDGEfx's finding), so the game's own
// "play effect" operation spawns it and keeps the handle: an empty, invisible entity spawned at the spot owns a
// `PlayEffectDeviceOperation` with the effect in its VFXs, then `Execute(entity)`; `GetFxInstance(name)` gives the
// handle for `AttachToSlot` and `Kill`. Taken from EDGEhack's H7.1 spike, which passed in the game on 2026-12-23
// (EDGEhack's docs/testing.md, "H7.1 Visuals spike"): it plays 29 to 34 ms after the call, attaching to `Chest`
// follows a running person, a status effect's tag tells when a burn ends, a death is seen at once, a save load ends
// every effect with nothing left behind, and the game's lookup can miss a person who is still there for a moment.
//
// The empty entity is one of the package's own spawns, so REDnode removes it when the package stops, crashes or is
// hot reloaded. Removing it does not end an effect still playing (the owner's test, 2026-12-27: a fire with no end
// stayed after the Console stopped), so each effect is also told to the host (fx.track), which kills a stopped
// package's effects itself through the operation's handle.
import { api } from "./api.js";
import { transport } from "./transport.js";

/** A live game object whose methods are called by name (the game's own: GetWorldPosition, GetFxInstance, Kill and the rest). */
type GameRef = { [method: string]: (...args: any[]) => Promise<any> };
import { world, type EntityId, type WorldPoint } from "./world.js";

const EMPTY = "base\\quest\\minor_quests\\mq061\\entities\\mq061_empty_entity.ent";
const LONGEST = 30; // seconds: "own" ends after this, in case the effect loops
const WATCH_MS = 250;
const MISSES = 4; // a person not found for a whole second has left the world

/** Where and how long an effect plays. */
export interface PlayEffectOptions {
  /** A place in the world. Give this or `on`. */
  at?: WorldPoint;
  /** An entity to play it on (an id from `world.spawn`, a hash string, or a game event's `entityId`). */
  on?: EntityId | string;
  /**
   * With `on`: `"target"` attaches it to a slot of the entity, so it moves with them (the default); `"spot"` plays
   * it where the entity stands when it starts, and it stays there.
   */
  where?: "target" | "spot";
  /** With `on` and `where: "target"`: the slot to attach to. Default `"Chest"` (tried in the game); others are unverified. */
  slot?: string;
  /** With `at`, or `where: "spot"`: metres above the point or the feet. Default 0 with `at`, 1 with `on`. */
  height?: number;
  /**
   * When it ends by itself: a status effect's tag on the entity (`"Overheat"`: it ends when the burn does),
   * `{ seconds }`, or `"own"`: its own length, ended after 30 s at most in case it loops. Default `"own"`.
   */
  until?: string | { seconds: number } | "own";
  /** With `on`: seconds it plays on after the entity dies (at least 1), or `"on"` to keep its other ending. Default 1. */
  atDeath?: number | "on";
}

/** A playing effect. */
export interface PlayingEffect {
  /** The effect's game path. */
  readonly path: string;
  /** Ends it now: the effect killed, its owner removed. Safe to call twice. */
  stop(): Promise<void>;
  /** Resolves with why it ended: `"stopped"`, `"time"`, `"own length"`, `"status ended"`, `"death"`, `"gone"`, `"failed"`. */
  readonly ended: Promise<string>;
}

let count = 0;
const playing = new Set<{ end: (why: string) => Promise<void> }>();

async function placeOf(entity: GameRef): Promise<WorldPoint> {
  const p = (await entity.GetWorldPosition()) as { X: number; Y: number; Z: number } | null;
  if (!p || ![p.X, p.Y, p.Z].every(Number.isFinite)) throw new Error("the game gave no place for the entity");
  return { x: p.X, y: p.Y, z: p.Z };
}

const idOf = (on: EntityId | string): EntityId | string => (typeof on === "string" ? { hash: on } : on);

/** Plays an effect; see {@link world.playEffect}. */
export async function playEffect(path: string, options: PlayEffectOptions): Promise<PlayingEffect> {
  if (typeof path !== "string" || !path.trim()) throw new Error("world.playEffect: give the effect's game path, such as \"mymod\\\\fx\\\\blue_fire.effect\"");
  if (!options || (!options.at && !options.on) || (options.at && options.on)) throw new Error("world.playEffect: give one of `at` (a place) or `on` (an entity)");
  const until = options.until ?? "own";
  if (typeof until === "object" && !(until.seconds > 0)) throw new Error("world.playEffect: `until: { seconds }` needs a number of seconds above 0");
  const atDeath = options.atDeath ?? 1;
  if (atDeath !== "on" && !(typeof atDeath === "number" && atDeath >= 1)) throw new Error('world.playEffect: `atDeath` is a number of seconds, at least 1, or "on"');

  const target = options.on ? ((await world.entity(idOf(options.on))) as unknown as GameRef | null) : null;
  if (options.on && !target) throw new Error("world.playEffect: the entity is not in the world");
  const where = options.on ? (options.where ?? "target") : "spot";
  const base = options.at ?? (await placeOf(target!));
  const height = options.height ?? (options.on ? 1 : 0);
  const name = `rednode_fx_${++count}`;

  const { id: ownerId } = await world.spawn({ template: EMPTY, position: { x: base.x, y: base.y, z: base.z + height }, yaw: 0, ground: false });
  let fx: GameRef | null = null;
  let op: GameRef | null = null;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watch: ReturnType<typeof setInterval> | undefined;
  let resolveEnded!: (why: string) => void;
  const ended = new Promise<string>((ok) => (resolveEnded = ok));
  const handle = async () => (fx ??= op ? ((await op.GetFxInstance(name).catch(() => null)) as GameRef | null) : null);
  const one = {
    async end(why: string) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(watch);
      playing.delete(one);
      void transport().call("fx.untrack", { name }).catch(() => undefined);
      const h = await handle();
      if (h) await h.Kill().catch(() => undefined);
      await world.remove(ownerId).catch(() => false);
      resolveEnded(why);
    },
  };
  playing.add(one);
  try {
    const owner = await world.entity(ownerId);
    if (!owner) throw new Error("the empty object that owns the effect was not made");
    op = (await api.$new("PlayEffectDeviceOperation", {
      VFXs: [{ vfxName: name, vfxResource: { effect: path }, size: 1, operationType: "START" }],
    })) as GameRef;
    await op.Execute(owner);
    // The host ends it if this package stops before it does (a stopped package cannot run end()).
    void transport().call("fx.track", { name, op: (op as unknown as { $ref: number }).$ref }).catch(() => undefined);
    if (target && where === "target") {
      const h = await handle();
      if (!h) throw new Error("the game gave no handle for the effect (is the path right, and its archive installed?)");
      await h.AttachToSlot(target, "Transform", options.slot ?? "Chest");
    }
  } catch (err) {
    await one.end("failed");
    throw new Error(`world.playEffect: ${(err as Error).message}`);
  }

  const seconds = until === "own" ? LONGEST : typeof until === "object" ? until.seconds : undefined;
  if (seconds) timer = setTimeout(() => void one.end(until === "own" ? "own length" : "time"), seconds * 1000);
  if (options.on) {
    const tag = typeof until === "string" && until !== "own" ? until : undefined;
    let misses = 0;
    let dead = false;
    watch = setInterval(async () => {
      if (done) return;
      const person = (await world.entity(idOf(options.on!)).catch(() => null)) as unknown as GameRef | null;
      if (!person) {
        if (++misses >= MISSES) void one.end("gone");
        return;
      }
      misses = 0;
      if (!dead && (await (person.IsDead?.() as Promise<boolean> | undefined)?.catch(() => false))) {
        dead = true;
        if (atDeath !== "on") {
          clearTimeout(timer);
          timer = setTimeout(() => void one.end("death"), atDeath * 1000);
        }
      }
      if (tag) {
        const on = await (api as any).StatusEffectSystem.ObjectHasStatusEffectWithTag(person, tag).catch(() => undefined);
        if (on === false) void one.end("status ended");
      }
    }, WATCH_MS);
  }
  return { path, stop: () => one.end("stopped"), ended };
}

/** Stops every effect this package plays (used by its own clean-up; REDnode also removes their owners when it stops). */
export async function stopAllEffects(): Promise<number> {
  const all = [...playing];
  await Promise.all(all.map((one) => one.end("stopped")));
  return all.length;
}
