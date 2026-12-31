/**
 * Tier 2 API: asynchronous mods and overlay apps.
 *
 * Events flow out of the game, queries and commands flow in. Nothing here
 * blocks the game thread: a query is answered on the game thread between
 * frames, and the promise resolves after that.
 *
 * The same calls work in a Node mod and in an overlay app, and give the same
 * answers.
 *
 * @module
 */

import { api } from "./api.js";
import { currentLanguage, startText, type Language } from "./i18n.js";
import { cleanError, transport, type HostMessage } from "./transport.js";
import { tweakdb } from "./tweakdb.js";

/** Stops a subscription made with {@link Game.on} or {@link Game.onState}. */
export type Unsubscribe = () => void;

/**
 * Handles one game event. May be async: the game never waits for it.
 *
 * @typeParam T - The event payload.
 */
export type EventHandler<T = unknown> = (event: T) => void | Promise<void>;

/** A position in the game world, in meters. */
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/** A game event, as sent by the REDnode plugin. */
export interface GameEvent {
  /** The event name, for example `"PlayerPuppet.OnGameAttached"`. */
  name: string;
  /** A number sent with the event. */
  value: number;
  /** The plugin's frame counter when the event was sent. */
  frame: number;
  /** For entity events (see {@link world}): the entity's ID hash, as a string. */
  entityId?: string;
  /** For entity events: the entity's class, for example `"gameObject"`. */
  entityType?: string;
  /** For entity events a script sends with a text (`REDnode_EntityText`), such as {@link quickhacks}'s: the text. */
  text?: string;
  /** For the `"language"` event: the game's new interface language, such as `"fr-fr"`. */
  language?: string;
}

/**
 * The `"combat"` event (#61): V's combat state changed, as the game itself sees it (its own
 * listener on the player state machine's Combat value). Sent only when it changes; nothing is
 * sent while it stays the same.
 *
 * @example
 * ```ts
 * game.on<CombatEvent>("combat", (e) => console.log(e.inCombat ? "Fight!" : "Calm again"));
 * ```
 */
export interface CombatEvent extends GameEvent {
  /** True when V entered combat, false when V left it (stealth counts as out of combat). */
  inCombat: boolean;
}

/** Who downed a person, for {@link NpcDownedEvent}. Unverified for every case: see docs/world.md, "Fight events (#61)". */
export type DownedBy = "player" | "companion" | "other" | "none";

/**
 * The `"npcDowned"` event (#61): a person was defeated or killed, sent from the two places the
 * game finds and rewards the killer. Every person: gangers, police, civilians, drones and
 * mechs. One event each for defeated and for killed, so a person defeated and then finished off
 * sends two (the same `entity`); count by `entity` to count people. People placed in the
 * world already down (a body at a crash site) send one `"by none"` event as they stream in,
 * after each load too: keep to `byPlayer` to count V's fights.
 *
 * @example
 * ```ts
 * game.on<NpcDownedEvent>("npcDowned", (e) => {
 *   if (e.byPlayer && e.affiliation === "Factions.Maelstrom") console.log("V downed a Maelstrom ganger");
 * });
 * ```
 */
export interface NpcDownedEvent extends GameEvent {
  /** The person's entity id hash, as a string: the same as `entityId`, for further {@link api} calls while they are still there. */
  entity: string;
  /** The person's character record, such as `"Character.maelstrom_grunt1_melee1_baseball_ma"`, or its `"0x..."` id when REDnode does not know its name. */
  record: string | null;
  /**
   * The record of the person's affiliation, such as `"Factions.Maelstrom"` or
   * `"Factions.MaelstromAndroid"`, the same in every language; `null` when they have none.
   * When REDnode does not know the name it is the `"0x..."` id: compare with `tweakdb.id(...)`.
   */
  affiliation: string | null;
  /**
   * True when the game killed them; false when it left them in its defeated state: down on the
   * ground, often still moving, and able to be finished off (which then sends a second event
   * with `killed: true`). Which one comes depends on the damage: in the first test one Overheat
   * left its target defeated, Contagion and then Overheat killed. Non-lethal takedowns are
   * defeated too. Count both as downed.
   */
  killed: boolean;
  /** True when V downed them, by any means the game credits to V, or one of V's companions or drones did. */
  byPlayer: boolean;
  /** Who the game credits: V, a companion of V's, someone else, or nobody found. */
  by: DownedBy;
}

