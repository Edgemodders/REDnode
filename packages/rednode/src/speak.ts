/**
 * `world.speak`: a person REDnode spawned says a made line, with voice, lips and subtitle, while the game
 * runs (experimental, #69). Built on the try-id spike (TR1, 2026-12-12): the game reads its voice-over and
 * subtitle maps only at its start, so REDnode registers a few line ids once ({@link speakSetup}, then a
 * game restart), each with a fixed voice file path; a line is spoken by swapping its voice file, its lip
 * sync clip (renamed to the slot's id) and a scene written for it into the slot, then starting the scene.
 *
 * Everything is written on the player's PC through REDbridge (`kernel.bridge()`), from the game's own
 * files: the scene's facial idle and cinematic sets come from a game scene where a character speaks.
 * Needs the `bridge` and `archives` permissions.
 *
 * @module
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { archives } from "./archives.js";
import { kernel, pkg, type KernelBridge } from "./pkg.js";
import { scenes } from "./scenes.js";
import { transport } from "./transport.js";
import { personTagOf, type EntityId } from "./world.js";

/** A line for {@link speakLine}: made files on disk, as REDcode's `makeLine` writes them. */
export interface SpeakLine {
  /** The lip sync set (`.anims`) on disk holding the line's clip. */
  set: string;
  /** The clip's name in the set (`f_<hex>`). Default: the set's only clip. */
  clip?: string;
  /** The line's voice as a `.wem` file on disk (the game plays `.wem`; EDGEwave makes them). */
  wem: string;
  /** The voice for a male V, when it differs (V's lines have two). Default: `wem`. */
  wemMale?: string;
  /** The line's length in seconds. */
  seconds: number;
}

/** Options for {@link speakLine}. */
export interface SpeakOptions {
  /** The slot to use, 1 to the number set up. Default: the next one not playing. */
  slot?: number;
  /** The tag the scene finds the person by. Default: the tag REDnode gave the person at `world.spawn`. */
  tag?: string;
  /** How long the scene holds the person after the line, in ms. Default 3000. */
  holdMs?: number;
  /** How long to wait for the scene's end, in ms. Default 60 000. */
  timeoutMs?: number;
}

/** What {@link speakLine} answers. */
export interface SpeakResult {
  slot: number;
  /** The slot's line id, decimal. */
  stringId: string;
  /** How long writing and swapping the slot took, in ms. */
  swapMs: number;
  /** True when the scene ended (the line was spoken). */
  ended: boolean;
  /** From the scene's start to its end, in ms. */
  ms: number;
}

/** Options for {@link speakSetup}. */
export interface SpeakSetupOptions {
  /** How many slots: lines that can play at once, and lines kept ready. Default 4, at most 16. */
  slots?: number;
  /**
   * A game scene where a character speaks, and that character's name in it: their facial idle and
   * cinematic sets go into every slot's scene. Default Angie in her meeting scene (Phantom Liberty), a woman.
   */
  from?: { scene: string; actor: string };
  /**
   * A line every slot starts with (its scene, lip sync set and voice are in the archive from the
   * game's start, so a later line only replaces them: the case tried in game on 2026-12-12). Its
   * scene finds nobody and plays only when asked. Without it, a slot's files first come with its
   * first line (unverified).
   */
  line?: SpeakLine;
}

/** What {@link speakSetup} answers. */
export interface SpeakSetupResult {
  slots: { slot: number; stringId: string; hex: string; fact: string }[];
  /** The archive and `.xl` installed into the game's `archive\pc\mod`. */
  files: string[];
  /** Always true: the line ids are read only at the game's start. */
  restart: true;
}

