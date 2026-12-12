// #69 round 3, the scene spike: makes a small mod in which a scene of our own has Angie say one of her
// lines, so the scene system gives it her lips and its subtitle (docs/world.md, "#69 round 3").
//
//   node tools/spikes/s69-scene/make.mjs <outFolder> [--game <Cyberpunk 2077 folder>] [--bridge <REDbridge.exe>]
//
// It starts REDbridge, makes every object from the game's own type defaults (cr2w.createInstance), as
// EDGEquest does, and writes:
//   rednode\s69\s69_found.scene     Angie found in the world by the tag rednode_s69_angie (REDnode spawns her)
//   rednode\s69\s69_spawned.scene   Angie spawned by the scene itself, 2 m from V
//   rednode\s69\s69_probe_*.scene   the same two with no line: 15 s with Angie as an actor and no event, so
//                                   an actor the scene could not get crashes nothing
//   rednode\s69\s69.questphase      added under the root quest: per scene, wait for its fact, set it back
//                                   to 0, play the scene around V, and wait again
// packed as <out>\packed\archive\pc\mod\zzz_rednode_s69.archive, with zzz_rednode_s69.archive.xl beside it.
// The facts are rednode_s69_<variant> (probe_spawned, probe_found, spawned, found); Speak spike 0.3.1 sets them.
//
// Nothing from the game is in this file: the line's ids and the lip sync set's path are names, and the
// shapes follow EDGEquest's scene and phase writers (its extensions/edgequest/src/core/write), which play
// in the game.

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const out = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
if (!out) {
  console.error("usage: node make.mjs <outFolder> [--game <folder>] [--bridge <REDbridge.exe>]");
  process.exit(2);
}
const game = opt("--game", "E:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077");
const newestBridge = () => {
  const root = path.join(process.env.LOCALAPPDATA ?? "", "REDnode", "bridge");
  const versions = fs.existsSync(root) ? fs.readdirSync(root).filter((v) => /^v\d/.test(v)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })) : [];
  return versions.length ? path.join(root, versions.at(-1), "REDbridge.exe") : "";
};
const bridgeExe = opt("--bridge", newestBridge());
if (!bridgeExe || !fs.existsSync(bridgeExe)) {
  console.error(`REDbridge not found (${bridgeExe || "none"}): pass --bridge`);
  process.exit(2);
}
// vscode-jsonrpc, as EDGEquest's bridge client uses it, from the EDGEquest checkout beside this repo.
const here = path.dirname(fileURLToPath(import.meta.url));
const edgequest = path.resolve(here, "..", "..", "..", "..", "EDGEquest");
const require = createRequire(path.join(edgequest, "package.json"));
const rpc = require("vscode-jsonrpc/node");

// ---- the line --------------------------------------------------------------------------------------

