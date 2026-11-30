// Builds the editor of the UI Workbench and the Mod Editor: CodeMirror 6 and acorn (both MIT)
// into one ES module, vendor/editor.js in each app, which its page imports. The files are
// committed, so the packs need no build step; run this again after changing editor-entry.mjs
// or the packages' versions (devDependencies in the root package.json).
//
//   node tools/ui-tools/build-editor.mjs
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDirs = [
  join(repo, 'packs', 'ui-tools', 'apps', 'ui-workbench', 'vendor'),
  join(repo, 'packs', 'mod-editor', 'apps', 'mod-editor', 'vendor'),
];
const outDir = outDirs[0];
const out = join(outDir, 'editor.js');
for (const d of outDirs) mkdirSync(d, { recursive: true });

// Read from node_modules: the packages' exports leave out package.json.
const pkgDir = (name) => join(repo, 'node_modules', ...name.split('/'));
const version = (name) => JSON.parse(readFileSync(join(pkgDir(name), 'package.json'), 'utf8')).version;
const parts = ['codemirror', '@codemirror/lang-html', '@codemirror/lang-javascript', 'acorn'].map((n) => `${n} ${version(n)}`);

await build({
  entryPoints: [join(repo, 'tools', 'ui-tools', 'editor-entry.mjs')],
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'chrome120',
  outfile: out,
  legalComments: 'none',
  banner: {
    js: `// The editor of the UI Workbench and the Mod Editor: ${parts.join(', ')}, bundled by tools/ui-tools/build-editor.mjs.\n// CodeMirror: MIT, (c) Marijn Haverbeke and others. acorn: MIT, (c) Marijn Haverbeke, Ingvar Stepanyan and others.\n// Their licence texts: LICENSES.txt beside this file.`,
  },
});

// The licence texts, from the packages themselves.
const licence = (name) => {
  for (const file of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
    try {
      return readFileSync(join(pkgDir(name), file), 'utf8').trim();
    } catch {
      // the next name
    }
  }
  return 'MIT';
};
const licences = ['codemirror', 'acorn'].map((n) => `== ${n} ${version(n)} ==\n\n${licence(n)}\n`).join('\n');
for (const d of outDirs) {
  writeFileSync(join(d, 'LICENSES.txt'), licences);
  if (d !== outDir) writeFileSync(join(d, 'editor.js'), readFileSync(out));
}
console.log(`${outDirs.map((d) => join(d, 'editor.js')).join('\n')}\n${Math.round(statSync(out).size / 1024)} KB (${parts.join(', ')})`);