const DIR = "mod\\rednode\\speak";
const MOD = "zzz_rednode_speak";
const FACT = "rednode_speak_";
const DEFAULT_FROM = { scene: "ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting.scene", actor: "Angie" };
const V_VOICE_TAG = "1103967280742240864";
const NoId = 4294967295;
const SPEAKER = 0, V = 1; // a scene numbers its own actors from 0 and V after them (round 3: the other way crashed)
const LINE_AT = 1000; // EDGEquest's writer starts a first line 1000 ms in; verified with a person found by tag

// ---- WolvenKit JSON (the scene spike's generator, tools/spikes/s69-scene/make.mjs) ----------------------

class Handle {
  constructor(public data: any) {}
}
const handle = (data: any) => new Handle(data);
const adopt = (x: any): any => {
  if (Array.isArray(x)) return x.map(adopt);
  if (x && typeof x === "object") {
    if ("HandleId" in x && "Data" in x) return handle(adopt(x.Data));
    if ("HandleRefId" in x) throw new Error("a copied part refers to a handle outside it");
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, adopt(v)]));
  }
  return x;
};
function cr2wJson(root: any): any {
  const ids = new Map<Handle, string>();
  const walk = (x: any): any => {
    if (x instanceof Handle) {
      const seen = ids.get(x);
      if (seen !== undefined) return { HandleRefId: seen };
      const id = String(ids.size);
      ids.set(x, id);
      return { HandleId: id, Data: walk(x.data) };
    }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
    return x;
  };
  return {
    Header: { WolvenKitVersion: "10.0.0", WKitJsonVersion: "0.0.9", GameVersion: 2510, ExportedDateTime: new Date().toISOString(), DataType: "CR2W" },
    Data: { Version: 195, BuildVersion: 0, RootChunk: walk(root), EmbeddedFiles: [] },
  };
}
const cname = (s: string) => ({ $type: "CName", $storage: "string", $value: s || "None" });
const nodeRef = (s: string) => (s && !/^\d+$/.test(s) ? { $type: "NodeRef", $storage: "string", $value: s } : { $type: "NodeRef", $storage: "uint64", $value: s || "0" });
const tweakId = (s: string) => (s ? { $type: "TweakDBID", $storage: "string", $value: s } : { $type: "TweakDBID", $storage: "uint64", $value: "0" });
const resource = (p: string, flags = "Soft") =>
  p ? { DepotPath: { $type: "ResourcePath", $storage: "string", $value: p }, Flags: flags } : { DepotPath: { $type: "ResourcePath", $storage: "uint64", $value: "0" }, Flags: "Default" };
const entityRef = (fields: Record<string, unknown>) => ({ $type: "gameEntityReference", dynamicEntityUniqueName: cname(""), names: [], reference: nodeRef(""), sceneActorContextName: cname(""), slotName: cname(""), type: "EntityRef", ...fields });
const nodeId = (id: number) => ({ $type: "scnNodeId", id });
const outSocket = (name: number, ordinal: number, to: { id: number; ordinal: number }[]) => ({
  $type: "scnOutputSocket",
  stamp: { $type: "scnOutputSocketStamp", name, ordinal },
  destinations: to.map((d) => ({ $type: "scnInputSocketId", isockStamp: { $type: "scnInputSocketStamp", name: 0, ordinal: d.ordinal }, nodeId: nodeId(d.id) })),
});
function fnv1a64(s: string): bigint {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return h;
}
const stableId = (s: string) => (fnv1a64(`rednode_speak/${s}`) & 0x7fffffffffffffffn).toString();
const slotId = (n: number) => fnv1a64(`rednode_speak_${n}`) & 0x7fffffffffffffffn;
const hexOf = (id: bigint) => id.toString(16).toUpperCase().padStart(16, "0");
const parse = (r: any) => (typeof r === "string" ? JSON.parse(r) : r?.json ? JSON.parse(r.json) : r);

class Instances {
  private cache = new Map<string, Promise<any>>();
  constructor(private bridge: KernelBridge) {}
  async make(type: string, fields: Record<string, unknown> = {}): Promise<any> {
    let base = this.cache.get(type);
    if (!base) {
      base = this.bridge.call("cr2w.createInstance", { type }).then(parse);
      this.cache.set(type, base);
    }
    return { ...structuredClone(await base), ...fields };
  }
}