const ANGIE_RECORD = "Character.mq306_angie";
const ANGIE_APPEARANCE = "woman_average__mq306__angie_default"; // as REDnode's world.near reads it on a spawned Angie
// Her body idle in the line scenes: the women's arms-crossed stand, the idle the workspot rounds used.
const CROSSED_SET = "base\\animations\\npc\\generic_characters\\female_average\\interactive_scene\\generic_female_average__stand__arms_crossed_front__01.anims";
const BODY_IDLE = "stand__arms_crossed_front__01";
const ANGIE_VOICE_TAG = "2918415133783777280"; // her voice tag id, as her scenes and the lip sync map give it
// Her line: "There you are." by default. The thirteenth build (2026-12-12) takes --line <hex> --ms <length> to
// write another of her meeting lines into the same scene, swapped into the running game, to see whether the
// game reads a swapped scene again (a scene written per line would then give lips to any line).
const LINE_HEX = opt("--line", "2CE9C077837E0000");
const LINE_RUID = BigInt(`0x${LINE_HEX}`).toString();
let LINE_TEXT = opt("--text", "There you are."); // read from the meeting scene's own text store below for another of her lines, unless --text gives it (a made line, P-line)
const LINE_MS = Number(opt("--ms", "1620"));
// --no-body-idle leaves out the arms-crossed body idle, to see whether a workspot drives her body under the scene.
const BODY_IDLE_ON = !args.includes("--no-body-idle");
// When her line starts in the scene, in ms. A scene's own spawn takes 3 to 4 s (probe B, 2026-12-11), and a
// line whose speaker is not there yet crashes the game (the fifth run, with the line at 0.5 s).
const LINE_START = 5000;
// Every scene stays up 10 minutes after its line (a probe from its start): when a scene with its own spawn
// ended, the game crashed despawning her (the third to sixth runs, 2026-12-11; the spawn's id was never
// recorded). The lips are the question; the end of a scene is set aside.
// --hold <ms> shortens it (S1, 2026-12-12: does a scene that found its person end cleanly after her line?).
const HOLD_MS = Number(opt("--hold", "600000"));
// Probe A lasts 5 s: a person is in one scene at a time, so a probe holding REDnode's Angie for 10 minutes
// kept the scene with her line from getting her (the ninth run crashed at its line). A scene that found her
// in the world has no spawn of its own to despawn at its end.
const PROBE_FOUND_MS = 5000;
// --lipsync-file <.anims> packs a written set at --lipsync-path (a mod path) and lists it in place of the game's
// set (2026-12-12: a set re-imported through REDbridge, to see a written set's lips play, ahead of REDcode's made lines).
const LIPSYNC_FILE = opt("--lipsync-file", "");
const LIPSYNC = LIPSYNC_FILE ? opt("--lipsync-path", "rednode\\s69\\angie_written.anims") : "base\\localization\\en-us\\lipsync\\ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting\\angelica_whelan.anims";
const TAG = "rednode_s69_angie";
const MEETING = "ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting.scene";
const SPOT = "rednode_s69_spot"; // scene B's local marker for its own Angie
const VARIANTS = ["probe_spawned", "probe_found", "spawned", "found"];
const FILES = {
  ...Object.fromEntries(VARIANTS.map((v) => [v, `rednode\\s69\\s69_${v}.scene`])),
  phase: "rednode\\s69\\s69.questphase",
};
const FACTS = Object.fromEntries(VARIANTS.map((v) => [v, `rednode_s69_${v}`]));
const NoId = 4294967295;
const NoPerformer = 4294967040; // 0xFFFFFF00
// Actor ids: a scene numbers its own actors from 0 and its player actors after them, and uses the id as an
// index into those two lists (the meeting scene: Aaron 0, Angie 1, animals 2 and 3, V 4). With Angie 1 and
// V 0 her slot was never registered: her line found no speaker and every scene's end crashed releasing it
// (the runs of 2026-12-11). A performer id is actorId * 256 + 1.
const ANGIE = 0, V = 1;

// ---- WolvenKit JSON (EDGEquest's wk.ts shapes) -------------------------------------------------------

class Handle {
  constructor(data) {
    this.data = data;
  }
}
const handle = (data) => new Handle(data);
// A part copied from a game file's JSON: {HandleId, Data} back to a Handle, so our numbering applies.
const adopt = (x) => {
  if (Array.isArray(x)) return x.map(adopt);
  if (x && typeof x === "object") {
    if ("HandleId" in x && "Data" in x) return handle(adopt(x.Data));
    if ("HandleRefId" in x) throw new Error("a copied part refers to a handle outside it");
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, adopt(v)]));
  }
  return x;
};
function cr2wJson(root) {
  const ids = new Map();
  const walk = (x) => {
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
    Header: { WolvenKitVersion: "10.0.0", WKitJsonVersion: "0.0.9", GameVersion: 2500, ExportedDateTime: new Date().toISOString(), DataType: "CR2W" },
    Data: { Version: 195, BuildVersion: 0, RootChunk: walk(root), EmbeddedFiles: [] },
  };
}
const cname = (s) => ({ $type: "CName", $storage: "string", $value: s || "None" });
const nodeRef = (s) => (s && !/^\d+$/.test(s) ? { $type: "NodeRef", $storage: "string", $value: s } : { $type: "NodeRef", $storage: "uint64", $value: s || "0" });
const tweakId = (s) => (s ? { $type: "TweakDBID", $storage: "string", $value: s } : { $type: "TweakDBID", $storage: "uint64", $value: "0" });
const resource = (p, flags = "Soft") =>
  p ? { DepotPath: { $type: "ResourcePath", $storage: "string", $value: p }, Flags: flags } : { DepotPath: { $type: "ResourcePath", $storage: "uint64", $value: "0" }, Flags: "Default" };
