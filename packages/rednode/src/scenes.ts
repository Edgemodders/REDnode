/**
 * Scenes: start one of a mod's own `.scene` files and hear when it ends (experimental, #69).
 *
 * A scene is started by a quest fact. The mod that ships the scene (written by EDGEquest's scene
 * writer, or REDnode's scene spike) adds a quest phase through ArchiveXL's `quest` key, which
 * waits for the fact, sets it back to 0, plays the scene, and sets `<fact>_done` to 1 when the
 * scene ends. ArchiveXL adds a phase when a save loads, so install the mod, then load a save.
 *
 * A scene line is the one way a person speaks with lips moving: voice, lips and subtitle come
 * from the scene, for a line whose string id is registered (a voice-over map and a subtitle map
 * entry). The people a scene finds in the world by a tag must be there before it starts: a line
 * whose speaker the scene has not got crashes the game. So {@link scenes.play} refuses to start
 * while any person named in `people` is missing.
 *
 * @module
 */

import { quests } from "./quests.js";
import { transport } from "./transport.js";
import { world, type EntityId } from "./world.js";

/** Options for {@link scenes.play}. */
export interface ScenePlayOptions {
  /**
   * The people the scene finds in the world (spawned with the scene's tag through
   * `world.spawn({ tags })`). Each must be in the world, or the call refuses before anything starts.
   */
  people?: (EntityId | string)[];
  /** How long to wait for the scene's end, in ms. Default 120 000. */
  timeoutMs?: number;
  /** How long the phase may take to start it, in ms. Default 3000. */
  startMs?: number;
}

/** What {@link scenes.play} answers. */
export interface ScenePlayResult {
  /** True when the phase said the scene ended (`<fact>_done` set). */
  ended: boolean;
  /** From the fact set to the end, or to the time out, in ms. */
  ms: number;
  /** Why it did not end: `"timeout"`. */
  why?: "timeout";
}

const playing = new Set<string>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Start a mod's own scenes and wait for their end (experimental, #69).
 *
 * @example
 * ```ts
 * import { scenes, world } from "rednode";
 *
 * // A person the scene finds by its tag, standing in a written workspot.
 * const { id } = await world.spawn({ record: "Character.mq306_angie", position, tags: ["mymod_angie"], workspot });
 * await world.useWorkspot(id);
 * // Her line, with voice, lips and subtitle; her body stays on the workspot.
 * const r = await scenes.play("mymod_angie_line_1", { people: [id] });
 * if (!r.ended) console.log("the scene did not end in time");
 * ```
 */
export const scenes = {
  /**
   * Sets the scene's fact and resolves when the phase sets `<fact>_done`, or at `timeoutMs`.
   *
   * Refuses, without starting anything, when a person in `people` is not in the world, when the
   * same fact is still playing from this package, or when the phase does not take the fact within
   * `startMs` (the mod is not installed, or no save was loaded since it was). Setting a fact
   * changes the player's save, like {@link quests.setFact}.
   */
  async play(fact: string, options: ScenePlayOptions = {}): Promise<ScenePlayResult> {
    if (!fact) throw new Error("scenes.play: name the scene's fact");
    if (playing.has(fact)) throw new Error(`scenes.play: ${fact} is still playing: wait for its end (a person is in one scene at a time)`);
    for (const id of options.people ?? []) {
      if (!(await world.entity(id))) {
        throw new Error(`scenes.play: a person the scene needs is not in the world (${typeof id === "string" ? id : id.hash}): not started, since a scene line whose speaker is missing crashes the game`);
      }
    }
    const done = `${fact}_done`;
    const timeoutMs = options.timeoutMs ?? 120000;
    const startMs = options.startMs ?? 3000;
    playing.add(fact);
    let ended: () => void = () => {};
    const endSeen = new Promise<void>((resolve) => (ended = resolve));
    let stop: (() => Promise<void>) | null = null;
    try {
      await quests.setFact(done, 0);
      stop = await quests.watch([done], ({ value }) => {
        if (value >= 1) ended();
      });
      const t0 = Date.now();
      await quests.setFact(fact, 1);
      // The phase sets the fact back to 0 as it starts the scene.
      while ((await quests.fact(fact)) !== 0) {
        if (Date.now() - t0 > startMs) {
          await quests.setFact(fact, 0);
          throw new Error(`scenes.play: no phase took ${fact} within ${startMs} ms: is the scene's mod installed, and was a save loaded after installing it?`);
        }
        await wait(100);
      }
      // #79: the host keeps these people while the scene runs, even if this package stops (a line
      // whose speaker is removed mid-line crashed the game), and removes them once it ends.
      const ids = (options.people ?? []).map((id) => (typeof id === "string" ? id : String(id.hash)));
      void transport().call("scene.track", { fact, done, people: ids }).catch(() => undefined);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = await Promise.race([endSeen.then(() => false), new Promise<boolean>((r) => (timer = setTimeout(() => r(true), timeoutMs)))]);
      clearTimeout(timer);
      return timedOut ? { ended: false, ms: Date.now() - t0, why: "timeout" } : { ended: true, ms: Date.now() - t0 };
    } finally {
      playing.delete(fact);
      void transport().call("scene.untrack", { fact }).catch(() => undefined);
      if (stop) await stop().catch(() => undefined);
    }
  },
};