// ---- the speaker's template, from a game scene ------------------------------------------------------------

interface Template {
  record: string;
  voiceTag: string;
  cinematic: any[];
  facialIdle: any;
}

async function readTemplate(bridge: KernelBridge, work: string, from: { scene: string; actor: string }): Promise<Template> {
  const file = path.join(work, "from", path.basename(from.scene));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await bridge.call("archive.extract", { path: from.scene, outFile: file });
  const d = parse(await bridge.call("cr2w.fileToJson", { file })).Data.RootChunk;
  const actor = d.actors.find((a: any) => a.actorName === from.actor);
  if (!actor) throw new Error(`world.speak: no actor "${from.actor}" in ${from.scene} (it has ${d.actors.map((a: any) => a.actorName).join(", ")})`);
  const performer = Number(actor.actorId.id) * 256 + 1;
  const facialIdle = d.sceneGraph.Data.graph
    .flatMap((n: any) => n.Data.events ?? [])
    .map((e: any) => e.Data)
    .find((e: any) => e.$type === "scnChangeIdleAnimEvent" && e.performer?.id === performer && e.actorComponent?.$value === "head");
  if (!facialIdle) throw new Error(`world.speak: ${from.actor} has no facial idle in ${from.scene}: pick a scene where they speak`);
  return {
    record: actor.specCharacterRecordId?.$value ?? "",
    voiceTag: String(actor.voicetagId?.id ?? "0"),
    cinematic: (actor.bodyCinematicAnimSets ?? []).map((r: any) => d.resouresReferences.cinematicAnimSets[r.id]),
    facialIdle,
  };
}

// ---- a slot's scene: one person found by tag says one line; no body event, so a workspot keeps the body ---

