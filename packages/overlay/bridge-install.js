// Getting REDbridge for players without VS Code (W3): the latest release from GitHub,
// checked against the SHA-256 GitHub gives for it, unpacked into REDnode's own folder,
// and the .NET 10 runtime for this Windows user when the machine has none. Only on the
// player's click in the Mod Manager. REDbridge is GPL-3.0 and lives in its own
// repository; REDnode only downloads it.
//
//   %LOCALAPPDATA%\REDnode\bridge\<tag>\REDbridge.exe
//
// .NET goes where Microsoft's dotnet-install.ps1 puts a per-user runtime,
// %LOCALAPPDATA%\Microsoft\dotnet, with no admin rights and no PATH or DOTNET_ROOT
// change: the host sets DOTNET_ROOT for the REDbridge process alone (a user-level
// DOTNET_ROOT once broke Vortex's .NET check for EDGEdeck).
//
// Under Proton (the host is then a Windows program in the game's Wine prefix) neither .NET's
// installer nor PowerShell runs, and the prefix has no tar.exe: REDnode takes REDbridge's
// self-contained build (-win-x64-selfcontained.zip, .NET inside), unpacks it itself, and needs no
// .NET (Linux and Proton, docs/linux.md).

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFile } = require('node:child_process');

const REPO = 'Edgemodders/REDbridge';
const DOTNET_INSTALL = 'https://dot.net/v1/dotnet-install.ps1';
const HEADERS = { Accept: 'application/vnd.github+json', 'User-Agent': 'REDnode' };

const localAppData = () => process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');

/** Where REDnode keeps the REDbridge copies it fetched, one folder per release tag. */
const bridgeRoot = () => path.join(localAppData(), 'REDnode', 'bridge');

/** Where dotnet-install.ps1 puts a runtime for this Windows user. */
const userDotnetRoot = () => path.join(localAppData(), 'Microsoft', 'dotnet');

function hasNet10(root) {
  try {
    return fs.readdirSync(path.join(root, 'shared', 'Microsoft.NETCore.App')).some((v) => v.startsWith('10.'));
  } catch {
    return false;
  }
}

let wine = null;
/** Whether the host runs under Wine or Proton: Wine's Z: drive is the Linux file system. */
function underWine() {
  if (wine === null) {
    try {
      wine = fs.readFileSync('Z:\\proc\\version', 'utf8').startsWith('Linux');
    } catch {
      wine = false;
    }
  }
  return wine;
}

/** Whether a REDbridge folder carries its own .NET (REDbridge's self-contained build). */
const selfContained = (dir) => fs.existsSync(path.join(dir, 'hostfxr.dll')) && fs.existsSync(path.join(dir, 'coreclr.dll'));

/**
 * Where a .NET 10 runtime is: { root, machine } or null. With aOnlyUser (the clean test),
 * a machine-wide install is not counted.
 */
function dotnet10(aOnlyUser) {
  const machine = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'dotnet');
  if (!aOnlyUser && hasNet10(machine)) return { root: machine, machine: true };
  return hasNet10(userDotnetRoot()) ? { root: userDotnetRoot(), machine: false } : null;
}

/**
 * The newest REDbridge release with a Windows x64 zip:
 * { tag, version, asset, url, size, sha256, page, own }. sha256 is null when GitHub gave none.
 * Under Proton, its self-contained zip (own: true): a prefix gets no .NET.
 */
async function latestRelease() {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: HEADERS });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} when asked for the latest REDbridge release`);
  const rel = await res.json();
  const own = underWine();
  // The usual zip ends in win-x64.zip; the self-contained one in win-x64-selfcontained.zip.
  const asset = (rel.assets ?? []).find((a) => (own ? /win-x64-selfcontained\.zip$/i : /win-x64\.zip$/i).test(a.name));
  if (!asset) {
    throw new Error(
      own
        ? `REDbridge ${rel.tag_name} has no self-contained build (a -win-x64-selfcontained.zip), which REDnode needs under Proton, where .NET cannot be installed`
        : `REDbridge ${rel.tag_name} has no Windows x64 zip`,
    );
  }
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest ?? '');
  return {
    tag: rel.tag_name,
    version: String(rel.tag_name).replace(/^v/, ''),
    asset: asset.name,
    url: asset.browser_download_url,
    size: asset.size,
    sha256: digest ? digest[1].toLowerCase() : null,
    page: rel.html_url,
    own,
  };
}

/** Downloads a URL to a file, with progress(received, total); returns the file's SHA-256. */
async function download(url, file, progress) {
  const res = await fetch(url, { headers: { 'User-Agent': 'REDnode' } });
  if (!res.ok || !res.body) throw new Error(`The download answered ${res.status}: ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(file);
  let received = 0;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      received += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      progress?.(received, total);
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  return hash.digest('hex');
}

function run(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, maxBuffer: 1 << 24 }, (err, stdout, stderr) =>
      err ? reject(Object.assign(err, { output: `${stdout}\n${stderr}` })) : resolve(`${stdout}\n${stderr}`),
    );
  });
}

// Windows' own tar (bsdtar, in Windows 10 1803 and later) unpacks zips. Without it (an older
// Windows, or a Proton prefix, which has neither tar.exe nor a working PowerShell) REDnode unpacks
// the zip itself.
async function unzip(zip, dir) {
  const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  if (!underWine() && fs.existsSync(tar)) {
    await run(tar, ['-xf', zip, '-C', dir]);
    return;
  }
  extractZip(zip, dir);
}

