// Proton Tools' service: the file reads behind the page's four tabs. It runs in the REDnode host,
// which under Proton is a Windows program inside the game's Wine prefix: Windows paths work as
// usual, Z:\ is the whole Linux file system, and Wine's own winepath.exe converts between the two.
// Everything here only reads, except winepath, which only answers.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const LOG_LINES = 400;

// ---------- small helpers ----------

const exists = (p) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};
const readText = (p) => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};
const newest = (dir, test) => {
  try {
    return fs
      .readdirSync(dir)
      .filter(test)
      .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
      .map((f) => path.join(dir, f.n))[0] ?? null;
  } catch {
    return null;
  }
};

/** A PE file's version from its VS_FIXEDFILEINFO (signature 0xFEEF04BD), or null. */
function peVersion(file) {
  let b;
  try {
    b = fs.readFileSync(file);
  } catch {
    return null;
  }
  const sig = Buffer.from([0xbd, 0x04, 0xef, 0xfe]);
  const i = b.indexOf(sig);
  if (i < 0 || i + 16 > b.length) return null;
  const ms = b.readUInt32LE(i + 8);
  const ls = b.readUInt32LE(i + 12);
  return `${ms >>> 16}.${ms & 0xffff}.${ls >>> 16}.${ls & 0xffff}`;
}

/**
 * A PE file's ProductVersion text from its StringFileInfo, or null. Some plugins (Codeware) put a
 * build number in the numeric version that does not fit its 16 bits, so their text is the one to read.
 */
function peProductVersion(file) {
  let b;
  try {
    b = fs.readFileSync(file);
  } catch {
    return null;
  }
  const key = Buffer.from('ProductVersion\0', 'utf16le');
  const i = b.indexOf(key);
  if (i < 0) return null;
  let p = i + key.length;
  while (p + 1 < b.length && b[p] === 0 && b[p + 1] === 0) p += 2; // padding
  let end = p;
  while (end + 1 < b.length && !(b[end] === 0 && b[end + 1] === 0)) end += 2;
  const text = b.subarray(p, end).toString('utf16le').trim();
  return text || null;
}

/** Wine's path converter: -u Windows to Linux, -w Linux to Windows. Null off Wine or on failure. */
function winepath(flag, p) {
  try {
    return execFileSync('winepath.exe', [flag, p], { encoding: 'utf8', timeout: 5000, windowsHide: true }).trim() || null;
  } catch {
    return null;
  }
}

// ---------- where things are ----------

/** The game folder: the packaged host sits in <game>\red4ext\plugins\REDnode\host. */
function gameDir() {
  const given = process.env.REDNODE_GAME_DIR;
  if (given && exists(given)) return given;
  const fromHost = path.resolve(path.dirname(process.execPath), '..', '..', '..', '..');
  if (exists(path.join(fromHost, 'red4ext'))) return fromHost;
  const steam = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Cyberpunk 2077';
  return exists(steam) ? steam : null;
}

const appData = () => process.env.APPDATA ?? path.join(process.env.USERPROFILE ?? 'C:\\users\\steamuser', 'AppData', 'Roaming');
const localAppData = () => process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE ?? 'C:\\users\\steamuser', 'AppData', 'Local');