/** The record id from the script: its debug name when the game has one, else its number. */
function recordName(name: unknown, number: unknown, guess?: string): string | null {
  if (typeof name === "string" && name && !name.startsWith("<")) return name;
  if (typeof number !== "string" || !/^\d+$/.test(number) || number === "0") return null;
  const id = `0x${BigInt(number).toString(16).toUpperCase().padStart(16, "0")}`;
  if (guess) {
    const key = (s: string) => BigInt(s) & ((1n << 40n) - 1n);
    if (key(tweakdb.id(guess)) === key(id)) return guess;
  }
  return tweakdb.name(id) ?? id;
}

/** Adds the named fields of REDnode's own game events (#61) to a parsed event. */
function addFightFields(e: GameEvent): void {
  if (e.name === "combat") {
    (e as CombatEvent).inCombat = e.value === 1;
    return;
  }
  if (e.name !== "npcDowned" || typeof e.text !== "string") return;
  let t: Record<string, unknown> = {};
  try {
    t = JSON.parse(e.text) as Record<string, unknown>;
  } catch {
    // an older or broken script: only the entity is known
  }
  const d = e as NpcDownedEvent;
  d.entity = e.entityId ?? "";
  d.record = recordName(t.record, t.recordId);
  const aff = typeof t.affiliationEnum === "string" && t.affiliationEnum ? `Factions.${t.affiliationEnum}` : undefined;
  d.affiliation = recordName(t.affiliation, t.affiliationId, aff);
  d.killed = t.killed === true;
  const by = String(t.by ?? "none");
  d.by = (["player", "companion", "other", "none"].includes(by) ? by : "none") as DownedBy;
  d.byPlayer = d.by === "player" || d.by === "companion";
}

/** What the game is showing, and whether REDnode is linked to it. */
export interface GameState {
  /** True while the overlay host is linked to the game. All other fields are false when it is not. */
  connected: boolean;
  /** A game menu is open: inventory, map, pause menu and so on. */
  menu: boolean;
  /** Photo mode is on. */
  photoMode: boolean;
  /** A scene that takes control of V, such as a cutscene. The threshold is unverified. */
  scene: boolean;
  /** The main menu, before a save is loaded. */
  mainMenu: boolean;
  /**
   * V is in the world: a save has loaded and no other load has started. False while the
   * game starts, at the main menu and from the moment a load starts, from the pause menu
   * too. Call the game's world systems (time, weather, districts, quests) only while it
   * is true: {@link api} refuses them while it is false, since some crash the game before
   * the world exists. {@link Game.onState} tells when it changes. From REDnode 0.47.0.
   */
  world: boolean;
  /** The game's pause menu (Esc in the world) is open, its Save, Load and Settings pages too. `menu` is also true then. From REDnode 0.67.2. */
  pauseMenu: boolean;
  /**
   * The game shows a loading screen: a load (from the main menu or in a game, when
   * {@link GameState.world} is false) or fast travel's loading screen, where V stays in the
   * world. From REDnode 0.107.0; the fast travel part is unverified.
   */
  loading: boolean;
  /** The overlay's input mode, switched with F10. */
  overlay: "passive" | "interactive" | "hidden";
  /**
   * Who made the overlay's last change of mode: `"package"` for a package's {@link ui.takeMouse}
   * and its give-back, `"player"` for F10, Esc, a click away and the rest. From REDnode 0.102.0
   * (older hosts: `"player"`).
   */
  overlayBy: "package" | "player";
  /** The package that has the mouse through {@link ui.takeMouse} now, or null. From REDnode 0.102.0. */
  mouse: string | null;
}

/** The player character, V. */
export interface Player {
  /**
   * Reads V's position in the world.
   *
   * Rejects at the main menu and while a save loads, when there is no player.
   *
   * @example
   * ```ts
   * const { x, y, z } = await game.player.position();
   * console.log(`V is at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`);
   * ```
   */
  position(): Promise<Vector3>;

  /**
   * Reads V's health, in health points. Built on {@link api}: the stat pools
   * system's `Health` pool.
   *
   * @example
   * ```ts
   * const hp = await game.player.getHealth();
   * ```
   */
  getHealth(): Promise<number>;

  /**
   * Sets V's health, in health points. Applied by the game on its next update.
   *
   * @param value - New health points. The game caps it at V's maximum.
   *
   * @example
   * ```ts
   * await game.player.setHealth(1); // one hit from death
   * ```
   */
  setHealth(value: number): Promise<void>;