/**
 * Unpacks a zip (stored or deflated entries, no ZIP64: REDbridge's zips are far below 4 GB and
 * 65,535 entries) into dir, refusing any entry that would land outside it.
 */
function extractZip(zip, dir) {
  const b = fs.readFileSync(zip);
  // The end of central directory record: its signature within the last 64 KB plus 22 bytes.
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Not a zip file: no end of central directory');
  const count = b.readUInt16LE(end + 10);
  let p = b.readUInt32LE(end + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('A ZIP64 file, which REDnode does not unpack');
  const root = path.resolve(dir);
  for (let n = 0; n < count; n++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('A broken zip: bad central directory entry');
    const method = b.readUInt16LE(p + 10);
    const packed = b.readUInt32LE(p + 20);
    const size = b.readUInt32LE(p + 24);
    const nameLen = b.readUInt16LE(p + 28);
    const extraLen = b.readUInt16LE(p + 30);
    const commentLen = b.readUInt16LE(p + 32);
    const local = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;

    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`A zip entry outside its folder: ${name}`);
    if (name.endsWith('/')) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    if (b.readUInt32LE(local) !== 0x04034b50) throw new Error(`A broken zip: bad local header for ${name}`);
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const data = b.subarray(start, start + packed);
    let out;
    if (method === 0) out = data;
    else if (method === 8) out = zlib.inflateRawSync(data);
    else throw new Error(`A zip entry packed in a way REDnode does not unpack (method ${method}): ${name}`);
    if (out.length !== size) throw new Error(`A broken zip: ${name} unpacked to ${out.length} bytes, not ${size}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, out);
  }
}

/**
 * Downloads a release, checks it and unpacks it to <bridgeRoot>/<tag>. Returns REDbridge.exe.
 * A release without a SHA-256 from GitHub, or one that does not match, is not unpacked.
 */
async function installRelease(release, { progress, log }) {
  if (!release.sha256) throw new Error(`GitHub gave no SHA-256 for ${release.asset}, so REDnode will not install it`);
  const target = path.join(bridgeRoot(), release.tag);
  const exe = path.join(target, 'REDbridge.exe');
  if (fs.existsSync(exe)) return exe;
  fs.mkdirSync(bridgeRoot(), { recursive: true });
  const work = fs.mkdtempSync(path.join(bridgeRoot(), '.get-'));
  try {
    const zip = path.join(work, release.asset);
    log(`REDbridge: downloading ${release.asset} (${Math.round(release.size / 1048576)} MB) from ${release.url}`);
    const sha256 = await download(release.url, zip, progress);
    if (sha256 !== release.sha256) {
      throw new Error(`${release.asset} did not match GitHub's SHA-256 (got ${sha256}); it was deleted`);
    }
    log(`REDbridge: ${release.asset} matches GitHub's SHA-256; unpacking`);
    const unpacked = path.join(work, 'unpacked');
    fs.mkdirSync(unpacked);
    await unzip(zip, unpacked);
    if (!fs.existsSync(path.join(unpacked, 'REDbridge.exe'))) throw new Error(`${release.asset} has no REDbridge.exe`);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(unpacked, target);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  log(`REDbridge ${release.version} installed at ${exe}`);
  return exe;
}

/** Installs the .NET 10 runtime for this Windows user with Microsoft's script. Returns its root. */
async function installDotnet({ log }) {
  const root = userDotnetRoot();
  fs.mkdirSync(bridgeRoot(), { recursive: true });
  const work = fs.mkdtempSync(path.join(bridgeRoot(), '.dotnet-'));
  try {
    const script = path.join(work, 'dotnet-install.ps1');
    await download(DOTNET_INSTALL, script);
    log(`REDbridge: installing the .NET 10 runtime for this Windows user into ${root}`);
    let output = '';
    try {
      output = await run('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
        '-Channel', '10.0', '-Runtime', 'dotnet', '-InstallDir', root, '-NoPath',
      ]);
    } catch (err) {
      output = err.output ?? '';
      throw new Error(`Microsoft's .NET installer failed: ${err.message.split('\n')[0]}`);
    } finally {
      for (const line of output.split(/\r?\n/)) if (line.trim()) log(`  dotnet-install: ${line.trim()}`);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  if (!hasNet10(root)) throw new Error('The .NET 10 runtime did not install; the host log has the installer\'s lines');
  return root;
}

/** Removes REDnode's older REDbridge copies; one still in use stays until a later try. */
function removeOlder(keepTag, log) {
  let tags = [];
  try {
    tags = fs.readdirSync(bridgeRoot());
  } catch {
    return;
  }
  for (const tag of tags) {
    if (tag === keepTag || tag.startsWith('.')) continue;
    try {
      fs.rmSync(path.join(bridgeRoot(), tag), { recursive: true });
      log(`REDbridge: removed the older copy ${tag}`);
    } catch {
      // Running from that copy: it goes next time.
    }
  }
}

module.exports = { bridgeRoot, dotnet10, latestRelease, installRelease, installDotnet, removeOlder, underWine, selfContained, extractZip, download };