async function writeScene(inst: Instances, t: Template, n: number, tag: string, ms: number, holdMs: number): Promise<any> {
  const id = slotId(n).toString(), hex = hexOf(slotId(n));
  const lineEvent = stableId(`${n}/line`), facialEvent = stableId(`${n}/facial`);
  const actor = await inst.make("scnActorDef", {
    actorId: { $type: "scnActorId", id: SPEAKER },
    actorName: "Speaker",
    voicetagId: { $type: "scnVoicetagId", id: t.voiceTag },
    lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: 0 },
    bodyCinematicAnimSets: t.cinematic.map((_, i) => ({ $type: "scnCinematicAnimSetSRRefId", id: i })),
    specCharacterRecordId: tweakId(t.record),
    acquisitionPlan: "findInWorld",
    findActorInWorldParams: { $type: "scnFindEntityInWorldParams", actorRef: entityRef({ type: "Tag", names: [cname(tag)] }), forceMaxVisibility: 0 },
  });
  const player = await inst.make("scnPlayerActorDef", {
    acquisitionPlan: "findInContext", actorId: { $type: "scnActorId", id: V }, playerName: "Player",
    findActorInContextParams: { $type: "scnFindEntityInContextParams", contextActorName: cname(""), contextualName: "Player", forceMaxVisibility: 0, specRecordId: tweakId("Character.Player_Puppet_Base"), voiceVagId: { $type: "scnVoicetagId", id: "0" } },
    specCharacterRecordId: tweakId("Character.Player_Puppet_Base"),
    lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: NoId },
    voicetagId: { $type: "scnVoicetagId", id: V_VOICE_TAG },
  });
  const start = await inst.make("scnStartNode", { ffStrategy: "automatic", nodeId: nodeId(1) });
  const end = await inst.make("scnEndNode", { ffStrategy: "automatic", nodeId: nodeId(2), type: "Terminating" });
  const section = await inst.make("scnSectionNode", {
    actorBehaviors: [V, SPEAKER].map((a) => ({ $type: "scnSectionInternalsActorBehavior", actorId: { $type: "scnActorId", id: a }, behaviorMode: "OnlyIfAlive" })),
    events: [
      handle({ ...adopt(t.facialIdle), id: { $type: "scnSceneEventId", id: facialEvent }, performer: { $type: "scnPerformerId", id: SPEAKER * 256 + 1 }, startTime: 0 }),
      handle({
        $type: "scnDialogLineEvent",
        additionalSpeakers: { $type: "scnAdditionalSpeakers", executionTag: 0, role: "Full", speakers: [] },
        duration: ms + 300, executionTagFlags: 0, id: { $type: "scnSceneEventId", id: lineEvent }, scalingData: null,
        screenplayLineId: { $type: "scnscreenplayItemId", id: 1 }, startTime: LINE_AT, type: "0", visualStyle: "regular",
        voParams: { $type: "scnDialogLineVoParams", alwaysUseBrainGender: 0, customVoEvent: cname(""), disableHeadMovement: 0, ignoreSpeakerIncapacitation: 0, isHolocallSpeaker: 0, voContext: "Vo_Context_Quest", voExpression: "Vo_Expression_Spoken" },
      }),
    ],
    ffStrategy: "automatic", isFocusClue: 0, nodeId: nodeId(3), sectionDuration: { $type: "scnSceneTime", stu: LINE_AT + ms + holdMs },
  });
  const graph = [
    handle({ ...start, outputSockets: [outSocket(0, 0, [{ id: 3, ordinal: 0 }])] }),
    handle({ ...end, outputSockets: [] }),
    handle({ ...section, outputSockets: [outSocket(0, 0, [{ id: 2, ordinal: 0 }]), outSocket(1, 0, [])] }),
  ];
  const line = {
    $type: "scnscreenplayDialogLine", addressee: { $type: "scnActorId", id: V },
    femaleLipsyncAnimationName: cname(`f_${hex}`), maleLipsyncAnimationName: cname(`m_${hex}`),
    itemId: { $type: "scnscreenplayItemId", id: 1 }, locstringId: { $type: "scnlocLocstringId", ruid: id }, speaker: { $type: "scnActorId", id: SPEAKER },
    usage: { $type: "scnscreenplayLineUsage", playerGenderMask: { $type: "scnGenderMask", mask: 3 } },
  };
  const interruption = await inst.make("scnInterruptionScenario", {
    enabled: 1, id: { $type: "scnInterruptionScenarioId", id: 0 }, name: cname("Default"), playInterruptLine: 1, playingLinesBehavior: "Default", talkOnReturn: 1,
    interruptConditions: [handle(await inst.make("scnCheckSpeakersDistanceInterruptCondition", { params: { $type: "scnCheckSpeakersDistanceInterruptConditionParams", comparisonType: "Greater", distance: 6 } }))],
    returnConditions: [handle(await inst.make("scnCheckSpeakersDistanceReturnCondition", { params: { $type: "scnCheckSpeakersDistanceReturnConditionParams", comparisonType: "Less", distance: 5 } }))],
  });
  const refs = await inst.make("scnSRRefCollection", {
    lipsyncAnimSets: [{ $type: "scnLipsyncAnimSetSRRef", asyncRefLipsyncAnimSet: resource(`${DIR}\\slot_${n}.anims`, "Soft"), lipsyncAnimSet: resource("") }],
    cinematicAnimSets: t.cinematic,
  });
  return inst.make("scnSceneResource", {
    cookingPlatform: "PLATFORM_PC",
    actors: [actor],
    playerActors: [player],
    interruptionScenarios: [interruption],
    resouresReferences: refs,
    sceneGraph: handle(await inst.make("scnSceneGraph", { graph, startNodes: [nodeId(1)], endNodes: [nodeId(2)] })),
    entryPoints: [{ $type: "scnEntryPoint", name: cname("start"), nodeId: nodeId(1) }],
    exitPoints: [{ $type: "scnExitPoint", name: cname("end"), nodeId: nodeId(2) }],
    screenplayStore: await inst.make("scnscreenplayStore", { lines: [line], options: [] }),
    debugSymbols: await inst.make("scnDebugSymbols", {
      performersDebugSymbols: [
        { $type: "scnPerformerSymbol", editorPerformerId: stableId(`${n}/performer/V`), performerId: { $type: "scnPerformerId", id: V * 256 + 1 }, entityRef: entityRef({ reference: nodeRef("#player") }) },
        { $type: "scnPerformerSymbol", editorPerformerId: stableId(`${n}/performer/speaker`), performerId: { $type: "scnPerformerId", id: SPEAKER * 256 + 1 }, entityRef: entityRef({ type: "Tag", names: [cname(tag)] }) },
      ],
      sceneEventsDebugSymbols: [
        { $type: "scnSceneEventSymbol", editorEventId: "268435456", originNodeId: nodeId(3), sceneEventIds: [{ $type: "scnSceneEventId", id: facialEvent }] },
        { $type: "scnSceneEventSymbol", editorEventId: "268435457", originNodeId: nodeId(3), sceneEventIds: [{ $type: "scnSceneEventId", id: lineEvent }] },
      ],
      sceneNodesDebugSymbols: [1, 2, 3].map((x) => ({ $type: "scnNodeSymbol", editorEventId: "18446744073709551615", editorNodeId: nodeId(x), nodeId: nodeId(x) })),
      workspotsDebugSymbols: [],
    }),
    sceneCategoryTag: "minorQuests",
    version: 5,
  });
}