/** What the Wine side knows about itself: Linux, the prefix and its Proton. */
function wine() {
  const kernel = readText('Z:\\proc\\version');
  if (!kernel) return { wine: false };
  const driveC = winepath('-u', 'C:\\');
  const prefix = driveC ? driveC.replace(/\/drive_c\/?$/, '') : null;
  const compat = prefix ? path.posix.dirname(prefix) : null;
  const z = (unix) => (unix ? 'Z:' + unix.replace(/\//g, '\\') : null);
  // Proton writes compatdata/version (the prefix's own version) and config_info, whose second line
  // is a folder inside the Proton tool that made the prefix: its version file is three levels up.
  const prefixVersion = compat ? readText(z(compat + '/version'))?.trim() ?? null : null;
  let proton = null;
  let protonDir = null;
  const info = compat ? readText(z(compat + '/config_info')) : null;
  const toolLine = info?.split(/\r?\n/)[1];
  if (toolLine) {
    protonDir = toolLine.replace(/\/files\/share\/fonts\/?$/, '').replace(/\/+$/, '');
    proton = readText(z(protonDir + '/version'))?.trim().split(/\s+/).slice(1).join(' ') || null;
  }
  // A Steam Flatpak keeps everything under ~/.var/app/com.valvesoftware.Steam.
  const flatpak = /\/\.var\/app\/com\.valvesoftware\.Steam\//.test(prefix ?? '');
  return {
    wine: true,
    kernel: kernel.split(' ').slice(0, 3).join(' '),
    prefix,
    compatData: compat,
    prefixVersion,
    proton,
    protonDir,
    flatpak,
    appId: compat ? path.posix.basename(compat) : null,
  };
}

/** The prefix's drive letters and where each points on Linux (Wine keeps them as links). */
function drives(w) {
  if (!w.wine || !w.prefix) return [];
  const out = [];
  for (const letter of 'cdefghijklmnopqrstuvwxyz') {
    const win = `${letter.toUpperCase()}:\\`;
    if (!exists(win)) continue;
    out.push({ drive: `${letter.toUpperCase()}:`, unix: winepath('-u', win) });
  }
  return out;
}

// ---------- the four tabs ----------

/** The places players and modders look for, in both forms. */
export function paths() {
  const game = gameDir();
  const w = wine();
  const rows = [
    ['Game folder', game],
    ['REDnode', game && path.join(game, 'red4ext', 'plugins', 'REDnode')],
    ['REDnode apps', game && path.join(game, 'red4ext', 'plugins', 'REDnode', 'apps')],
    ['RED4ext logs (REDnode, REDswap, overlay)', game && path.join(game, 'red4ext', 'logs')],
    ['redscript logs', game && path.join(game, 'r6', 'logs')],
    ['Mod archives', game && path.join(game, 'archive', 'pc', 'mod')],
    ['REDnode settings', path.join(appData(), '@rednode', 'overlay')],
    ['REDnode data (editor channel, REDbridge)', path.join(localAppData(), 'REDnode')],
    ['Shared keys', path.join(appData(), 'Edgemodders', 'keys')],
  ]
    .filter(([, win]) => win)
    .map(([name, win]) => ({ name, win, unix: w.wine ? winepath('-u', win) : null, found: exists(win) }));
  return { wine: w.wine, prefix: w.prefix ?? null, rows, drives: drives(w) };
}

/** Converts a path either way: a Linux path (starts with / or ~) to Windows, anything else to Linux. */
export function convert(text) {
  const t = String(text ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!t) return { from: t, to: null, note: 'Paste a path' };
  if (!readText('Z:\\proc\\version')) return { from: t, to: null, note: 'Not running under Wine or Proton: nothing to convert' };
  if (t.startsWith('/')) return { from: t, to: winepath('-w', t), direction: 'Linux to Windows' };
  return { from: t, to: winepath('-u', t), direction: 'Windows to Linux' };
}

/** The setup, one row per thing that can go wrong, each ok, warn, bad or info. */
export function check() {
  const game = gameDir();
  const w = wine();
  const rows = [];
  const row = (name, state, value, fix = null) => rows.push({ name, state, value, fix });

  if (w.wine) {
    row('Running under', 'ok', `Wine on ${w.kernel}`);
    row('Proton', w.proton ? 'ok' : 'info', w.proton ?? 'not found from the prefix', null);
    row('Game prefix', 'info', w.prefix ?? 'unknown');
  } else {
    row('Running under', 'info', 'Windows, not Proton: this pack is for Proton players; Paths and Logs still work');
  }

  // Visual C++: RED4ext needs a newer runtime than Proton's own (error 998 otherwise). If REDnode
  // runs, RED4ext loaded, so this row mostly says what a Proton update could undo.
  const vc = peVersion('C:\\windows\\system32\\msvcp140.dll');
  const vcMajor = vc ? Number(vc.split('.')[1]) : 0;
  row('Visual C++ runtime (msvcp140)', vc && vcMajor >= 40 ? 'ok' : 'warn', vc ?? 'not found', vc && vcMajor >= 40 ? null : 'vcredist');

  // RED4ext and its plugins, from RED4ext's newest log.
  const r4 = game ? newest(path.join(game, 'red4ext', 'logs'), (n) => /^red4ext-.*\.log$/.test(n)) : null;
  const r4log = r4 ? readText(r4) ?? '' : '';
  const r4ver = /RED4ext \(v([\d.]+)\)/.exec(r4log)?.[1];
  row('RED4ext', r4ver ? 'ok' : 'warn', r4ver ?? 'no log found');
  const plugins = [...r4log.matchAll(/\] (\S+) \(version: ([^,]+),/g)].map((m) => `${m[1]} ${m[2]}`);
  row('RED4ext plugins', plugins.length ? 'ok' : 'warn', plugins.join(', ') || 'none in the log');

  // redscript: its files carry no version, so its log tells 0.5 (dates as "Sun, 29 Nov 2026 ...")
  // from 1.0 (dates as 2026-11-30T...Z), and whether the last compile passed.
  const rs = game ? readText(path.join(game, 'r6', 'logs', 'redscript_rCURRENT.log')) : null;
  if (!rs) {
    row('redscript', 'warn', 'no log: redscript is not installed, or has not run yet');
  } else {
    const line = /\[\w+ - ([^\]]+)\]/.exec(rs)?.[1] ?? '';
    const series = /^\d{4}-\d\d-\d\dT/.test(line) ? '1.0 or later' : '0.5';
    const failed = /Compilation failed|fatal errors/i.test(rs);
    const clash = /OVERRIDE_RETURN_TYPE_MISMATCH/.test(rs) && /Codeware/.test(rs);
    if (clash) row('redscript', 'bad', `${series}: the compile failed on Codeware's scripts`, 'redscript');
    else if (failed) row('redscript', 'bad', `${series}: the last compile failed; see the redscript log in Logs`);
    else row('redscript', series === '0.5' ? 'ok' : 'info', `${series}: the last compile passed`, series === '0.5' ? null : 'redscript');
  }
  const cwFile = game ? path.join(game, 'red4ext', 'plugins', 'Codeware', 'Codeware.dll') : null;
  const cw = cwFile && exists(cwFile) ? peProductVersion(cwFile) ?? peVersion(cwFile) ?? 'installed' : null;
  row('Codeware', cw ? 'ok' : 'info', cw ?? 'not installed (only the packages that ask for it need it)');

  // REDnode's overlay: the host log says how it draws.
  const host = game ? readText(path.join(game, 'red4ext', 'logs', 'rednode-overlay.log')) : null;
  const render = /Render path: (\w+)/.exec(host ?? '')?.[1];
  const rnver = /REDnode overlay host ([\d.]+)/.exec(host ?? '')?.[1];
  row('REDnode', rnver ? 'ok' : 'info', rnver ? `${rnver}, drawing on the ${render ?? '?'} path` : 'version unknown');

  // REDbridge: a copy REDnode fetched, and whether it carries its own .NET (needed under Proton).
  const bridgeRoot = path.join(localAppData(), 'REDnode', 'bridge');
  let bridges = [];
  try {
    bridges = fs
      .readdirSync(bridgeRoot)
      .filter((t) => !t.startsWith('.') && exists(path.join(bridgeRoot, t, 'REDbridge.exe')))
      .map((t) => ({ tag: t, own: exists(path.join(bridgeRoot, t, 'hostfxr.dll')) }));
  } catch {
    // none yet
  }
  if (!bridges.length) row('REDbridge', 'info', "not installed: the Mod Manager's Get REDbridge fetches it for packages that need it");
  else {
    const b = bridges[bridges.length - 1];
    const ok = !w.wine || b.own;
    row('REDbridge', ok ? 'ok' : 'warn', `${b.tag}${b.own ? ', with its own .NET' : ', needs .NET 10 installed'}`, ok ? null : 'redbridge');
  }
  return { wine: w, rows, at: new Date().toISOString() };
}

/** The logs worth reading, newest first within each kind. */
export function logs() {
  const game = gameDir();
  if (!game) return [];
  const r4 = path.join(game, 'red4ext', 'logs');
  const list = [
    ['REDnode overlay host', path.join(r4, 'rednode-overlay.log')],
    ['REDnode mods', path.join(r4, 'rednode-mods.log')],
    ['REDnode plugin', newest(r4, (n) => /^rednode-\d.*\.log$/.test(n))],
    ['RED4ext', newest(r4, (n) => /^red4ext-.*\.log$/.test(n))],
    ['redscript', path.join(game, 'r6', 'logs', 'redscript_rCURRENT.log')],
    ['REDswap', newest(r4, (n) => /^redswap-.*\.log$/.test(n))],
  ];
  return list
    .filter(([, file]) => file && exists(file))
    .map(([name, file]) => ({ name, file, size: fs.statSync(file).size, modified: fs.statSync(file).mtime.toISOString() }));
}

/** The last lines of one of the logs listed above (only those files). */
export function tail(file, lines = LOG_LINES) {
  const allowed = new Set(logs().map((l) => l.file));
  if (!allowed.has(file)) throw new Error(`Not one of the logs: ${file}`);
  const text = readText(file) ?? '';
  const all = text.replace(/\r?\n$/, '').split(/\r?\n/);
  const n = Math.max(1, Math.min(Number(lines) || LOG_LINES, 5000));
  return { file, total: all.length, lines: all.slice(-n) };
}

/** Commands for a Linux terminal, filled in with this machine's paths. */
export function commands() {
  const w = wine();
  const game = gameDir();
  const gameUnix = game && w.wine ? winepath('-u', game) : null;
  const bridgeRoot = path.join(localAppData(), 'REDnode', 'bridge');
  let bridgeUnix = null;
  try {
    const tag = fs.readdirSync(bridgeRoot).filter((t) => exists(path.join(bridgeRoot, t, 'REDbridge.exe'))).pop();
    if (tag && w.wine) bridgeUnix = winepath('-u', path.join(bridgeRoot, tag));
  } catch {
    // none yet
  }
  const pfx = w.prefix ?? '<prefix>';
  const proton = w.protonDir ?? '<Proton folder>';
  const runIn = (cmd) =>
    w.flatpak
      ? `flatpak run --env=WINEPREFIX="${pfx}" --command="${proton}/files/bin/wine" com.valvesoftware.Steam ${cmd}`
      : `WINEPREFIX="${pfx}" "${proton}/files/bin/wine" ${cmd}`;
  const out = [];
  out.push({
    id: 'vcredist',
    title: 'Visual C++ 2022 in the game prefix (RED4ext error 998)',
    why: "Proton's prefix carries an old Visual C++ runtime, too old for RED4ext: it fails with error 998 and an empty log. A big Proton update can rebuild the prefix and bring the old one back. Close the game first.",
    commands: [
      w.flatpak
        ? `flatpak run com.github.Matoking.protontricks ${w.appId ?? '1091500'} -q vcrun2022`
        : `protontricks ${w.appId ?? '1091500'} -q vcrun2022`,
      '# or, without protontricks: download Microsoft\'s installer into the prefix\'s C: drive, then run it with Proton\'s own wine',
      `curl -L -o "${pfx}/drive_c/vc_redist.x64.exe" https://aka.ms/vs/17/release/vc_redist.x64.exe`,
      runIn('"C:\\vc_redist.x64.exe" /install /quiet /norestart'),
    ],
  });
  out.push({
    id: 'launch',
    title: "Steam's launch option for RED4ext",
    why: 'Proton must load RED4ext\'s winmm.dll from the game folder instead of its own. In Steam: Cyberpunk 2077, Properties, General, Launch Options.',
    commands: ['WINEDLLOVERRIDES="winmm,version=n,b" %command%'],
  });
  out.push({
    id: 'redscript',
    title: 'redscript 0.5.32 while redscript 1.0 rejects Codeware',
    why: "redscript 1.0.2 stops on Codeware 1.21.6's generated scripts (OVERRIDE_RETURN_TYPE_MISMATCH) and no script mod runs. 0.5.32 compiles them. Unzip its Windows zip over the game folder, replacing redscript's files.",
    commands: [
      'https://github.com/jac3km4/redscript/releases/tag/v0.5.32',
      gameUnix ? `unzip -o redscript-v0.5.32-windows.zip -d "${gameUnix}"` : 'unzip -o redscript-v0.5.32-windows.zip -d "<game folder>"',
    ],
  });
  out.push({
    id: 'redbridge',
    title: 'REDbridge from a Linux editor or terminal',
    why: "REDbridge is a Windows program: run it with Proton's own wine in the game prefix. Under a Steam Flatpak run it inside the Flatpak, whose runtime has the glibc Proton needs; Steam Linux Runtime's container gives it no stdin. A REDbridge copy needs its own .NET (the self-contained build).",
    commands: [
      runIn(`"${bridgeUnix ?? '<REDbridge folder>'}/REDbridge.exe"${gameUnix ? ` --game "${gameUnix}"` : ''}`),
      '# answers are Windows paths: Z:\\home\\... is /home/...',
    ],
  });
  return { wine: w.wine, commands: out };
}

/** Everything in one text, for a bug report or a support thread. */
export function report() {
  const c = check();
  const lines = ['REDnode Proton Tools report', `at ${c.at}`, ''];
  for (const r of c.rows) lines.push(`${r.state.toUpperCase().padEnd(4)} ${r.name}: ${r.value}`);
  return lines.join('\n');
}
