// Builds the API Docs app's index of the rednode package (ME2, docs/mod-editor.md).
//
//   npm run mod-editor:index        (after npm run build --workspace rednode, for game.d.ts)
//
// Reads packages/rednode/src with TypeDoc, the same reader that makes the API reference on the
// docs site, so every entry's link is the page TypeDoc writes for it. Also reads
// gameapi/<version>/rtti.json for the few game type names whose docs-site page or TypeScript name
// differs from the game's own name; the game API itself is read at run time from the copy REDnode
// ships (resources/gameapi), so the pack does not carry a second 9 MB copy.
//
// Writes packs/mod-editor/apps/api-docs/rednode-api.mjs, an ES module both the app's page and its
// service import. Commit it with any change to the rednode package's exports or doc comments.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outFile = join(repo, 'packs', 'mod-editor', 'apps', 'api-docs', 'rednode-api.mjs');
const version = readFileSync(join(repo, 'VERSION'), 'utf8').trim();

const { Application, ReflectionKind, KindRouter } = await import(
  pathToFileURL(join(repo, 'node_modules', 'typedoc', 'dist', 'index.js')).href
);

// ---------- the rednode package, through TypeDoc ----------

const here = process.cwd();
process.chdir(join(repo, 'packages', 'rednode'));
const app = await Application.bootstrapWithPlugins({
  entryPoints: ['src/index.ts'],
  tsconfig: 'tsconfig.json',
  excludePrivate: true,
  validation: { notExported: false },
  logLevel: 'Warn',
});
const project = await app.convert();
process.chdir(here);
if (!project) {
  console.error('TypeDoc could not read the rednode package');
  process.exit(1);
}
const router = new KindRouter(app);
router.buildPages(project);
const urlOf = (r) => (r && router.hasUrl(r) ? router.getFullUrl(r) : null);

// Comment parts to markdown: text and code as written, {@link x} as a code span the page links.
function partsText(parts) {
  return (parts ?? [])
    .map((p) => {
      if (p.kind === 'inline-tag') {
        const name = (p.text || '').trim();
        return /^[\w$.]+$/.test(name) ? `\`${name}\`` : name;
      }
      return p.text;
    })
    .join('')
    .trim();
}

