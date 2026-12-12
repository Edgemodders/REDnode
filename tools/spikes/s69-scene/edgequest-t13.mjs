// EDGEquest's test 13 through its own writer (#12, EDGEquest 150d135): two speaking scenes and a two-slot phase,
// packed as zzz_edgequest_t13.archive with its .xl. node t13.mjs <work folder>
import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";

const work = process.argv[2];
const require = createRequire("E:/Modding/Cyberpunk 2077/EDGEquest/extensions/edgequest/package.json");
const core = require("./dist/core.js");

const MEETING = "ep1\\quest\\minor_quests\\mq306\\scenes\\mq306_04b_angie_meeting.scene";
const TAG = "rednode_s69_angie"; // the tag Speak spike's A1w gives her
const DIR = "mod\\edgequest\\t13";
const MADE = `${DIR}\\angie_made.anims`;
const MADE_FROM = process.env.T13_MADE ?? "E:\\Modding\\Cyberpunk 2077\\Projects\\LipSyncProbe\\source\\archive\\lipsyncprobe\\lipsync\\en-us\\judy.anims";

const settings = core.vscodeUserSettings();
const game = await core.resolveGame(settings, {}, true);
const choice = core.resolveBridge(settings);
console.log(`game ${game?.path}, REDbridge ${choice?.exe}`);
const bridge = new core.BridgeClient({ exe: choice.exe, gamePath: game.path, dotnetRoot: choice.dotnetRoot });
bridge.start();
try {
  let info = await bridge.info();
  if (!info.gameLoaded) info = await bridge.load(game.path);
  const outDir = path.join(work, "archive");
  const packed = path.join(work, "packed");
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, DIR), { recursive: true });
  fs.mkdirSync(packed, { recursive: true });
  fs.copyFileSync(MADE_FROM, path.join(outDir, MADE)); // REDcode's set: f_47D34481EC97E33C from V's take
  const angie = (extra = {}) => ({ name: "Angie", tag: TAG, from: { scene: MEETING }, ...extra });
  const r = await core.writeSpeakingFiles(bridge, {
    outDir,
    projectDir: "E:\\Modding\\Cyberpunk 2077\\Projects\\EDGEquest_Q2",
    scenes: [
      { path: `${DIR}\\angie_a.scene`, actors: [angie()], lines: [{ speaker: "Angie", stringId: "0x2CE9C077837E0000" }] },
      { path: `${DIR}\\angie_b.scene`, actors: [angie({ lipsync: MADE })], lines: [{ speaker: "Angie", stringId: "5175555721589678908", ms: 3600 }] },
    ],
    phase: { path: `${DIR}\\t13.questphase`, slots: [{ scene: `${DIR}\\angie_a.scene`, fact: "rednode_t13_a" }, { scene: `${DIR}\\angie_b.scene`, fact: "rednode_t13_b" }] },
    xl: path.join(packed, "zzz_edgequest_t13.archive.xl"),
  });
  console.log(JSON.stringify({ files: r.files, errors: r.errors, warnings: r.warnings, lines: r.lines }, null, 1));
  if (r.errors.length) process.exit(1);
  const p = await bridge.call("project.pack", { dir: outDir, outDir: packed, modName: "zzz_edgequest_t13" });
  console.log("packed:", JSON.stringify(p));
  console.log(fs.readdirSync(packed).join(", "));
  console.log(fs.readFileSync(path.join(packed, "zzz_edgequest_t13.archive.xl"), "utf8"));
} catch (e) {
  console.error("FAILED", e.message ?? e);
  process.exitCode = 1;
} finally {
  bridge.stop();
}