const entityRef = (fields) => ({ $type: "gameEntityReference", dynamicEntityUniqueName: cname(""), names: [], reference: nodeRef(""), sceneActorContextName: cname(""), slotName: cname(""), type: "EntityRef", ...fields });
const nodeId = (id) => ({ $type: "scnNodeId", id });
const outSocket = (name, ordinal, to) => ({
  $type: "scnOutputSocket",
  stamp: { $type: "scnOutputSocketStamp", name, ordinal },
  destinations: to.map((d) => ({ $type: "scnInputSocketId", isockStamp: { $type: "scnInputSocketStamp", name: 0, ordinal: d.ordinal }, nodeId: nodeId(d.id) })),
});
function fnv1a64(s) {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return h.toString();
}
// An id of our own for a scene's events and symbols, stable from a name (EDGEquest's stableId keeps the top bit clear).
const stableId = (s) => (BigInt(fnv1a64(`rednode_s69/${s}`)) & 0x7fffffffffffffffn).toString();

// ---- REDbridge -----------------------------------------------------------------------------------------

function startBridge() {
  const env = { ...process.env };
  const dotnet = path.join(process.env.LOCALAPPDATA ?? "", "Microsoft", "dotnet");
  if (fs.existsSync(dotnet)) env.DOTNET_ROOT = dotnet;
  const child = spawn(bridgeExe, ["--game", game], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  readline.createInterface({ input: child.stderr }).on("line", (l) => process.env.S69_VERBOSE && console.error(`[bridge] ${l}`));
  const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(child.stdout), new rpc.StreamMessageWriter(child.stdin));
  conn.listen();
  return { call: (method, params) => conn.sendRequest(method, params ?? {}), stop: () => { conn.dispose(); child.kill(); } };
}

class Instances {
  constructor(bridge) {
    this.bridge = bridge;
    this.cache = new Map();
  }
  async make(type, fields = {}) {
    let base = this.cache.get(type);
    if (!base) {
      base = this.bridge.call("cr2w.createInstance", { type }).then((r) => (typeof r === "string" ? JSON.parse(r) : r.json ? JSON.parse(r.json) : r));
      this.cache.set(type, base);
    }
    return { ...structuredClone(await base), ...fields };
  }
}

// ---- the scene -----------------------------------------------------------------------------------------

