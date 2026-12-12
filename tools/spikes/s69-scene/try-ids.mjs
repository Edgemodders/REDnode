// The try-id spike (TR1, 2026-12-12, the owner's yes): can a made line be tried in the running game with no
// restart? REDnode registers a few line ids once (a voice-over map and a subtitle map through ArchiveXL), each
// with a fixed .wem path; "Try in Game" would swap new audio and a new lip clip in under the same id.
//
//   node try-ids.mjs <outFolder> --version 1   the archive installed before the game starts
//   node try-ids.mjs <outFolder> --version 2   the one swapped in while playing
//
// Version 1: try line 1 is registered with V's take "Home. Something feels different." (EDGEquest_Q2's .wem);
// try line 2 has a scene and a lip clip but no registration. Version 2: try line 1's .wem holds another take,
// "Long day. Not now.", at the same path; try line 2 is registered, with "Was the door always this color?".
// So, after the swap: try 1 says the new words if a swapped .wem plays its new audio; try 2 speaks at all only
// if a registration added mid-game is read without a restart.
//
// Scenes and the phase come from EDGEquest's writer (#12); the lip clips are REDcode's made clip (#51), renamed
// per id; Speak spike's TRY buttons play them through scenes.play. Needs the EDGEquest and EDGEquest_Q2
// checkouts beside this repo, and REDcode's LipSyncProbe project.
import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";

const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--version");
const version = Number(args[args.indexOf("--version") + 1] ?? "1");
if (!out || ![1, 2].includes(version)) {
  console.error("usage: node try-ids.mjs <outFolder> --version 1|2");
  process.exit(2);
}
const require = createRequire("E:/Modding/Cyberpunk 2077/EDGEquest/extensions/edgequest/package.json");
const core = require("./dist/core.js");

const Q2 = "E:\\Modding\\Cyberpunk 2077\\Projects\\EDGEquest_Q2\\source\\archive\\mod\\edgemodders\\eq_test\\vo";
const MADE_SET = "E:\\Modding\\Cyberpunk 2077\\Projects\\LipSyncProbe\\source\\archive\\lipsyncprobe\\lipsync\\en-us\\judy.anims";
const MADE_CLIP = "f_47D34481EC97E33C"; // REDcode's clip from V's take of "Home. Something feels different."
const MEETING = "ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting.scene";
const TAG = "rednode_s69_angie";
const DIR = "mod\\rednode\\try";

function fnv1a64(s) {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return h;
}
const tryId = (n) => fnv1a64(`rednode_try_${n}`) & 0x7fffffffffffffffn;
const hex = (id) => id.toString(16).toUpperCase().padStart(16, "0");
const TRIES = [
  { n: 1, ms: 3600, text: "REDnode try line 1", wem: { 1: "47d34481ec97e33c", 2: "4d453cf448b9e36a" }, registered: { 1: true, 2: true } },
  { n: 2, ms: 1680, text: "REDnode try line 2", wem: { 1: null, 2: "00c6d5b1fbe641d8" }, registered: { 1: false, 2: true } },
];

const res = (p) => ({ DepotPath: { $type: "ResourcePath", $storage: "string", $value: p }, Flags: "Soft" });
const jsonResource = (data) => ({
  Header: { WolvenKitVersion: "8.16.1", WKitJsonVersion: "0.0.9", GameVersion: 2510, ExportedDateTime: new Date().toISOString(), DataType: "CR2W", ArchiveFileName: "" },
  Data: { Version: 195, BuildVersion: 0, RootChunk: { $type: "JsonResource", cookingPlatform: "PLATFORM_PC", root: { HandleId: "0", Data: data } }, EmbeddedFiles: [] },
});