function commentOf(c) {
  if (!c) return { doc: '', examples: [], extra: '' };
  const examples = [];
  const extra = [];
  for (const t of c.blockTags ?? []) {
    const text = partsText(t.content);
    if (t.tag === '@example') examples.push(/```/.test(text) ? text : '```ts\n' + text + '\n```');
    else if (t.tag === '@returns') extra.push(`**Returns:** ${text}`);
    else if (t.tag === '@deprecated') extra.push(`**Deprecated.** ${text}`);
    else if (t.tag === '@remarks') extra.push(text);
    else if (t.tag === '@see') extra.push(`**See:** ${text}`);
    else if (t.tag === '@defaultValue' || t.tag === '@default') extra.push(`**Default:** ${text}`);
  }
  return { doc: partsText(c.summary), examples, extra: extra.join('\n\n') };
}

const typeText = (t) => (t ? t.toString() : 'unknown');

function paramText(p) {
  const rest = p.flags?.isRest ? '...' : '';
  const opt = p.flags?.isOptional || p.defaultValue ? '?' : '';
  return `${rest}${p.name}${opt}: ${typeText(p.type)}`;
}

function sigText(name, s) {
  const tp = s.typeParameters?.length ? `<${s.typeParameters.map((t) => t.name).join(', ')}>` : '';
  return `${name}${tp}(${(s.parameters ?? []).map(paramText).join(', ')}): ${typeText(s.type)}`;
}

const entries = [];
const seen = new Set();

// One entry: n name, k kind, p parent, s signatures, d doc, x examples, a parameter docs, u link.
function add(name, kind, parent, refl, sigs, comment) {
  if (seen.has(name)) return;
  seen.add(name);
  const c = commentOf(comment);
  const params = [];
  for (const s of refl?.signatures ?? []) {
    for (const p of s.parameters ?? []) {
      const pd = partsText(p.comment?.summary);
      if (pd && !params.some(([n]) => n === p.name)) params.push([p.name, pd]);
    }
  }
  const e = { n: name, k: kind };
  if (parent) e.p = parent;
  if (sigs.length) e.s = sigs;
  const doc = [c.doc, c.extra].filter(Boolean).join('\n\n');
  if (doc) e.d = doc;
  if (c.examples.length) e.x = c.examples;
  if (params.length) e.a = params;
  const u = urlOf(refl);
  if (u) e.u = u;
  entries.push(e);
}

// The comment of a member: on its first signature for a method, on itself for a property.
const memberComment = (m) => m.signatures?.[0]?.comment ?? m.comment ?? m.getSignature?.comment;

const KIND = {
  [ReflectionKind.Method]: 'method',
  [ReflectionKind.Property]: 'property',
  [ReflectionKind.Accessor]: 'property',
  [ReflectionKind.Constructor]: 'constructor',
  [ReflectionKind.Function]: 'function',
  [ReflectionKind.Variable]: 'variable',
};

// The members of a value's type: an object literal's, or those of the exported interface it names.
function membersOf(type) {
  if (!type) return [];
  if (type.type === 'reflection') return type.declaration?.children ?? [];
  if (type.type === 'reference' && type.reflection) return type.reflection.children ?? [];
  if (type.type === 'intersection') return type.types.flatMap(membersOf);
  return [];
}

// world.spawn, game.player.addItem, ...: members of the package's values, three levels deep.
function walkValue(prefix, type, depth) {
  if (depth > 3) return;
  for (const m of membersOf(type)) {
    if (m.flags?.isPrivate || m.name.startsWith('_')) continue;
    const name = `${prefix}.${m.name}`;
    const sigs = (m.signatures ?? []).map((s) => sigText(name, s));
    if (!sigs.length) sigs.push(`${name}${m.flags?.isOptional ? '?' : ''}: ${typeText(m.type)}`);
    add(name, KIND[m.kind] ?? 'property', prefix, m, sigs, memberComment(m));
    if (!m.signatures?.length) walkValue(name, m.type, depth + 1);
  }
}

for (const r of project.children ?? []) {
  const c = r.comment ?? r.signatures?.[0]?.comment;
  if (r.kind === ReflectionKind.Variable) {
    const sig = r.flags?.isConst ? `const ${r.name}: ${typeText(r.type)}` : `${r.name}: ${typeText(r.type)}`;
    // The value's own type is long for an object literal; its members are listed instead.
    add(r.name, 'variable', null, r, [r.type?.type === 'reflection' ? `const ${r.name}` : sig], c);
    if (r.name !== 'api') walkValue(r.name, r.type, 1);
  } else if (r.kind === ReflectionKind.Function) {
    add(r.name, 'function', null, r, (r.signatures ?? []).map((s) => sigText(r.name, s)), c);
  } else if (r.kind === ReflectionKind.Interface || r.kind === ReflectionKind.Class) {
    const isClass = r.kind === ReflectionKind.Class;
    const ext = r.extendedTypes?.length ? ` extends ${r.extendedTypes.map(typeText).join(', ')}` : '';
    add(r.name, isClass ? 'class' : 'interface', null, r, [`${isClass ? 'class' : 'interface'} ${r.name}${ext}`], c);
    for (const m of r.children ?? []) {
      if (m.flags?.isPrivate || m.flags?.isProtected || m.name.startsWith('_')) continue;
      if (m.inheritedFrom && isClass) continue;
      const name = `${r.name}.${m.name}`;
      let sigs;
      if (m.kind === ReflectionKind.Constructor) sigs = (m.signatures ?? []).map((s) => sigText(`new ${r.name}`, s).replace(/\): .*$/, ')'));
      else if (m.signatures?.length) sigs = m.signatures.map((s) => sigText(m.name, s));
      else sigs = [`${m.name}${m.flags?.isOptional ? '?' : ''}: ${typeText(m.type)}`];
      add(name, KIND[m.kind] ?? 'property', r.name, m, sigs, memberComment(m));
    }
  } else if (r.kind === ReflectionKind.TypeAlias) {
    add(r.name, 'type', null, r, [`type ${r.name} = ${typeText(r.type)}`], c);
  }
}

entries.sort((a, b) => a.n.localeCompare(b.n, 'en'));

// ---------- the game's type names, for links to the docs site's game reference ----------

const versions = readdirSync(join(repo, 'gameapi'))
  .filter((d) => /^\d/.test(d) && statSync(join(repo, 'gameapi', d)).isDirectory())
  .sort((a, b) => Number(a) - Number(b));
const gameVersion = versions.at(-1);
const rtti = JSON.parse(readFileSync(join(repo, 'gameapi', gameVersion, 'rtti.json'), 'utf8'));

// As tools/gameapi/build.mjs names pages, and tools/gameapi/types.mjs names types.
const GLOBALS = new Set(['Promise', 'Array', 'Record', 'Partial', 'Object', 'String', 'Number', 'Boolean', 'Function',
  'Symbol', 'Date', 'Error', 'Map', 'Set', 'WeakRef', 'JSON', 'Math', 'GameRef', 'GameApi']);
const typeName = (s) => {
  const t = s.replace(/[^\w$]/g, '_');
  return GLOBALS.has(t) ? `Game_${t}` : t;
};
const names = [...rtti.classes, ...rtti.enums, ...rtti.bitfields].map((x) => x.name).sort();
const used = new Set();
const slugs = {}; // native name -> page name, only where it is not the native name
for (const name of names) {
  let slug = name.replace(/[^A-Za-z0-9_.-]/g, '_');
  let n = 1;
  while (used.has(slug.toLowerCase())) slug = `${name.replace(/[^A-Za-z0-9_.-]/g, '_')}-${++n}`;
  used.add(slug.toLowerCase());
  if (slug !== name) slugs[name] = slug;
}
const natives = {}; // TypeScript name in game.d.ts -> native name, only where they differ
for (const x of [...rtti.enums]) if (typeName(x.name) !== x.name) natives[typeName(x.name)] = x.name;
const scriptNames = {}; // native enum name -> script name (game.d.ts has no doc line on enums)
for (const x of rtti.enums) if (x.scriptName && x.scriptName !== x.name) scriptNames[x.name] = x.scriptName;

// ---------- rednode-app.json, for the Mod Editor's completion (ME3) ----------

// The lists the host checks a manifest against, read from its own source so they stay the same.
const hostSource = readFileSync(join(repo, 'packages', 'overlay', 'main.js'), 'utf8');
const listOf = (name) => {
  const m = new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(hostSource);
  if (!m) throw new Error(`main.js has no ${name} list`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
};
const permBlock = /const PERMISSIONS = \{([\s\S]*?)\n\};/.exec(hostSource)?.[1];
if (!permBlock) throw new Error('main.js has no PERMISSIONS');
const permissions = [...permBlock.matchAll(/^\s+(\w+):\s*(['"])(.*?)\2,?\s*$/gm)].map((x) => ({ name: x[1], what: x[3] }));
const keyBlock = /const KEY_NAMES = \{([^}]*)\}/.exec(hostSource)?.[1] ?? '';
for (const [, service, label] of keyBlock.matchAll(/(\w+):\s*'([^']+)'/g)) {
  permissions.push({ name: `keys:${service}`, what: `the player's shared ${label} key (secrets.shared, secrets.askShared)` });
}
const HIDE_WHAT = { menu: 'a game menu is open', 'photo-mode': 'photo mode is on', scene: 'a cinematic scene plays', 'main-menu': 'there is no player: the main menu and loading screens' };
const manifest = {
  fields: [
    ['id', 'string', 'The package id: lowercase letters, digits, - and _. Also its folder name'],
    ['name', 'string', 'The name the launcher and the Mod Manager show'],
    ['version', 'string', 'Its version, such as "0.1.0"'],
    ['author', 'string', 'Who made it'],
    ['description', 'string', 'One or two sentences for the Mod Manager'],
    ['entry', 'string', 'An HTML page: an overlay window or HUD widget'],
    ['main', 'string', 'Node code (.mjs): a Node mod'],
    ['service', 'string', 'A module (.mjs) whose exported functions other packages call'],
    ['kind', '"window" | "hud"', 'window (the default) takes input in interactive mode; hud never does'],
    ['width', 'number', "The page's width in reference pixels, 1 to 4096"],
    ['height', 'number', "The page's height in reference pixels, 1 to 4096"],
    ['resizable', 'boolean', 'The window gets a grip to resize it'],
    ['minWidth', 'number', 'The smallest width when resizable'],
    ['minHeight', 'number', 'The smallest height when resizable'],
    ['fill', '"screen"', 'The page covers the whole game view at any aspect ratio'],
    ['anchor', 'string', 'Where x and y are measured from: top-left, center, bottom-right and the rest'],
    ['x', 'number', 'Its place from the anchor, in reference pixels'],
    ['y', 'number', 'Its place from the anchor, in reference pixels'],
    ['open', 'boolean', 'Switched on at the first start (default true); false waits for the player'],
    ['hideWith', 'string[]', 'Game states that hide it: menu, photo-mode, scene, main-menu'],
    ['permissions', 'string[]', 'What it asks for; the player allows each in the Mod Manager'],
    ['provides', 'string[]', 'Roles its service answers, such as "mod-editor"'],
    ['calls', 'string[]', 'Other packages\' functions it calls: "<package>.<function>" or "<role>.<function>"'],
    ['requires', 'object', 'Names and version ranges it needs, such as { "rednode": ">=0.80.0", "codeware": ">=1.16" }'],
    ['sounds', 'object', 'Names and sound files, for audio.play(name)'],
    ['isolation', '"process" | "any"', 'process gives its Node mod a process of its own'],
    ['worldNodes', 'boolean', 'Starts the world node registry with the game while it is switched on, so world.pick knows the sectors from the first load'],
  ].map(([name, type, what]) => ({ name, type, what })),
  permissions,
  hideWith: listOf('HIDE_WITH').map((name) => ({ name, what: HIDE_WHAT[name] ?? '' })),
  values: { kind: ['window', 'hud'], anchor: listOf('ANCHORS'), fill: ['screen'], isolation: ['any', 'process'] },
};

// ---------- out ----------

const index = {
  format: 1,
  rednode: version,
  game: gameVersion,
  docs: 'https://edgemodders.github.io/REDnode/',
  entries,
  gameSlugs: slugs,
  gameNatives: natives,
  gameEnumScriptNames: scriptNames,
  manifest,
};
const text =
  '// Generated by tools/mod-editor/api-index.mjs from the rednode package and gameapi/. Do not edit:\n' +
  '// run npm run mod-editor:index and commit the result.\n' +
  `export default ${JSON.stringify(index, null, 0)};\n`;
writeFileSync(outFile, text);
console.log(
  `rednode API ${version}: ${entries.length} entries; game ${gameVersion}: ${Object.keys(slugs).length} page names, ` +
    `${Object.keys(natives).length} type names, ${Object.keys(scriptNames).length} enum script names; ` +
    `${(text.length / 1024).toFixed(0)} KB in ${outFile}`,
);