// A variant: "found" or "spawned", with her line, or "probe_found" or "probe_spawned", the same scene with no
// event at all, so an actor the scene could not get crashes nothing (a line whose speaker is missing does:
// the second run, 2026-12-11).
async function writeScene(inst, variant, cinematic, facialIdle) {
  const found = variant.endsWith("found");
  const probe = variant.startsWith("probe");
  const lineEvent = stableId(`${variant}/line`);
  const actor = await inst.make("scnActorDef", {
    actorId: { $type: "scnActorId", id: ANGIE },
    actorName: "Angie",
    voicetagId: { $type: "scnVoicetagId", id: ANGIE_VOICE_TAG },
    lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: 0 },
    // Her cinematic animation sets, as her actor in the game's meeting scene lists them (none crashed every scene's end).
    bodyCinematicAnimSets: cinematic.map((_, i) => ({ $type: "scnCinematicAnimSetSRRefId", id: i })),
    specCharacterRecordId: tweakId(ANGIE_RECORD),
    acquisitionPlan: found ? "findInWorld" : "spawnDespawn",
    findActorInWorldParams: { $type: "scnFindEntityInWorldParams", actorRef: entityRef({ type: "Tag", names: [cname(TAG)] }), forceMaxVisibility: 0 },
    spawnDespawnParams: {
      $type: "scnSpawnDespawnEntityParams",
      // A name for the spawn and an appearance, as every spawn of the game's own scenes has
      // (q001_00c_rescuing_girl's props: p_<scene>_<prop>, appearance "default"); without them no one came.
      dynamicEntityUniqueName: cname(`p_${variant}_angie`),
      // A local marker of the scene's own, 2 m from where the scene plays (around V). Its first run with
      // an empty marker name spawned no one, and the line's speaker lookup crashed the game.
      spawnMarker: cname(SPOT),
      spawnMarkerType: "Local",
      spawnMarkerNodeRef: nodeRef(""),
      spawnOffset: { $type: "Transform", position: { $type: "Vector4", X: 0, Y: 0, Z: 0, W: 1 }, orientation: { $type: "Quaternion", i: 0, j: 0, k: 0, r: 1 } },
      // "No owner" for a performer is 0xFFFFFF00, as every spawn of the game's own scenes writes; 0xFFFFFFFF
      // is taken for a performer, looked up when the scene ends, and not found: the third run crashed there.
      itemOwnerId: { $type: "scnPerformerId", id: NoPerformer },
      specRecordId: tweakId(ANGIE_RECORD),
      appearance: cname(ANGIE_APPEARANCE),
      spawnOnStart: 1,
      isEnabled: 1,
      validateSpawnPostion: 1, // as the game's own scene spawns: with 0 the scene's end found no spawn id to despawn and crashed (fourth run)
      alwaysSpawned: 0,
      keepAlive: 1, // a guess at keeping the scene's end from despawning her (its despawn crashed); unverified
      findInWorld: 0,
      forceMaxVisibility: 0,
      prefetchAppearance: 0, // as the game's own scene spawns
    },
  });
  const player = await inst.make("scnPlayerActorDef", {
    acquisitionPlan: "findInContext", actorId: { $type: "scnActorId", id: V }, playerName: "Player",
    findActorInContextParams: { $type: "scnFindEntityInContextParams", contextActorName: cname(""), contextualName: "Player", forceMaxVisibility: 0, specRecordId: tweakId("Character.Player_Puppet_Base"), voiceVagId: { $type: "scnVoicetagId", id: "0" } },
    specCharacterRecordId: tweakId("Character.Player_Puppet_Base"),
    lipsyncAnimSet: { $type: "scnLipsyncAnimSetSRRefId", id: NoId },
    voicetagId: { $type: "scnVoicetagId", id: "1103967280742240864" }, // V's, as EDGEquest's scenes give it
  });

  const start = await inst.make("scnStartNode", { ffStrategy: "automatic", nodeId: nodeId(1) });
  const end = await inst.make("scnEndNode", { ffStrategy: "automatic", nodeId: nodeId(2), type: "Terminating" });
  const section = await inst.make("scnSectionNode", {
    actorBehaviors: [V, ANGIE].map((id) => ({ $type: "scnSectionInternalsActorBehavior", actorId: { $type: "scnActorId", id }, behaviorMode: "OnlyIfAlive" })),
    events: probe ? [] : [
    // Her facial idle from the start, as the meeting scene gives her one before her line: without one her
    // face sat in its rig's reference pose, mouth open, and the lip sync clip (additive) had nothing to add to.
    handle({ ...adopt(facialIdle), id: { $type: "scnSceneEventId", id: stableId(`${variant}/facial`) }, performer: { $type: "scnPerformerId", id: ANGIE * 256 + 1 }, startTime: 0 }),
    // A body idle too (the arms-crossed stand): with the face idle alone her jaw still hung open in the
    // twelfth run, the body left in its rig's rest pose. The shape is the game's own body idle events'
    // (q001's scenes): the idle and its additive on "body", no facial transition.
    ...(BODY_IDLE_ON ? [handle({
      ...adopt(facialIdle),
      id: { $type: "scnSceneEventId", id: stableId(`${variant}/body`) },
      performer: { $type: "scnPerformerId", id: ANGIE * 256 + 1 },
      startTime: 0, duration: 1,
      actorComponent: cname("body"),
      idleAnimName: cname(BODY_IDLE),
      addIdleAnimName: cname(`add__${BODY_IDLE}__dynamic`),
      bakedFacialTransition: {
        $type: "animFacialEmotionTransitionBaked", customTransitionAnim: cname("None"), facialKeyWeight: 0,
        facialKey_Female: cname("None"), facialKey_Male: cname("None"), timeScale: 0,
        toIdleFemale: cname("None"), toIdleMale: cname("None"), toIdleNeckWeight: 0, toIdleWeight: 1,
        transitionDuration: 0, transitionType: "Fast",
      },
    })] : []),
    handle({
      $type: "scnDialogLineEvent",
      additionalSpeakers: { $type: "scnAdditionalSpeakers", executionTag: 0, role: "Full", speakers: [] },
      duration: LINE_MS + 300, executionTagFlags: 0, id: { $type: "scnSceneEventId", id: lineEvent }, scalingData: null,
      screenplayLineId: { $type: "scnscreenplayItemId", id: 1 }, startTime: LINE_START, type: "0", visualStyle: "regular",
      voParams: { $type: "scnDialogLineVoParams", alwaysUseBrainGender: 0, customVoEvent: cname(""), disableHeadMovement: 0, ignoreSpeakerIncapacitation: 0, isHolocallSpeaker: 0, voContext: "Vo_Context_Quest", voExpression: "Vo_Expression_Spoken" },
    })],
    ffStrategy: "automatic", isFocusClue: 0, nodeId: nodeId(3), sectionDuration: { $type: "scnSceneTime", stu: variant === "probe_found" ? PROBE_FOUND_MS : (probe ? 0 : LINE_START + LINE_MS) + HOLD_MS },
  });
  const graph = [
    handle({ ...start, outputSockets: [outSocket(0, 0, [{ id: 3, ordinal: 0 }])] }),
    handle({ ...end, outputSockets: [] }),
    handle({ ...section, outputSockets: [outSocket(0, 0, [{ id: 2, ordinal: 0 }]), outSocket(1, 0, [])] }),
  ];

  const line = {
    $type: "scnscreenplayDialogLine", addressee: { $type: "scnActorId", id: V },
    femaleLipsyncAnimationName: cname(`f_${LINE_HEX}`), maleLipsyncAnimationName: cname(`m_${LINE_HEX}`),
    itemId: { $type: "scnscreenplayItemId", id: 1 }, locstringId: { $type: "scnlocLocstringId", ruid: LINE_RUID }, speaker: { $type: "scnActorId", id: ANGIE },
    usage: { $type: "scnscreenplayLineUsage", playerGenderMask: { $type: "scnGenderMask", mask: 3 } },
  };
  const vd = [], vp = [];
  for (const locale of ["db_db", "en_us"]) {
    const variantId = stableId(`${variant}/text/${locale}`);
    vd.push({ $type: "scnlocLocStoreEmbeddedVariantDescriptorEntry", localeId: locale, locstringId: { $type: "scnlocLocstringId", ruid: LINE_RUID }, signature: { $type: "scnlocSignature", val: "3" }, variantId: { $type: "scnlocVariantId", ruid: variantId }, vpeIndex: vp.length });
    vp.push({ $type: "scnlocLocStoreEmbeddedVariantPayloadEntry", content: LINE_TEXT, variantId: { $type: "scnlocVariantId", ruid: variantId } });
  }
  const interruption = await inst.make("scnInterruptionScenario", {
    enabled: 1, id: { $type: "scnInterruptionScenarioId", id: 0 }, name: cname("Default"), playInterruptLine: 1, playingLinesBehavior: "Default", talkOnReturn: 1,
    interruptConditions: [handle(await inst.make("scnCheckSpeakersDistanceInterruptCondition", { params: { $type: "scnCheckSpeakersDistanceInterruptConditionParams", comparisonType: "Greater", distance: 6 } }))],
    returnConditions: [handle(await inst.make("scnCheckSpeakersDistanceReturnCondition", { params: { $type: "scnCheckSpeakersDistanceReturnConditionParams", comparisonType: "Less", distance: 5 } }))],
  });
  const refs = await inst.make("scnSRRefCollection", {
    lipsyncAnimSets: [{ $type: "scnLipsyncAnimSetSRRef", asyncRefLipsyncAnimSet: resource(LIPSYNC, "Soft"), lipsyncAnimSet: resource("") }],
    cinematicAnimSets: cinematic,
  });
  return inst.make("scnSceneResource", {
    cookingPlatform: "PLATFORM_PC",
    actors: [actor],
    playerActors: [player],
    localMarkers: [{
      $type: "scnLocalMarker",
      name: cname(SPOT),
      // 2 m ahead of the scene's origin, turned to face back towards it (a half turn about Z).
      transformLS: { $type: "Transform", position: { $type: "Vector4", X: 0, Y: 2, Z: 0, W: 1 }, orientation: { $type: "Quaternion", i: 0, j: 0, k: 1, r: 0 } },
    }],
    interruptionScenarios: [interruption],
    resouresReferences: refs,
    sceneGraph: handle(await inst.make("scnSceneGraph", { graph, startNodes: [nodeId(1)], endNodes: [nodeId(2)] })),
    entryPoints: [{ $type: "scnEntryPoint", name: cname("start"), nodeId: nodeId(1) }],
    exitPoints: [{ $type: "scnExitPoint", name: cname("end"), nodeId: nodeId(2) }],
    screenplayStore: await inst.make("scnscreenplayStore", { lines: [line], options: [] }),
    locStore: await inst.make("scnlocLocStoreEmbedded", { vdEntries: vd, vpEntries: vp }),
    debugSymbols: await inst.make("scnDebugSymbols", {
      performersDebugSymbols: [
        { $type: "scnPerformerSymbol", editorPerformerId: stableId(`${variant}/performer/V`), performerId: { $type: "scnPerformerId", id: V * 256 + 1 }, entityRef: entityRef({ reference: nodeRef("#player") }) },
        { $type: "scnPerformerSymbol", editorPerformerId: stableId(`${variant}/performer/Angie`), performerId: { $type: "scnPerformerId", id: ANGIE * 256 + 1 }, entityRef: found ? entityRef({ type: "Tag", names: [cname(TAG)] }) : entityRef({}) },
      ],
      sceneEventsDebugSymbols: probe ? [] : [
        { $type: "scnSceneEventSymbol", editorEventId: "268435456", originNodeId: nodeId(3), sceneEventIds: [{ $type: "scnSceneEventId", id: stableId(`${variant}/facial`) }] },
        { $type: "scnSceneEventSymbol", editorEventId: "268435457", originNodeId: nodeId(3), sceneEventIds: [{ $type: "scnSceneEventId", id: lineEvent }] },
        { $type: "scnSceneEventSymbol", editorEventId: "268435458", originNodeId: nodeId(3), sceneEventIds: [{ $type: "scnSceneEventId", id: stableId(`${variant}/body`) }] },
      ],
      sceneNodesDebugSymbols: [1, 2, 3].map((id) => ({ $type: "scnNodeSymbol", editorEventId: "18446744073709551615", editorNodeId: nodeId(id), nodeId: nodeId(id) })),
      workspotsDebugSymbols: [],
    }),
    sceneCategoryTag: "minorQuests",
    version: 5,
  });
}

