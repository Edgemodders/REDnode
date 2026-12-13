// Offline check of world.speakSetup and world.speak: the real REDbridge writes and packs; the host's parts
// (archives.reload, scenes.play) are stand-ins that record their calls. node check.mjs <dist> <work>
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import * as fs from "node:fs";
import * as path from "node:path";

const [dist, work] = process.argv.slice(2);
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
globalThis[Symbol.for("rednode.package")] = { id: "speak-check", dir: work, dataDir: path.join(work, "data") };

const require = createRequire("E:/Modding/Cyberpunk 2077/EDGEquest/extensions/edgequest/package.json");
const core = require("./dist/core.js");
const s = core.vscodeUserSettings();
const g = await core.resolveGame(s, {}, true);
const c = core.resolveBridge(s);
const bridge = new core.BridgeClient({ exe: c.exe, gamePath: g.path, dotnetRoot: c.dotnetRoot });
bridge.start();
const kb = { version: "check", source: "check", call: (m, p) => bridge.call(m, p ?? {}) };

const imp = (f) => import(pathToFileURL(path.join(dist, f)).href);
const { kernel } = await imp("pkg.js");
const { archives } = await imp("archives.js");
const { scenes } = await imp("scenes.js");
const { speakSetup, speakLine } = await imp("speak.js");
kernel.bridge = async () => kb;
const swaps = [], plays = [];
archives.reload = async (files) => { swaps.push(files); return { reloaded: files, failed: [], via: "redswap", ms: 1 }; };
scenes.play = async (fact, o) => { plays.push({ fact, o }); return { ended: true, ms: 5000 }; };

let pass = 0, fail = 0;
const ok = (cond, what, detail = "") => { console.log(`${cond ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`); cond ? pass++ : fail++; };
const read = async (file) => JSON.parse((await bridge.call("cr2w.fileToJson", { file })).json ?? "null");