// ---- the phase: per slot, wait for its fact, set it back, play the scene, set <fact>_done, wait again ------

async function writePhase(inst: Instances, slots: number): Promise<any> {
  const nodes: Handle[] = [];
  let next = 0;
  const node = async (type: string, fields: Record<string, unknown>, inputs: string[], outputs: string[]) => {
    const id = next++;
    const sockets = new Map<string, Handle>();
    const socket = (name: string, kind: string) => {
      const s = handle({ $type: "questSocketDefinition", connections: [], name: cname(name), type: kind });
      sockets.set(name, s);
      return s;
    };
    const list = [socket("CutDestination", "CutDestination"), ...inputs.map((x) => socket(x, "Input")), ...outputs.map((x) => socket(x, "Output"))];
    nodes.push(handle(await inst.make(type, { ...fields, id, sockets: list })));
    return { id, sockets };
  };
  const connect = (from: { sockets: Map<string, Handle> }, out: string, to: { sockets: Map<string, Handle> }, input: string) => {
    const a = from.sockets.get(out)!, b = to.sockets.get(input)!;
    const c = handle({ $type: "graphGraphConnectionDefinition", source: a, destination: b });
    a.data.connections.push(c);
    b.data.connections.push(c);
  };
  const setVar = async (factName: string, value: number) => handle(await inst.make("questSetVar_NodeType", { factName, value, setExactValue: 1 }));
  const input = await node("questInputNodeDefinition", { socketName: cname("In1") }, [], ["Out"]);
  for (let n = 1; n <= slots; n++) {
    const fact = `${FACT}${n}`;
    const type = handle(await inst.make("questVarComparison_ConditionType", { factName: fact, value: 1, comparisonType: "GreaterOrEqual" }));
    const wait = await node("questPauseConditionNodeDefinition", { condition: handle(await inst.make("questFactsDBCondition", { type })) }, ["In"], ["Out"]);
    const reset = await node("questFactsDBManagerNodeDefinition", { type: await setVar(fact, 0) }, ["In"], ["Out"]);
    const location = { $type: "scnWorldMarker", type: "Tag", tag: cname("around_player"), nodeRef: nodeRef("") };
    const scene = await node("questSceneNodeDefinition", { sceneFile: resource(`${DIR}\\slot_${n}.scene`), sceneLocation: location }, ["start"], ["end"]);
    const done = await node("questFactsDBManagerNodeDefinition", { type: await setVar(`${fact}_done`, 1) }, ["In"], ["Out"]);
    connect(input, "Out", wait, "In");
    connect(wait, "Out", reset, "In");
    connect(reset, "Out", scene, "start");
    connect(scene, "end", done, "In");
    connect(done, "Out", wait, "In");
  }
  await node("questOutputNodeDefinition", { socketName: cname("Out1"), type: "Terminating" }, ["In"], []);
  const graph = handle(await inst.make("questGraphDefinition", { nodes }));
  return inst.make("questQuestPhaseResource", { cookingPlatform: "PLATFORM_PC", graph, phasePrefabs: [], inplacePhases: [] });
}