// ---- the phase (EDGEquest's GraphBuilder) -------------------------------------------------------------

class GraphBuilder {
  constructor(inst) {
    this.inst = inst;
    this.nodes = [];
    this.next = 0;
  }
  async node(type, fields, inputs, outputs) {
    const id = this.next++;
    const sockets = new Map();
    const socket = (name, kind) => {
      const s = handle({ $type: "questSocketDefinition", connections: [], name: cname(name), type: kind });
      sockets.set(name, s);
      return s;
    };
    const list = [socket("CutDestination", "CutDestination"), ...inputs.map((n) => socket(n, "Input")), ...outputs.map((n) => socket(n, "Output"))];
    const node = handle(await this.inst.make(type, { ...fields, id, sockets: list }));
    this.nodes.push(node);
    return { id, node, sockets };
  }
  connect(from, out, to, input) {
    const a = from.sockets.get(out), b = to.sockets.get(input);
    if (!a || !b) throw new Error(`No socket ${out} on node ${from.id} or ${input} on node ${to.id}`);
    const c = handle({ $type: "graphGraphConnectionDefinition", source: a, destination: b });
    a.data.connections.push(c);
    b.data.connections.push(c);
  }
}

async function writePhase(inst) {
  const g = new GraphBuilder(inst);
  const input = await g.node("questInputNodeDefinition", { socketName: cname("In1") }, [], ["Out"]);
  for (const variant of VARIANTS) {
    const fact = FACTS[variant];
    const type = handle(await inst.make("questVarComparison_ConditionType", { factName: fact, value: 1, comparisonType: "GreaterOrEqual" }));
    const cond = handle(await inst.make("questFactsDBCondition", { type }));
    const wait = await g.node("questPauseConditionNodeDefinition", { condition: cond }, ["In"], ["Out"]);
    const reset = await g.node("questFactsDBManagerNodeDefinition", { type: handle(await inst.make("questSetVar_NodeType", { factName: fact, value: 0, setExactValue: 1 })) }, ["In"], ["Out"]);
    const location = { $type: "scnWorldMarker", type: "Tag", tag: cname("around_player"), nodeRef: nodeRef("") };
    const scene = await g.node("questSceneNodeDefinition", { sceneFile: resource(FILES[variant]), sceneLocation: location }, ["start"], ["end"]);
    // <fact>_done set to 1 when the scene ends: REDnode's scenes.play waits for it (2026-12-12).
    const done = await g.node("questFactsDBManagerNodeDefinition", { type: handle(await inst.make("questSetVar_NodeType", { factName: `${fact}_done`, value: 1, setExactValue: 1 })) }, ["In"], ["Out"]);
    g.connect(input, "Out", wait, "In");
    g.connect(wait, "Out", reset, "In");
    g.connect(reset, "Out", scene, "start");
    g.connect(scene, "end", done, "In");
    g.connect(done, "Out", wait, "In"); // again, whenever the fact is set again
  }
  await g.node("questOutputNodeDefinition", { socketName: cname("Out1"), type: "Terminating" }, ["In"], []);
  const graph = handle(await inst.make("questGraphDefinition", { nodes: g.nodes }));
  return inst.make("questQuestPhaseResource", { cookingPlatform: "PLATFORM_PC", graph, phasePrefabs: [], inplacePhases: [] });
}