try {
  // A line: REDcode's made set (V's line clip, on Judy's head) and EDGEquest_Q2's .wem.
  const line = {
    set: "E:\\Modding\\Cyberpunk 2077\\Projects\\LipSyncProbe\\source\\archive\\lipsyncprobe\\lipsync\\en-us\\judy.anims",
    clip: "f_47D34481EC97E33C",
    wem: "E:\\Modding\\Cyberpunk 2077\\Projects\\EDGEquest_Q2\\source\\archive\\mod\\edgemodders\\eq_test\\vo\\v_eq_test_f_47d34481ec97e33c.wem",
    seconds: 3.6,
  };
  const r = await speakSetup({ slots: 3, line });
  ok(r.slots.length === 3 && r.restart === true, "setup answers 3 slots and asks for a restart", r.slots.map((x) => x.hex).join(" "));
  ok(swaps.length === 1 && swaps[0].length === 2 && /zzz_rednode_speak\.archive$/.test(swaps[0][0]) && swaps[0][1].endsWith(".xl"), "setup installs the archive and its .xl through archives.reload");
  const xl = fs.readFileSync(swaps[0][1], "utf8");
  ok(/speak\.questphase/.test(xl) && /vomaps:/.test(xl) && /subtitles:/.test(xl), "the .xl adds the phase and both maps");
  const tree = path.join(work, "data", "rednode-speak", "archive", "mod", "rednode", "speak");
  const vo = await read(path.join(tree, "loc", "en-us", "voiceovermap.json"));
  const entries = vo?.Data.RootChunk.root.Data.entries ?? [];
  ok(entries.length === 3 && entries[0].stringId === r.slots[0].stringId && entries[0].femaleResPath.DepotPath.$value === "mod\\rednode\\speak\\vo\\slot_1_f.wem", "the voice-over map reads back: 3 ids, fixed paths");
  const subs = await read(path.join(tree, "loc", "en-us", "subtitles", "speak.json"));
  ok((subs?.Data.RootChunk.root.Data.entries ?? []).length === 3, "the subtitle entries read back");
  const ph = await read(path.join(tree, "speak.questphase"));
  const nodes = ph?.Data.RootChunk.graph.Data.nodes.map((n) => n.Data) ?? [];
  const facts = nodes.filter((n) => n.type?.Data?.factName).map((n) => `${n.type.Data.factName.$value ?? n.type.Data.factName}=${n.type.Data.value}`);
  ok(nodes.length === 2 + 3 * 4 && facts.join() === "rednode_speak_1=0,rednode_speak_1_done=1,rednode_speak_2=0,rednode_speak_2_done=1,rednode_speak_3=0,rednode_speak_3_done=1", "the phase: per slot wait, reset, scene, done", facts.join());
  for (let n = 1; n <= 3; n++) {
    const has = ["slot_" + n + ".scene", "slot_" + n + ".anims", "vo/slot_" + n + "_f.wem", "vo/slot_" + n + "_m.wem"].every((f) => fs.existsSync(path.join(tree, f)));
    ok(has, `setup with a line fills slot ${n}: scene, set and both voices`);
  }
  const s0 = (await read(path.join(tree, "slot_1.scene")))?.Data.RootChunk;
  ok(s0?.actors[0].findActorInWorldParams.actorRef.names.map((x) => x.$value).join() === "rednode_p_none", "a starting slot's scene finds nobody");

  const s1 = await speakLine({ hash: "123", type: "EntityID" }, line, { tag: "rednode_p_check" });
  ok(s1.slot === 1 && s1.ended && swaps.length === 2 && swaps[1].length === 1, "speak fills slot 1, swaps the archive alone, answers the end", JSON.stringify(s1));
  ok(plays[0]?.fact === "rednode_speak_1" && plays[0].o.people.length === 1, "speak plays the slot's fact with the person");
  const sc = await read(path.join(tree, "slot_1.scene"));
  const d = sc?.Data.RootChunk;
  const sline = d?.screenplayStore.lines[0];
  const names = d?.actors[0].findActorInWorldParams.actorRef.names.map((n) => n.$value);
  const ev = d?.sceneGraph.Data.graph.map((n) => n.Data).flatMap((n) => n.events ?? []).map((e) => e.Data.$type);
  ok(sline?.locstringId.ruid === s1.stringId && sline.femaleLipsyncAnimationName.$value === `f_${r.slots[0].hex}`, "the scene's line names the slot's id and clip");
  ok(names?.join() === "rednode_p_check" && d.actors[0].actorId.id === 0 && d.playerActors[0].actorId.id === 1, "the speaker found by the person's tag, numbered 0, V 1");
  ok(ev?.join() === "scnChangeIdleAnimEvent,scnDialogLineEvent", "a facial idle and the line, no body event", ev?.join());
  ok(d?.resouresReferences.lipsyncAnimSets[0].asyncRefLipsyncAnimSet.DepotPath.$value === "mod\\rednode\\speak\\slot_1.anims" && d.resouresReferences.cinematicAnimSets.length > 0, "the slot's set listed, with the speaker's cinematic sets");
  const set = await read(path.join(tree, "slot_1.anims"));
  const clips = set?.Data.RootChunk.animations.map((a) => a.Data.animation.Data.name.$value) ?? [];
  ok(clips.join() === `f_${r.slots[0].hex}`, "the slot's set holds the clip under the slot's id, alone", clips.join());
  ok(fs.statSync(path.join(tree, "vo", "slot_1_f.wem")).size === fs.statSync(line.wem).size && fs.existsSync(path.join(tree, "vo", "slot_1_m.wem")), "the voice file copied to the slot's paths");
  const s2 = await speakLine({ hash: "123", type: "EntityID" }, line, { tag: "rednode_p_check" });
  ok(s2.slot === 2, "the next line takes the next slot", String(s2.slot));
  const packed = path.join(work, "data", "rednode-speak", "packed", "zzz_rednode_speak.archive");
  ok(fs.existsSync(packed) && fs.statSync(packed).size > 10000, "packed", `${fs.statSync(packed).size} bytes`);
  let err = await speakLine({ hash: "1" }, line).catch((e) => e.message);
  ok(/no tag/.test(err), "refuses a person with no tag");
  err = await speakLine({ hash: "1" }, { ...line, clip: undefined }, { tag: "x" }).catch((e) => e.message);
  ok(/2 clips/.test(err), "refuses a set of several clips with no clip named", err);
} catch (e) {
  ok(false, "check", e.stack ?? e.message);
} finally {
  bridge.stop();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