const jsonResource = (data: unknown) => ({ $type: "JsonResource", cookingPlatform: "PLATFORM_PC", root: handle(data) });

// ---- state and the work folder -----------------------------------------------------------------------------

interface State {
  slots: number;
  from: { scene: string; actor: string };
  setupAt: string;
}

const workDir = () => path.join(pkg.dataDir, "rednode-speak");
const treeDir = () => path.join(workDir(), "archive");
const stateFile = () => path.join(workDir(), "state.json");
function readState(): State | null {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), "utf8")) as State;
  } catch {
    return null;
  }
}

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}
const playing = new Set<number>();
let nextSlot = 1;
let templateCache: { key: string; t: Template } | null = null;

async function template(bridge: KernelBridge, from: { scene: string; actor: string }): Promise<Template> {
  const key = `${from.scene}|${from.actor}`;
  if (templateCache?.key !== key) templateCache = { key, t: await readTemplate(bridge, workDir(), from) };
  return templateCache.t;
}

async function pack(bridge: KernelBridge): Promise<string> {
  const out = path.join(workDir(), "packed");
  fs.mkdirSync(out, { recursive: true });
  const r = await bridge.call("project.pack", { dir: treeDir(), outDir: out, modName: MOD });
  return r?.archive ?? path.join(out, `${MOD}.archive`);
}

/**
 * Writes REDnode's speaking archive and installs it into the game's `archive\pc\mod`: a phase with
 * `slots` slots, each a registered line id with a fixed voice file path, its scene and its lip sync set
 * filled by {@link speakLine}. **Restart the game after it**: the game reads line ids only at its start.
 * Run it again (and restart) to change the number of slots or the speaker template. Experimental.
 */