  /**
   * Moves V: to a position (`yaw` in degrees, 0 by default), to a world node by its
   * reference (`"#name"` as quest files give it, `"$/…"`, or its hash as a string; through the
   * game's TeleportToNode, which needs the node streamed in), or to a journal entry's map pin by
   * its path, found even when far away (see `world.place`; needs REDbridge). Journal paths since
   * REDnode 0.82.0.
   *
   * @example
   * ```ts
   * const here = await game.player.position();
   * await game.player.teleport({ ...here, z: here.z + 20 }); // a drop from 20 m
   * await game.player.teleport({ journal: "points_of_interest/safehouses/judys_apartment" });
   * ```
   */
  teleport(to: { x: number; y: number; z: number; yaw?: number } | { nodeRef: string } | { journal: string }): Promise<void>;

  /**
   * V's body, as chosen in character creation: `"wa"` (the feminine body) or `"ma"` (the
   * masculine one), the two letters the game's own file names use, such as a workspot or a
   * garment made for one body. Read from the game's `GetResolvedGenderName` (#47).
   *
   * @example
   * ```ts
   * const body = await game.player.body();
   * const workspot = `my_mod\\workspots\\wave_${body}.workspot`;
   * ```
   */
  body(): Promise<"wa" | "ma">;

  /**
   * Puts items in V's inventory by their TweakDB id, as Cyber Engine Tweaks'
   * `Game.AddToInventory` does. Built on the transaction system's `GiveItemByTDBID`.
   * Rejects when there is no such record, so a typo is not given as an empty item.
   *
   * @param id - The item's record, such as `"Items.Pants_01_basic_01"`.
   * @param count - How many, 1 by default.
   *
   * @example
   * ```ts
   * await game.player.addItem("Items.Pants_01_basic_01");
   * await game.player.addItem("Items.money", 5000); // eddies
   * ```
   */
  addItem(id: string, count?: number): Promise<void>;

  /**
   * Takes items out of V's inventory by their TweakDB id. Resolves with whether the
   * game took any. Built on the transaction system's `RemoveItemByTDBID`.
   *
   * @param id - The item's record, such as `"Items.Pants_01_basic_01"`.
   * @param count - How many, 1 by default.
   *
   * @example
   * ```ts
   * await game.player.removeItem("Items.money", 100);
   * ```
   */
  removeItem(id: string, count?: number): Promise<boolean>;
}

/** The game's audio. */
export interface Audio {
  /**
   * Plays a game sound event, the way the game plays its UI sounds.
   *
   * Sound event names are listed in the game's audio data. These are tested:
   * `ui_menu_onpress`, `ui_menu_hover`, `ui_loot_take_all`. The Overlay apps guide lists more.
   *
   * @param name - The sound event name.
   *
   * @example
   * ```ts
   * await game.audio.play("ui_menu_onpress");
   * ```
   */
  play(name: string): Promise<void>;
}

/**
 * One of the player's saves, as {@link Game.saves} lists it. The name and index come from the
 * game; the rest is read from the save's folder (`metadata.9.json`). A save whose folder has no
 * readable details has only `index`, `name`, `type` and `details: false`.
 */
export interface SaveInfo {
  /** Its place in the game's list, newest first: what {@link Game.load} takes. A new save shifts every index. */
  index: number;
  /** The save's name and folder, such as `ManualSave-3`. */
  name: string;
  /** `auto`, `manual`, `quick`, `point of no return` or `end game`. */
  type: string;
  /** When it was saved, as local time (`2026-11-30T14:40:12`). */
  time?: string;
  /** Where V was, in the game's language, such as `Watson`. */
  location?: string | null;
  /** The location's text key, such as `LocKey#94156`. */
  locationKey?: string | null;
  /** The tracked quest, in the game's language. */
  quest?: string | null;
  /** The tracked quest's text key. */
  questKey?: string | null;
  /** The tracked journal entry's path, such as `quests/meta/02_sickness/q115/02_meet_hanako`. */
  questEntry?: string | null;
  /** V's level. */
  level?: number;
  /** V's street cred. */
  streetCred?: number;
  /** Play time in seconds. */
  playTime?: number;
  /** `Corporate`, `Nomad` or `StreetKid`. */
  lifePath?: string | null;
  /** V's body, `wa` or `ma`, as {@link Player.body} says it. */
  body?: "wa" | "ma" | null;
  /** The difficulty, such as `VeryHard`. */
  difficulty?: string | null;
  /** The game version it was saved with, such as `2.5`. */
  version?: string | null;
  /** True when the game marks it modded. */
  modded?: boolean;
  /** The point of no return's save. */
  pointOfNoReturn?: boolean;
  /** A save after the game's ending. */
  endGame?: boolean;
  /** The playthrough it belongs to. */
  playthrough?: string | null;
  /** Where V stood. */
  position?: Vector3 | null;
  /** False when the save's folder had no readable details. */
  details?: false;
  /** The size of the save's data (`sav.dat`) in bytes, or null when it is not there. */
  size?: number | null;
  /** The full path of the game's own picture of the save (`screenshot.png`, 456 x 256), or null. */
  screenshot?: string | null;
}