// ---- making it -------------------------------------------------------------------------------------------

const bridge = startBridge();
try {
  const inst = new Instances(bridge);
  const tree = path.join(out, "archive");
  const packed = path.join(out, "packed");
  fs.mkdirSync(tree, { recursive: true });
  if (LIPSYNC_FILE) {
    fs.mkdirSync(path.dirname(path.join(tree, LIPSYNC)), { recursive: true });
    fs.copyFileSync(LIPSYNC_FILE, path.join(tree, LIPSYNC));
    console.log(`her lip sync set: ${LIPSYNC} (written, from ${LIPSYNC_FILE})`);
  }
  const write = async (rel, root) => {
    const outFile = path.join(tree, rel);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    await bridge.call("cr2w.fromJson", { outFile, json: JSON.stringify(cr2wJson(root)) });
    console.log(`wrote ${rel}`);
  };
  // Angie's actor in the game's meeting scene, read on this PC: her cinematic animation sets, copied as
  // they are (every scene whose actor listed none crashed at its end, releasing an entry with no id).
  const meeting = path.join(out, "mq306_04b_angie_meeting.scene");
  await bridge.call("archive.extract", { path: MEETING, outFile: meeting });
  const mj = await bridge.call("cr2w.fileToJson", { file: meeting });
  const md = JSON.parse(typeof mj === "string" ? mj : mj.json).Data.RootChunk;
  const angie = md.actors.find((a) => a.actorName === "Angie");
  const cinematic = angie.bodyCinematicAnimSets.map((r) => md.resouresReferences.cinematicAnimSets[r.id]);
  // Her sets there are all seated; she stands here, so the women's arms-crossed stand goes in too, for the body idle.
  cinematic.push({ $type: "scnCinematicAnimSetSRRef", asyncAnimSet: { DepotPath: { $type: "ResourcePath", $storage: "string", $value: CROSSED_SET }, Flags: "Soft" }, isOverride: 1, priority: 200 });
  // Her facial idle in the meeting scene: the head idle event given to her performer (actor 1 there, so 257).
  const facialIdle = md.sceneGraph.Data.graph.flatMap((n) => n.Data.events ?? []).map((e) => e.Data)
    .find((e) => e.$type === "scnChangeIdleAnimEvent" && e.performer?.id === 257 && e.actorComponent?.$value === "head");
  if (!facialIdle) throw new Error("no facial idle for Angie in the meeting scene");
  if (LINE_HEX !== "2CE9C077837E0000" && !args.includes("--text")) {
    const ls = md.locStore?.Data ?? md.locStore;
    const ofLine = (ls?.vdEntries ?? []).filter((d) => d.locstringId?.ruid === LINE_RUID);
    const desc = ofLine.find((d) => String(d.localeId) === "en_us") ?? ofLine.find((d) => String(d.localeId) === "db_db");
    const pay = desc && (ls?.vpEntries ?? []).find((v) => v.variantId?.ruid === desc.variantId?.ruid);
    if (!pay) throw new Error(`no English text for line ${LINE_HEX} in the meeting scene`);
    LINE_TEXT = pay.content;
  }
  console.log(`her line: ${LINE_HEX} (${LINE_MS} ms) "${LINE_TEXT}"; body idle ${BODY_IDLE_ON ? "on" : "off"}`);
  console.log(`her facial idle: ${facialIdle.bakedFacialTransition?.toIdleFemale?.$value} (${facialIdle.bakedFacialTransition?.facialKey_Female?.$value})`);
  console.log(`her cinematic sets: ${cinematic.map((c) => c.asyncAnimSet.DepotPath.$value.split("\\").pop()).join(", ")}`);
  for (const variant of VARIANTS) await write(FILES[variant], await writeScene(inst, variant, cinematic, facialIdle));
  await write(FILES.phase, await writePhase(inst));
  const r = await bridge.call("project.pack", { dir: tree, outDir: packed, modName: "zzz_rednode_s69" });
  const archive = r.archive ?? r.path ?? JSON.stringify(r);
  const xl = `${archive}.xl`;
  fs.writeFileSync(xl, `# #69 round 3, REDnode's scene spike (tools/spikes/s69-scene/make.mjs).\nquest:\n  phases:\n    - path: ${FILES.phase}\n      parent: cyberpunk2077.quest\n`, "utf8");
  console.log(`packed ${archive}\nwrote ${xl}`);
  // Read back, to see the files hold what was written.
  for (const rel of Object.values(FILES)) {
    const j = await bridge.call("cr2w.fileToJson", { file: path.join(tree, rel) });
    const text = typeof j === "string" ? j : j.json;
    console.log(`read back ${rel}: ${text ? `${text.length} characters` : JSON.stringify(j).slice(0, 200)}`);
  }
} finally {
  bridge.stop();
}
