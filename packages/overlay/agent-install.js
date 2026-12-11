// Getting REDagent from the Mod Manager (the owner's ask, 2026-12-11).
//
// REDagent is a REDnode package released on GitHub (Edgemodders/REDagent) as
// REDagent-<version>.zip, laid out like the game folder: red4ext/plugins/REDnode/apps/redagent/.
// REDnode installs it into a folder of its own, outside the game, %LOCALAPPDATA%\REDnode\apps,
// as it keeps REDbridge in %LOCALAPPDATA%\REDnode\bridge: no mod manager owns that folder, so
// Vortex or EDGEdeck never clash with it, and it survives a game reinstall. A copy in the game's
// apps folder (from Nexus, a mod manager or REDagent's deploy script) wins over it.
//
// The zip is checked against GitHub's SHA-256, and its manifest's "requires": { "rednode" } is
// checked against this REDnode before anything replaces the copy already there. REDagent's
// Agent SDK is not in the zip: REDagent fetches it from npm at its first start, as before.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { download, extractZip } = require('./bridge-install');

const REPO = 'Edgemodders/REDagent';
const HEADERS = { Accept: 'application/vnd.github+json', 'User-Agent': 'REDnode' };
const ZIP_DIR = 'red4ext/plugins/REDnode/apps/redagent';

const localAppData = () => process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
/** REDnode's own apps folder, scanned after the game's: REDagent goes in <ownAppsRoot>/redagent. */
const ownAppsRoot = () => process.env.REDNODE_OWN_APPS || path.join(localAppData(), 'REDnode', 'apps');
const agentDir = () => path.join(ownAppsRoot(), 'redagent');

/** The newest REDagent release: { tag, version, asset, url, size, sha256, page }. */
async function latestRelease() {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: HEADERS });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} when asked for the latest REDagent release`);
  const rel = await res.json();
  const asset = (rel.assets ?? []).find((a) => /^REDagent-.*\.zip$/i.test(a.name));
  if (!asset) throw new Error(`REDagent ${rel.tag_name} has no REDagent zip`);
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest ?? '');
  return {
    tag: rel.tag_name,
    version: String(rel.tag_name).replace(/^v/, ''),
    asset: asset.name,
    url: asset.browser_download_url,
    size: asset.size,
    sha256: digest ? digest[1].toLowerCase() : null,
    page: rel.html_url,
  };
}

/**
 * Downloads a release, checks it and puts it in <ownAppsRoot>/redagent, replacing REDnode's
 * own copy. check(manifest) may throw to refuse it (its "requires" not met) before anything
 * is replaced. Returns the installed manifest.
 */
async function installRelease(release, { progress, log, check }) {
  if (!release.sha256) throw new Error(`GitHub gave no SHA-256 for ${release.asset}, so REDnode will not install it`);
  const root = ownAppsRoot();
  fs.mkdirSync(root, { recursive: true });
  // The work folder starts with a dot and holds no rednode-app.json at its top, so the
  // apps scan never takes it for a package.
  const work = fs.mkdtempSync(path.join(root, '.get-'));
  try {
    const zip = path.join(work, release.asset);
    log(`REDagent: downloading ${release.asset} (${Math.max(1, Math.round(release.size / 1024))} KB) from ${release.url}`);
    const sha256 = await download(release.url, zip, progress);
    if (sha256 !== release.sha256) throw new Error(`${release.asset} did not match GitHub's SHA-256 (got ${sha256}); it was deleted`);
    const unpacked = path.join(work, 'unpacked');
    fs.mkdirSync(unpacked);
    extractZip(zip, unpacked);
    const pkg = path.join(unpacked, ...ZIP_DIR.split('/'));
    const manifestFile = path.join(pkg, 'rednode-app.json');
    if (!fs.existsSync(manifestFile)) throw new Error(`${release.asset} has no ${ZIP_DIR}/rednode-app.json`);
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (manifest.id !== 'redagent') throw new Error(`${release.asset} holds package "${manifest.id}", not redagent`);
    check?.(manifest);
    // Swap: the old copy aside first, so a failed rename leaves the old one in place.
    const target = agentDir();
    const old = path.join(work, 'old');
    if (fs.existsSync(target)) fs.renameSync(target, old);
    try {
      fs.renameSync(pkg, target);
    } catch (err) {
      if (fs.existsSync(old)) fs.renameSync(old, target);
      throw err;
    }
    log(`REDagent ${manifest.version} installed at ${target}`);
    return manifest;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Removes REDnode's own copy. Never a copy in the game's apps folder. */
function remove(log) {
  const target = agentDir();
  if (!fs.existsSync(target)) return false;
  fs.rmSync(target, { recursive: true, force: true });
  log(`REDagent: removed REDnode's copy at ${target}`);
  return true;
}

module.exports = { ownAppsRoot, agentDir, latestRelease, installRelease, remove };