/** What {@link Game.save} answers. */
export interface SaveMadeResult {
  /** The new save's name, such as `"ManualSave-12"`. */
  save: string;
  /** Seconds from the call until the game had saved and listed it. */
  seconds: number;
}

/** What {@link Game.deleteSave} answers. */
export interface SaveDeletedResult {
  /** The deleted save's name. */
  deleted: string;
  /** Its index in the game's list just before the delete. */
  index: number;
}

/** What {@link Game.saves} answers. */
export interface SaveList {
  /** How many saves the game has. */
  count: number;
  /** The saves asked for, newest first. */
  saves: SaveInfo[];
}

/** Which save {@link Game.load} loads, and how long it waits. */
export type SaveTarget = ({ save: string | number } | { last: true }) & {
  /** Wait until V is in the world (true by default). */
  wait?: boolean;
  /** Seconds to wait, 5 to 600 (120 by default). */
  timeout?: number;
};

/** What {@link Game.load} answers. */
export interface SaveLoadResult {
  /** The save's name, or null for the quick load in a game, which the game does not name. */
  save: string | null;
  /** Its index, or null for the quick load in a game. */
  index: number | null;
  /** Where the load was called from. */
  from: "main menu" | "game";
  /** True once V is in the world. */
  loaded?: true;
  /** Seconds from the call until V was in the world. */
  seconds?: number;
  /** True when called with `wait: false`: the load has started. */
  loading?: true;
}

/** Entry point for Tier 2 mods and overlay apps. Use the {@link game} instance. */
export interface Game {
  /**
   * Subscribes to a game event.
   *
   * Events are named by the game class and method that raise them, such as
   * `"PlayerPuppet.OnGameAttached"`, at the main menu and on every save load. REDnode's own
   * events have short names: `"combat"` ({@link CombatEvent}: V's combat state changed) and
   * `"npcDowned"` ({@link NpcDownedEvent}: a person defeated or killed, with their
   * affiliation and whether V did it), sent by the game as they happen, never polled.
   *
   * @typeParam T - The event payload.
   * @param name - Event name, for example `"PlayerPuppet.OnGameAttached"`.
   * @param handler - Called for every occurrence. The game does not wait for it.
   * @returns A function that stops the subscription.
   *
   * @example
   * ```ts
   * const stop = game.on("PlayerPuppet.OnGameAttached", async () => {
   *   console.log("A save was loaded");
   * });
   * ```
   */
  on<T = GameEvent>(name: string, handler: EventHandler<T>): Unsubscribe;

  /**
   * The interface language the player chose in the game: its own name (`"fr-fr"`) and the
   * standard tag (`"fr-FR"`) for `Intl`. `game.on("language", …)` hears a change, with the new
   * name in the event's `language`.
   *
   * @example
   * ```ts
   * const { tag } = await game.language();
   * const eddies = new Intl.NumberFormat(tag).format(123456);
   * ```
   */
  language(): Promise<Language>;

  /**
   * Reads what the game is showing: menus, photo mode, scenes, the main menu.
   *
   * @example
   * ```ts
   * const s = await game.state();
   * if (s.world) console.log("V is in the world");
   * ```
   */
  state(): Promise<GameState>;

  /**
   * Calls a handler whenever the game state changes, and once at the start
   * with the current state.
   *
   * @example
   * ```ts
   * game.onState((s) => console.log(s.menu ? "menu open" : "menu closed"));
   *
   * // Read the world only while V is in it.
   * let reading: ReturnType<typeof setInterval> | undefined;
   * game.onState((s) => {
   *   if (s.world && !reading) reading = setInterval(readWeather, 1000);
   *   if (!s.world && reading) {
   *     clearInterval(reading);
   *     reading = undefined;
   *   }
   * });
   * ```
   */
  onState(handler: EventHandler<GameState>): Unsubscribe;

