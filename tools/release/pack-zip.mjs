// Builds an optional app pack's zip for Nexus Mods and GitHub from packs/<pack>, outside
// REDnode's own build. The pack installs into an existing REDnode.
//
//   npm run release:pack                 the Sound Tools pack (the default)
//   npm run release:pack -- <pack>       another pack in packs/
//   npm run release:pack -- --all        every pack in packs/ (the release workflow uses this)
//   npm run release:pack -- --draft      without the changelog checks, for a test build
//
// Output: native/build/release/<Pack-Name>-<version>.zip, laid out like the game folder so
// Vortex or a player extracting it by hand puts it in the same place:
//   red4ext/plugins/REDnode/apps/<id>/    each app of the pack, off until the player switches it on
//   red4ext/plugins/REDnode/apps/<id>/LICENSE.txt
//
// packs/<pack>/pack.json names the pack, its version, its apps and the REDnode it needs;
// every app's manifest must ask for that REDnode in "requires", so the Mod Manager says so
// when the player's REDnode is too old.
//
// Each REDnode release carries every pack's zip (the Release zip workflow), so a pack's
// changelog must be released too: a section for its version, and nothing left under
// Unreleased. A change under Unreleased means: raise "version" in pack.json and rename
// Unreleased to "## <version> (<date>)" first.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const draft = args.includes('--draft');
const packsDir = join(repo, 'packs');
// --all leaves out a pack whose pack.json says "unreleased": true (one still being built, such
// as UI Tools before its editor), so it never stops REDnode's release run.
const unreleased = (d) => JSON.parse(readFileSync(join(packsDir, d, 'pack.json'), 'utf8')).unreleased === true;
const ids = args.includes('--all')
  ? readdirSync(packsDir).filter((d) => {
      if (!existsSync(join(packsDir, d, 'pack.json'))) return false;
      if (draft || !unreleased(d)) return true;
      console.log(`packs/${d}: "unreleased" in pack.json, left out`);
      return false;
    })
  : [args.find((a) => !a.startsWith('--')) ?? 'sound-tools'];

for (const id of ids) build(id);

function build(id) {
  const packDir = join(packsDir, id);
  if (!existsSync(join(packDir, 'pack.json'))) throw new Error(`No pack at packs/${id} (pack.json missing)`);
  const pack = JSON.parse(readFileSync(join(packDir, 'pack.json'), 'utf8'));

  // Every app of the pack: present, closed at start, asking for the pack's REDnode.
  for (const app of pack.apps) {
    const file = join(packDir, 'apps', app, 'rednode-app.json');
    if (!existsSync(file)) throw new Error(`${pack.name}: app ${app} has no rednode-app.json`);
    const m = JSON.parse(readFileSync(file, 'utf8'));
    if (m.id !== app) throw new Error(`${file}: its id is ${m.id}, the pack lists ${app}`);
    if (m.requires?.rednode !== pack.rednode) {
      throw new Error(`${file}: "requires" must ask for "rednode": "${pack.rednode}", as pack.json does`);
    }
  }
  const extra = readdirSync(join(packDir, 'apps')).filter((d) => !pack.apps.includes(d));
  if (extra.length) throw new Error(`${pack.name}: apps not listed in pack.json: ${extra.join(', ')}`);

  // API Docs' index of the rednode package (Mod Editor for REDnode): said when it was built for
  // another REDnode. Not a stop: a REDnode release builds every pack's zip, changed or not.
  for (const app of pack.apps) {
    const index = join(packDir, 'apps', app, 'rednode-api.mjs');
    if (!existsSync(index)) continue;
    const built = /"rednode":"([^"]+)"/.exec(readFileSync(index, 'utf8'))?.[1];
    const version = readFileSync(join(repo, 'VERSION'), 'utf8').trim();
    if (built !== version) {
      console.warn(`${pack.name}: ${app}'s index was built for REDnode ${built}, this is ${version}. Before the pack's next release: npm run mod-editor:index`);
    }
  }

  // The release notes: a section for this version in the pack's changelog, and nothing unreleased.
  const changelog = readFileSync(join(packDir, 'changelog.md'), 'utf8');
  if (!draft) {
    const section = new RegExp(`^## ${pack.version.replace(/\./g, '\\.')} \\(`, 'm');
    if (!section.test(changelog)) {
      throw new Error(`packs/${id}/changelog.md has no "## ${pack.version} (<date>)" section. Rename Unreleased first, or pass --draft for a test build`);
    }
    const unreleased = changelog.match(/^## Unreleased\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m);
    if (unreleased && unreleased[1].trim()) {
      throw new Error(`packs/${id}/changelog.md has changes under Unreleased. Raise "version" in pack.json and rename Unreleased to "## <version> (<date>)", or pass --draft for a test build`);
    }
  }

  const out = join(repo, 'native', 'build', 'release');
  const stage = join(out, `stage-${id}`);
  const target = join(stage, 'red4ext', 'plugins', 'REDnode', 'apps');
  const zipName = `${pack.name.replace(/\s+/g, '-')}-${pack.version}${draft ? '-draft' : ''}.zip`;
  const zip = join(out, zipName);
  rmSync(stage, { recursive: true, force: true });
  rmSync(zip, { force: true });
  mkdirSync(target, { recursive: true });

  for (const app of pack.apps) {
    const to = join(target, app);
    cpSync(join(packDir, 'apps', app), to, { recursive: true });
    const m = JSON.parse(readFileSync(join(to, 'rednode-app.json'), 'utf8'));
    m.open = false;
    writeFileSync(join(to, 'rednode-app.json'), JSON.stringify(m, null, 2) + '\n');
    cpSync(join(repo, 'LICENSE'), join(to, 'LICENSE.txt'));
  }

  // Windows' own tar writes zip files (-a picks the format from the name). Git's tar does not.
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const packed = spawnSync(tar, ['-a', '-c', '-f', zip, 'red4ext'], { cwd: stage, stdio: 'inherit' });
  if (packed.status !== 0) throw new Error('Zipping failed');

  const count = (dir) =>
    readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(join(dir, e.name)) : 1), 0);
  console.log(`${zip}: ${(statSync(zip).size / 1024).toFixed(0)} KB, ${count(stage)} files`);
  console.log(`${pack.name} ${pack.version}: ${pack.apps.join(', ')}; needs REDnode ${pack.rednode}`);
}