export async function speakSetup(options: SpeakSetupOptions = {}): Promise<SpeakSetupResult> {
  return serial(async () => {
    const slots = Math.max(1, Math.min(16, Math.trunc(options.slots ?? 4)));
    const from = options.from ?? DEFAULT_FROM;
    const bridge = await kernel.bridge();
    fs.rmSync(treeDir(), { recursive: true, force: true });
    fs.mkdirSync(path.join(treeDir(), DIR, "loc", "en-us", "subtitles"), { recursive: true });
    await template(bridge, from); // fails early when the speaker template cannot be read
    const inst = new Instances(bridge);
    const write = async (rel: string, root: unknown) => {
      const file = path.join(treeDir(), rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await bridge.call("cr2w.fromJson", { outFile: file, json: JSON.stringify(cr2wJson(root)) });
    };
    const res = (p: string) => resource(p, "Soft");
    const out: SpeakSetupResult["slots"] = [];
    const vo: unknown[] = [], subs: unknown[] = [];
    for (let n = 1; n <= slots; n++) {
      const id = slotId(n);
      out.push({ slot: n, stringId: id.toString(), hex: hexOf(id), fact: `${FACT}${n}` });
      vo.push({ $type: "locVoLineEntry", femaleResPath: res(`${DIR}\\vo\\slot_${n}_f.wem`), maleResPath: res(`${DIR}\\vo\\slot_${n}_m.wem`), stringId: id.toString() });
      // The subtitle is fixed per id: the game reads it at its start, like the id.
      subs.push({ $type: "localizationPersistenceSubtitleEntry", femaleVariant: "…", maleVariant: "", stringId: id.toString() });
    }
    if (options.line) {
      const t = await template(bridge, from);
      for (let n = 1; n <= slots; n++) await fillSlot(bridge, t, inst, n, "rednode_p_none", options.line, 0);
    }
    await write(`${DIR}\\speak.questphase`, await writePhase(inst, slots));
    await write(`${DIR}\\loc\\en-us\\voiceovermap.json`, jsonResource({ $type: "locVoiceoverMap", entries: vo }));
    await write(`${DIR}\\loc\\en-us\\subtitles\\speak.json`, jsonResource({ $type: "localizationPersistenceSubtitleEntries", entries: subs }));
    await write(`${DIR}\\loc\\en-us\\subtitlemap.json`, jsonResource({ $type: "localizationPersistenceSubtitleMap", entries: [{ $type: "localizationPersistenceSubtitleMapEntry", subtitleFile: res(`${DIR}\\loc\\en-us\\subtitles\\speak.json`), subtitleGroup: cname("quest") }] }));
    const archive = await pack(bridge);
    const xl = `${archive}.xl`;
    fs.writeFileSync(xl, [
      "# REDnode's speaking slots (world.speakSetup). Remove both files to take them out.",
      "quest:",
      "  phases:",
      `    - path: ${DIR}\\speak.questphase`,
      "      parent: cyberpunk2077.quest",
      "localization:",
      "  subtitles:",
      `    en-us: ${DIR}\\loc\\en-us\\subtitlemap.json`,
      "  vomaps:",
      `    en-us: ${DIR}\\loc\\en-us\\voiceovermap.json`,
      "",
    ].join("\n"), "utf8");
    const r = await archives.reload([archive, xl], { refresh: false });
    if (r.failed.length) throw new Error(`world.speakSetup: not installed: ${r.failed.map((f) => `${f.file}: ${f.why}`).join("; ")}`);
    fs.writeFileSync(stateFile(), JSON.stringify({ slots, from, setupAt: new Date().toISOString() } satisfies State, null, 1));
    return { slots: out, files: [archive, xl], restart: true };
  });
}

/**
 * A person REDnode spawned says a line: its voice, lips and subtitle come from a scene of REDnode's, and a
 * written workspot keeps the person's body. The line is made files on disk (REDcode's `makeLine` set, an
 * EDGEwave `.wem`); REDnode puts them into a free slot, swaps the slot in (about 110 ms), and plays it.
 * Needs {@link speakSetup} once and a game restart after it. The subtitle shows "…" (a slot's text is fixed
 * at the game's start). Experimental.
 */
export async function speakLine(person: EntityId | string, line: SpeakLine, options: SpeakOptions = {}): Promise<SpeakResult> {
  const state = readState();
  if (!state) throw new Error("world.speak: run world.speakSetup() once, then restart the game: the slots' line ids are read at the game's start");
  const tag = options.tag ?? personTagOf(person);
  if (!tag) throw new Error("world.speak: this person has no tag a scene can find them by: spawn them with world.spawn from this package, or pass tag");
  if (!(line.seconds > 0)) throw new Error("world.speak: give the line's length in seconds");
  for (const f of [line.set, line.wem, line.wemMale].filter(Boolean) as string[]) if (!fs.existsSync(f)) throw new Error(`world.speak: no file at ${f}`);
  // The slots' phase reaches the game only through its .xl: without it no slot can answer (EDGEweb, 2026-12-29).
  const have = (await transport().call("archives.installed", { names: [`${MOD}.archive`, `${MOD}.archive.xl`] }).catch(() => null)) as Record<string, boolean> | null;
  if (have && (!have[`${MOD}.archive.xl`] || !have[`${MOD}.archive`])) {
    throw new Error(`world.speak: REDnode's speaking slots are not installed in the game (${!have[`${MOD}.archive.xl`] ? `${MOD}.archive.xl` : `${MOD}.archive`} is missing from archive\\pc\\mod): run world.speakSetup() again, then restart the game`);
  }
  const n = options.slot ?? pickSlot(state.slots);
  if (n < 1 || n > state.slots) throw new Error(`world.speak: slot ${n} is not set up (1 to ${state.slots})`);
  if (playing.has(n)) throw new Error(`world.speak: slot ${n} is still playing`);
  playing.add(n);
  try {
    const t0 = Date.now();
    await serial(async () => {
      const bridge = await kernel.bridge();
      const t = await template(bridge, state.from);
      await fillSlot(bridge, t, new Instances(bridge), n, tag, line, options.holdMs ?? 3000);
      const archive = await pack(bridge);
      const r = await archives.reload([archive], { refresh: false });
      if (r.failed.length) throw new Error(`world.speak: the swap failed: ${r.failed.map((f) => f.why).join("; ")}`);
    });
    const swapMs = Date.now() - t0;
    const r = await scenes.play(`${FACT}${n}`, { people: [person], timeoutMs: options.timeoutMs ?? 60000 });
    return { slot: n, stringId: slotId(n).toString(), swapMs, ended: r.ended, ms: r.ms };
  } finally {
    playing.delete(n);
  }
}

/** Writes slot `n`'s lip sync set, voice and scene into the work folder; packing is the caller's. */
async function fillSlot(bridge: KernelBridge, t: Template, inst: Instances, n: number, tag: string, line: SpeakLine, holdMs: number): Promise<void> {
  for (const f of [line.set, line.wem, line.wemMale].filter(Boolean) as string[]) if (!fs.existsSync(f)) throw new Error(`world.speak: no file at ${f}`);
  const hex = hexOf(slotId(n));
  // The clip, renamed to the slot's id, alone in the slot's set.
  const set = parse(await bridge.call("cr2w.fileToJson", { file: line.set }));
  const clips = set.Data.RootChunk.animations as any[];
  const want = line.clip ?? (clips.length === 1 ? clips[0].Data.animation.Data.name.$value : undefined);
  if (!want) throw new Error(`world.speak: the set has ${clips.length} clips: name the line's clip`);
  const clip = clips.find((a) => a.Data.animation.Data.name.$value === want);
  if (!clip) throw new Error(`world.speak: no clip ${want} in ${line.set}`);
  clip.Data.animation.Data.name.$value = `f_${hex}`;
  set.Data.RootChunk.animations = [clip];
  const file = (rel: string) => {
    const f = path.join(treeDir(), rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    return f;
  };
  await bridge.call("cr2w.fromJson", { outFile: file(`${DIR}\\slot_${n}.anims`), json: JSON.stringify(set) });
  fs.copyFileSync(line.wem, file(`${DIR}\\vo\\slot_${n}_f.wem`));
  fs.copyFileSync(line.wemMale ?? line.wem, file(`${DIR}\\vo\\slot_${n}_m.wem`));
  const scene = await writeScene(inst, t, n, tag, Math.round(line.seconds * 1000), holdMs);
  await bridge.call("cr2w.fromJson", { outFile: file(`${DIR}\\slot_${n}.scene`), json: JSON.stringify(cr2wJson(scene)) });
}

function pickSlot(slots: number): number {
  for (let i = 0; i < slots; i++) {
    const n = ((nextSlot - 1 + i) % slots) + 1;
    if (!playing.has(n)) {
      nextSlot = (n % slots) + 1;
      return n;
    }
  }
  throw new Error(`world.speak: all ${slots} slots are playing`);
}