  /**
   * The player's saves, newest first, at the main menu or in a game. Names and order come from
   * the game's own list (as its Load menu has them), the details from each save's folder, with
   * the location and quest in the game's language. Needs no permission.
   *
   * @param options - `limit`: how many, from the newest (all when left out).
   *
   * @example
   * ```ts
   * const { count, saves } = await game.saves({ limit: 5 });
   * for (const s of saves) console.log(s.name, s.location, `level ${s.level}`);
   * ```
   */
  saves(options?: { limit?: number }): Promise<SaveList>;

  /**
   * Loads a save: by its name or index from {@link Game.saves}, or the last save with
   * `{ last: true }` (the game's Continue at the main menu, its quick load in a game). Works from
   * the main menu and from a game, modded saves included, with no mod check. The game the player
   * is in is left, and what was not saved is lost, so the package needs the **saves** permission,
   * allowed in the Mod Manager. Waits until V is in the world unless `wait` is false. Game objects
   * a package holds die with the load.
   *
   * @example
   * ```ts
   * const r = await game.load({ save: "ManualSave-3" });
   * console.log(`In the world ${r.seconds} s after the call`);
   *
   * await game.load({ last: true }); // the game's Continue
   * ```
   */
  load(target: SaveTarget): Promise<SaveLoadResult>;

  /**
   * Saves the game V is in as a new manual save, as the game's Save menu does, and answers with
   * its name once the game has written it. Refused at the main menu, while the game does not
   * allow saving (in combat, in some scenes; the reasons are in the error), and when the game has
   * no free manual save slot. Needs the **saves** permission.
   *
   * @example
   * ```ts
   * const { save } = await game.save();
   * const made = (await game.saves({ limit: 3 })).saves.find((s) => s.name === save);
   * console.log(save, made?.screenshot);
   * ```
   */
  save(): Promise<SaveMadeResult>;

  /**
   * Deletes a save from the game, by its name, as the game's Load menu deletes one: it is gone
   * from the game's list and its folder, and cannot be brought back. Afterwards REDnode reads
   * the list again, and throws if the save is still there or any other save went too. Works at
   * the main menu and in a game. Needs the **saves** permission; ask the player first.
   *
   * @example
   * ```ts
   * await game.deleteSave({ save: "ManualSave-3" });
   * ```
   */
  deleteSave(target: { save: string }): Promise<SaveDeletedResult>;

  /**
   * Calls a bridge method by name. The typed calls such as
   * {@link Player.position} are built on it.
   *
   * @typeParam T - The result type.
   * @param method - For example `"player.position"`.
   * @param params - The method's parameters, if any.
   *
   * @example
   * ```ts
   * const info = await game.call<{ frame: number }>("game.info");
   * ```
   */
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;

  /** The player character. */
  readonly player: Player;

  /** The game's audio. */
  readonly audio: Audio;

  /**
   * The game instance, for the many game functions whose first argument is a
   * `GameInstance`.
   *
   * @example
   * ```ts
   * const stats = await api.GameInstance.GetStatsSystem(game.instance);
   * ```
   */
  readonly instance: Record<string, never>;
}

const instance: Record<string, never> = Object.freeze({}) as Record<string, never>;

async function player() {
  const p = await api.GetPlayer(instance);
  if (!p) throw new Error("No player. Load a save first.");
  return p;
}

// The player's id for stat systems: Cast<StatsObjectID>(player.GetEntityID()).
async function playerStatsId() {
  const id = await (await player()).GetEntityID();
  return (await api.$call("Cast;EntityID;StatsObjectID", id)) as Record<string, unknown>;
}

async function call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  try {
    return (await transport().call(method, params)) as T;
  } catch (err) {
    throw cleanError(err);
  }
}

function toState(raw: Record<string, unknown> | undefined): GameState {
  const s = (raw ?? {}) as Partial<GameState>;
  const connected = !!s.connected;
  return {
    connected,
    menu: connected && !!s.menu,
    photoMode: connected && !!s.photoMode,
    scene: connected && !!s.scene,
    mainMenu: connected && !!s.mainMenu,
    world: connected && !!s.world,
    pauseMenu: connected && !!s.pauseMenu,
    loading: connected && (s.loading === undefined ? !s.world : !!s.loading),
    overlay: s.overlay ?? "passive",
    overlayBy: s.overlayBy === "package" ? "package" : "player",
    mouse: typeof s.mouse === "string" ? s.mouse : null,
  };
}