const settings = core.vscodeUserSettings();
const game = await core.resolveGame(settings, {}, true);
const choice = core.resolveBridge(settings);
const bridge = new core.BridgeClient({ exe: choice.exe, gamePath: game.path, dotnetRoot: choice.dotnetRoot });
bridge.start();
try {
  let info = await bridge.info();
  if (!info.gameLoaded) info = await bridge.load(game.path);
  const tree = path.join(out, `v${version}`, "archive");
  const packed = path.join(out, `v${version}`, "packed");
  fs.rmSync(path.join(out, `v${version}`), { recursive: true, force: true });
  fs.mkdirSync(path.join(tree, DIR, "vo"), { recursive: true });
  fs.mkdirSync(path.join(tree, DIR, "loc", "en-us", "subtitles"), { recursive: true });
  fs.mkdirSync(packed, { recursive: true });
  const write = async (rel, doc) => bridge.call("cr2w.fromJson", { outFile: path.join(tree, rel), json: JSON.stringify(doc) });

  const vo = [], subs = [];
  for (const t of TRIES) {
    const id = tryId(t.n), h = hex(id);
    t.id = id.toString();
    t.hex = h;
    // The lip clip: REDcode's made clip under this try id's name, in a set of its own.
    const r = await bridge.call("cr2w.fileToJson", { file: MADE_SET });
    const set = typeof r === "string" ? JSON.parse(r) : r.json ? JSON.parse(r.json) : r;
    set.Data.RootChunk.animations = set.Data.RootChunk.animations.filter((a) => a.Data.animation.Data.name.$value === MADE_CLIP);
    set.Data.RootChunk.animations[0].Data.animation.Data.name.$value = `f_${h}`;
    await write(`${DIR}\\try_${t.n}.anims`, set);
    const wem = t.wem[version];
    if (wem) {
      for (const g of ["f", "m"]) fs.copyFileSync(path.join(Q2, `v_eq_test_${g}_${wem}.wem`), path.join(tree, DIR, "vo", `try_${t.n}_${g}.wem`));
    }
    if (t.registered[version]) {
      vo.push({ $type: "locVoLineEntry", femaleResPath: res(`${DIR}\\vo\\try_${t.n}_f.wem`), maleResPath: res(`${DIR}\\vo\\try_${t.n}_m.wem`), stringId: t.id });
      subs.push({ $type: "localizationPersistenceSubtitleEntry", femaleVariant: t.text, maleVariant: "", stringId: t.id });
    }
  }
  await write(`${DIR}\\loc\\en-us\\voiceovermap.json`, jsonResource({ $type: "locVoiceoverMap", entries: vo }));
  await write(`${DIR}\\loc\\en-us\\subtitles\\try.json`, jsonResource({ $type: "localizationPersistenceSubtitleEntries", entries: subs }));
  await write(`${DIR}\\loc\\en-us\\subtitlemap.json`, jsonResource({ $type: "localizationPersistenceSubtitleMap", entries: [{ $type: "localizationPersistenceSubtitleMapEntry", subtitleFile: res(`${DIR}\\loc\\en-us\\subtitles\\try.json`), subtitleGroup: { $type: "CName", $storage: "string", $value: "quest" } }] }));

  // The scenes and the phase, by EDGEquest's writer.
  const w = await core.writeSpeakingFiles(bridge, {
    outDir: tree,
    scenes: TRIES.map((t) => ({ path: `${DIR}\\try_${t.n}.scene`, actors: [{ name: "Angie", tag: TAG, from: { scene: MEETING }, lipsync: `${DIR}\\try_${t.n}.anims` }], lines: [{ speaker: "Angie", stringId: t.id, ms: t.ms }] })),
    phase: { path: `${DIR}\\try.questphase`, slots: TRIES.map((t) => ({ scene: `${DIR}\\try_${t.n}.scene`, fact: `rednode_try_${t.n}` })) },
  });
  if (w.errors.length) throw new Error(w.errors.join("; "));
  for (const x of w.warnings) console.log(`warning: ${x}`);
  const p = await bridge.call("project.pack", { dir: tree, outDir: packed, modName: "zzz_rednode_try" });
  fs.writeFileSync(path.join(packed, "zzz_rednode_try.archive.xl"), [
    "# REDnode's try-id spike (tools/spikes/s69-scene/try-ids.mjs).",
    "quest:",
    "  phases:",
    `    - path: ${DIR}\\try.questphase`,
    "      parent: cyberpunk2077.quest",
    "localization:",
    "  subtitles:",
    `    en-us: ${DIR}\\loc\\en-us\\subtitlemap.json`,
    "  vomaps:",
    `    en-us: ${DIR}\\loc\\en-us\\voiceovermap.json`,
    "",
  ].join("\n"), "utf8");
  console.log(`version ${version}: ${p.archive} (${p.files} files)`);
  for (const t of TRIES) console.log(`  try ${t.n}: id ${t.id} (${t.hex}), fact rednode_try_${t.n}, voice ${t.wem[version] ?? "none"}, ${t.registered[version] ? "registered" : "not registered"}`);
} catch (e) {
  console.error("FAILED", e.message ?? e);
  process.exitCode = 1;
} finally {
  bridge.stop();
}