function listen(fn: (m: HostMessage) => void): Unsubscribe {
  return transport().listen(fn);
}

/**
 * The running game, as seen from a Tier 2 mod or an overlay app.
 *
 * @example
 * ```ts
 * import { game } from "rednode";
 *
 * game.on("PlayerPuppet.OnGameAttached", async () => {
 *   const p = await game.player.position();
 *   console.log("Loaded at", p);
 * });
 * ```
 */
export const game: Game = {
  on<T>(name: string, handler: EventHandler<T>) {
    return listen((m) => {
      if (m.event === "game" && m.name === name) {
        const e: GameEvent = { name: String(m.name), value: Number(m.value), frame: Number(m.frame) };
        if (typeof m.entityId === "string") e.entityId = m.entityId;
        if (typeof m.entityType === "string") e.entityType = m.entityType;
        if (typeof m.text === "string") e.text = m.text;
        if (typeof m.language === "string") e.language = m.language;
        addFightFields(e);
        void handler(e as T);
      }
    });
  },
  async language() {
    await startText();
    return currentLanguage();
  },
  async state() {
    const s = await transport().state();
    return toState(s.game as Record<string, unknown>);
  },
  onState(handler) {
    let stopped = false;
    let last = "";
    const deliver = (s: GameState) => {
      const key = JSON.stringify(s);
      if (stopped || key === last) return;
      last = key;
      void handler(s);
    };
    const stop = listen((m) => {
      if (m.event === "state") deliver(toState(m.state as Record<string, unknown>));
    });
    void game.state().then(deliver);
    return () => {
      stopped = true;
      stop();
    };
  },
  saves(options) {
    return call<SaveList>("saves.list", options?.limit ? { limit: options.limit } : {});
  },
  load(target) {
    return call<SaveLoadResult>("saves.load", { ...target });
  },
  save() {
    return call<SaveMadeResult>("saves.save", {});
  },
  deleteSave(target) {
    return call<SaveDeletedResult>("saves.delete", { save: target?.save });
  },
  call,
  instance,
  player: {
    async position() {
      const v = await (await player()).GetWorldPosition();
      return { x: v.X, y: v.Y, z: v.Z };
    },
    async getHealth() {
      const pools = await api.GameInstance.GetStatPoolsSystem(instance);
      return pools!.GetStatPoolValue(await playerStatsId(), "Health", false);
    },
    async setHealth(value: number) {
      const pools = await api.GameInstance.GetStatPoolsSystem(instance);
      await pools!.RequestSettingStatPoolValue(await playerStatsId(), "Health", value, api.$null, false); // no instigator, as the game's scripts do
    },
    async body() {
      const name = String(await (await player()).GetResolvedGenderName());
      if (name === "Female") return "wa";
      if (name === "Male") return "ma";
      throw new Error(`body: the game answered "${name}", not Female or Male: load a save first`);
    },
    async teleport(to) {
      if ("journal" in to) {
        await transport().call("player.teleportTo", { journal: to.journal });
        return;
      }
      const facility = (await api.GameInstance.GetTeleportationFacility(instance)) as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      > | null;
      if (!facility) throw new Error("teleport: no teleportation facility: load a save first");
      const p = await player();
      if ("nodeRef" in to) await facility.TeleportToNode(p, to.nodeRef);
      else await facility.Teleport(p, { X: to.x, Y: to.y, Z: to.z, W: 1 }, { Roll: 0, Pitch: 0, Yaw: to.yaw ?? 0 });
    },
    async addItem(id, count = 1) {
      if (!(await tweakdb.record(id))) throw new Error(`addItem: no record "${id}" in TweakDB`);
      const shop = await api.GameInstance.GetTransactionSystem(instance);
      const ok = await shop!.GiveItemByTDBID(await player(), id, count);
      if (!ok) throw new Error(`addItem: the game did not give "${id}"`);
    },
    async removeItem(id, count = 1) {
      const shop = await api.GameInstance.GetTransactionSystem(instance);
      return shop!.RemoveItemByTDBID(await player(), id, count);
    },
  },
  audio: {
    async play(name: string) {
      const audio = await api.GameInstance.GetAudioSystem(instance);
      await audio!.Play(name);
    },
  },
};
