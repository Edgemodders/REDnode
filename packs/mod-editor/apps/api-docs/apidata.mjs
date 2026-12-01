// The data behind API Docs (ME2) and the Mod Editor's completion and hover help (ME3,
// docs/mod-editor.md): search, entries, lookup, completions. Plain functions with no service of
// their own: API Docs' service.mjs and the Mod Editor's service.mjs import this file, each in its
// own worker. Everything here only reads.
//
// The rednode API comes from rednode-api.mjs, built from the package's own doc comments by
// tools/mod-editor/api-index.mjs. The game API is read once, when first asked for, from the type
// file and notes REDnode ships beside its SDK (resources/gameapi, about 9 MB): the same
// signatures `api` has, and the notes the docs site shows.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import INDEX from './rednode-api.mjs';

export { INDEX };

const DOCS = INDEX.docs;
const MAX_HITS = 80;
const anchor = (s) => s.replace(/[^A-Za-z0-9_-]/g, '_');

// ---------- the rednode API ----------

const R = new Map(INDEX.entries.map((e) => [e.n, e]));
const rChildren = new Map();
for (const e of INDEX.entries) {
  if (!e.p) continue;
  if (!rChildren.has(e.p)) rChildren.set(e.p, []);
  rChildren.get(e.p).push(e.n);
}
// An entry TypeDoc gave no page of its own links to its parent's.
function rUrl(e) {
  for (let cur = e; cur; cur = cur.p ? R.get(cur.p) : null) if (cur.u) return DOCS + 'api/' + cur.u;
  return DOCS + 'api/';
}

// ---------- the game API ----------

// Where the host keeps game.d.ts and the notes: beside the SDK when packaged
// (resources/sdk, resources/gameapi), the repo's own files in a development host.
function gameFiles() {
  const tried = [];
  let sdkDir = null;
  try {
    sdkDir = path.dirname(fileURLToPath(import.meta.resolve('rednode')));
  } catch {
    // an older Node: try the resources folder
  }
  const roots = [];
  if (sdkDir) {
    roots.push({ types: path.join(sdkDir, '..', 'gameapi', 'game.d.ts'), notes: path.join(sdkDir, '..', 'gameapi', 'notes') });
    roots.push({ types: path.join(sdkDir, 'generated', 'game.d.ts'), notes: path.join(sdkDir, '..', '..', '..', 'gameapi', 'notes') });
  }
  if (process.resourcesPath) {
    roots.push({ types: path.join(process.resourcesPath, 'gameapi', 'game.d.ts'), notes: path.join(process.resourcesPath, 'gameapi', 'notes') });
  }
  for (const r of roots) {
    tried.push(r.types);
    if (fs.existsSync(r.types)) return r;
  }
  throw new Error(`The game's API types were not found (looked in ${tried.join(', ') || 'no folder'})`);
}

let G = null; // { types: Map<ts, type>, script: Map<script, ts>, native: Map<native, ts>, funcs: [], notes, file }
let gameError = null;

function parseGame() {
  if (G || gameError) return G;
  const started = Date.now();
  try {
    const files = gameFiles();
    const lines = fs.readFileSync(files.types, 'utf8').split('\n');
    const types = new Map();
    const script = new Map();
    const native = new Map();
    const funcs = []; // every function: { name, lower, owner (ts or null), kind: method|static|global, sig, full, flags }
    let i = 0;
    let doc = '';
    while (i < lines.length) {
      const line = lines[i];
      if (line.startsWith('/**')) {
        doc = line;
        i += 1;
        continue;
      }
      let m = /^export type (\w+) = (.*);$/.exec(line);
      if (m) {
        const ts = m[1];
        const nat = INDEX.gameNatives[ts] ?? ts;
        const members = [...m[2].matchAll(/"([^"]*)"/g)].map((x) => x[1]);
        const sn = INDEX.gameEnumScriptNames[nat];
        types.set(ts, { ts, native: nat, script: sn ?? null, kind: 'enum', members });
        native.set(nat, ts);
        if (sn) script.set(sn, ts);
        doc = '';
        i += 1;
        continue;
      }
      m = /^export interface (\w+)(?: extends (\w+))? \{$/.exec(line);
      if (!m) {
        doc = '';
        i += 1;
        continue;
      }
      const ts = m[1];
      const parent = m[2] && m[2] !== 'GameRef' ? m[2] : null;
      const body = [];
      i += 1;
      while (i < lines.length && lines[i] !== '}') body.push(lines[i++]);
      i += 1;
      const thisDoc = doc;
      doc = '';
      if (ts === 'RecordTypes') continue;
      if (ts === 'GameApi' || ts.startsWith('Statics_')) {
        const isGlobal = ts === 'GameApi';
        const owner = isGlobal ? null : ts.slice('Statics_'.length);
        let fdoc = '';
        for (const b of body) {
          if (b.startsWith('  /**')) {
            fdoc = b.trim();
            continue;
          }
          const fm = /^ {2}"?([^"(:]+)"?\(/.exec(b);
          if (fm) {
            const d = /^\/\*\* (\S+?)(?: \(([^)]*)\))? \*\/$/.exec(fdoc);
            let full = d?.[1] ?? fm[1];
            if (!isGlobal && full.includes('.')) full = full.slice(full.indexOf('.') + 1); // Owner.fullName
            funcs.push({ name: fm[1], lower: fm[1].toLowerCase(), owner, kind: isGlobal ? 'global' : 'static', sig: b.trim().replace(/;$/, ''), full, flags: d?.[2] ?? '' });
          }
          fdoc = '';
        }
        if (owner) {
          const sd = /^\/\*\* Static functions of (\S+)(?: \((\w+) in scripts\))? \*\/$/.exec(thisDoc);
          const t = types.get(owner);
          if (t) t.hasStatics = true;
          else if (sd) types.set(owner, { ts: owner, native: sd[1], script: sd[2] ?? null, kind: 'class', members: [], hasStatics: true });
        }
        continue;
      }
      const td = /^\/\*\* (\S+?)(?: \((\w+) in scripts\))?(: a struct, passed by value)? \*\/$/.exec(thisDoc);
      const nat = td?.[1] ?? ts;
      const sn = td?.[2] ?? null;
      const kind = td?.[3] ? 'struct' : 'class';
      const t = types.get(ts) ?? { ts, members: [] };
      Object.assign(t, { native: nat, script: sn, kind, parent });
      t.members = [];
      let mdoc = '';
      for (const b of body) {
        if (b.startsWith('  /**')) {
          mdoc = b.trim();
          continue;
        }
        const fm = /^ {2}"?([^"(:?]+)"?(\??)(\(|:)/.exec(b);
        if (!fm) continue;
        if (fm[3] === '(') {
          const d = /^\/\*\* (\S+?)(?: \(([^)]*)\))? \*\/$/.exec(mdoc);
          const f = { name: fm[1], lower: fm[1].toLowerCase(), owner: ts, kind: 'method', sig: b.trim().replace(/;$/, ''), full: d?.[1] ?? fm[1], flags: d?.[2] ?? '', inherited: !mdoc };
          t.members.push(f);
          if (mdoc) funcs.push(f);
        } else {
          t.members.push({ name: fm[1], lower: fm[1].toLowerCase(), owner: ts, kind: 'field', sig: b.trim().replace(/;$/, '') });
        }
        mdoc = '';
      }
      types.set(ts, t);
      native.set(nat, ts);
      if (sn) script.set(sn, ts);
    }
    for (const t of types.values()) t.lower = [t.ts, t.native, t.script].filter(Boolean).map((s) => s.toLowerCase());
    G = { types, script, native, funcs, notesDir: files.notes, file: files.types, ms: Date.now() - started };
    console.log(`API Docs: the game API read from ${files.types} in ${G.ms} ms (${types.size} types, ${funcs.length} functions)`);
  } catch (err) {
    gameError = err.message;
    console.error(`API Docs: ${gameError}`);
  }
  return G;
}

const shown = (t) => t.script ?? t.native;
const gameTypeUrl = (t) => `${DOCS}game/t/${INDEX.gameSlugs[t.native] ?? t.native.replace(/[^A-Za-z0-9_.-]/g, '_')}.html`;

function gameFuncUrl(f) {
  if (f.kind === 'global' || f.full.includes('::')) return `${DOCS}game/functions.html#${anchor(f.full)}`;
  const t = G.types.get(f.owner);
  return t ? `${gameTypeUrl(t)}#${anchor(f.full)}` : `${DOCS}game/`;
}

function callForm(f) {
  if (f.kind === 'global') return `api.${f.name}(...)`;
  const t = G.types.get(f.owner);
  if (f.kind === 'static') return `api.${t ? shown(t) : f.owner}.${f.name}(...)`;
  return `<${t ? shown(t) : f.owner}>.${f.name}(...)`;
}

// A note file: its intro and its "## Member" sections.
const notesCache = new Map();
function notesOf(nativeName) {
  if (!G?.notesDir) return null;
  if (notesCache.has(nativeName)) return notesCache.get(nativeName);
  let note = null;
  try {
    const text = fs.readFileSync(path.join(G.notesDir, `${nativeName}.md`), 'utf8').replace(/\r\n/g, '\n').replace(/^# .*\n/, '');
    const [intro, ...sections] = text.split(/^## /m);
    const members = {};
    for (const s of sections) {
      const nl = s.indexOf('\n');
      members[s.slice(0, nl).trim()] = s.slice(nl + 1).trim();
    }
    note = { intro: intro.trim(), members };
  } catch {
    // no note for this type
  }
  notesCache.set(nativeName, note);
  return note;
}

// ---------- search ----------

// How well a name matches: exact 100, starts with 60, a word in it starts with 45, contains 30.
function score(name, q) {
  if (!name) return 0;
  const n = name.toLowerCase();
  if (n === q) return 100;
  if (n.startsWith(q)) return 60 - Math.min(20, n.length - q.length) / 2;
  const at = n.indexOf(q);
  if (at < 0) return 0;
  const prev = name[at - 1];
  const wordStart = prev === '.' || prev === '_' || (name[at] >= 'A' && name[at] <= 'Z' && prev >= 'a' && prev <= 'z');
  return (wordStart ? 45 : 30) - Math.min(20, n.length - q.length) / 4;
}

function firstLine(text) {
  const t = String(text ?? '').split(/\n\n/)[0].replace(/\s+/g, ' ').trim();
  return t.length > 160 ? `${t.slice(0, 157)}...` : t;
}

function rednodeHits(q, hits) {
  const dotted = q.includes('.');
  for (const e of INDEX.entries) {
    const last = e.n.slice(e.n.lastIndexOf('.') + 1);
    let s = Math.max(score(e.n, q), dotted ? 0 : score(last, q) - (e.p ? 4 : 0));
    if (!s) continue;
    if (!e.p) s += 6; // a top-level name before a member of the same score
    else if (/^[a-z]/.test(e.p)) s += 3; // world.spawn before SpawnOptions.spawn
    hits.push({ id: `r:${e.n}`, source: 'rednode', name: e.n, kind: e.k, sig: e.s?.[0] ?? '', summary: firstLine(e.d), score: s + 5 });
  }
}

function gameHits(q, hits) {
  if (!parseGame()) return;
  let owner = null;
  let member = q;
  const dot = q.lastIndexOf('.');
  if (dot > 0) {
    owner = q.slice(0, dot).replace(/^api\./, '');
    member = q.slice(dot + 1);
  }
  if (!owner) {
    for (const t of G.types.values()) {
      let s = 0;
      for (const n of t.lower) s = Math.max(s, score(n, q));
      if (!s) continue;
      const kindNote = t.kind === 'enum' ? 'enum' : t.kind === 'struct' ? 'struct' : 'class';
      hits.push({ id: `g:${t.ts}`, source: 'game', name: shown(t), kind: kindNote, sig: t.script && t.script !== t.native ? `native ${t.native}` : '', summary: '', score: s + (t.script ? 2 : 0) });
    }
  }
  if (q.length < 3 && !owner) return; // every two-letter piece of 100,000 functions says nothing
  const ownerTs = owner ? (G.types.has(owner) ? owner : G.script.get(owner) ?? G.native.get(owner)) : null;
  if (owner && !ownerTs) return;
  const asScripts = (f) => ownerTs && f.kind === 'global' && member && f.lower === member.toLowerCase();
  for (const f of G.funcs) {
    // GameInstance.GetPlayer: scripts write some global functions after a class.
    if (ownerTs && f.owner !== ownerTs && !asScripts(f)) continue;
    let s = member ? score(f.name, member.toLowerCase()) : 50;
    if (!s) continue;
    if (f.kind === 'method') s -= 8;
    const t = f.owner ? G.types.get(f.owner) : null;
    const where = f.kind === 'global' ? 'api' : f.kind === 'static' ? `api.${t ? shown(t) : f.owner}` : t ? shown(t) : f.owner;
    hits.push({ id: `g:${f.owner ?? 'api'}${f.kind === 'static' ? '::' : '.'}${f.name}`, source: 'game', name: `${where}.${f.name}`, kind: f.kind === 'method' ? 'method' : 'function', sig: f.sig, summary: f.flags, score: s });
  }
  if (ownerTs) {
    const t = G.types.get(ownerTs);
    for (const m of t.members ?? []) {
      if (m.kind !== 'field') continue;
      const s = member ? score(m.name, member.toLowerCase()) : 50;
      if (s) hits.push({ id: `g:${ownerTs}#${m.name}`, source: 'game', name: `${shown(t)}.${m.name}`, kind: 'field', sig: m.sig, summary: '', score: s });
    }
  }
}

/**
 * Searches the rednode API and the game API. A dotted query looks inside one name:
 * `world.sp`, `PlayerPuppet.Get`, `api.GameInstance.Get`.
 * @param {string} query What to look for: a name or part of one.
 * @param {object} [options] { source: "all" | "rednode" | "game", limit: number }
 * @returns {object} { query, hits: [{ id, source, name, kind, sig, summary }], total, game: { ready, error } }
 */
export function search(query, options = {}) {
  const raw = String(query ?? '').trim();
  const q = raw.toLowerCase();
  const source = options.source ?? 'all';
  const limit = Math.max(1, Math.min(500, Number(options.limit) || MAX_HITS));
  const hits = [];
  if (q) {
    if (source !== 'game') rednodeHits(q, hits);
    if (source !== 'rednode') gameHits(raw.includes('.') ? raw : q, hits);
  }
  hits.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  return {
    query: raw,
    total: hits.length,
    hits: hits.slice(0, limit).map(({ score: _s, ...h }) => h),
    game: { ready: !!G, error: gameError },
  };
}

// ---------- one entry in full ----------

function rednodeEntry(name) {
  const e = R.get(name);
  if (!e) return null;
  const kids = (rChildren.get(e.n) ?? []).map((n) => {
    const c = R.get(n);
    return { id: `r:${n}`, name: n.slice(e.n.length + 1), kind: c.k, sig: c.s?.[0] ?? '', summary: firstLine(c.d) };
  });
  return {
    id: `r:${e.n}`,
    source: 'rednode',
    name: e.n,
    kind: e.k,
    sigs: e.s ?? [],
    doc: e.d ?? '',
    params: e.a ?? [],
    examples: e.x ?? [],
    parent: e.p ? { id: `r:${e.p}`, name: e.p } : null,
    members: kids,
    url: rUrl(e),
  };
}

function gameTypeEntry(ts) {
  const t = G.types.get(ts);
  if (!t) return null;
  const note = notesOf(t.native);
  const chain = [];
  for (let p = t.parent, guard = 0; p && guard < 40; p = G.types.get(p)?.parent, guard += 1) {
    const pt = G.types.get(p);
    chain.push({ id: `g:${p}`, name: pt ? shown(pt) : p });
  }
  // An enum's members are its values (names), listed as enumMembers, not as methods.
  const members = (t.kind === 'enum' ? [] : t.members ?? [])
    .filter((m) => !m.inherited)
    .map((m) => ({
      id: m.kind === 'field' ? `g:${ts}#${m.name}` : `g:${ts}.${m.name}`,
      name: m.name,
      kind: m.kind,
      sig: m.sig,
      summary: m.kind === 'field' ? '' : m.flags,
      noted: !!note?.members[m.name],
    }));
  const statics = t.hasStatics
    ? G.funcs.filter((f) => f.owner === ts && f.kind === 'static').map((f) => ({ id: `g:${ts}::${f.name}`, name: f.name, kind: 'static', sig: f.sig, summary: f.flags, noted: !!note?.members[f.name] }))
    : [];
  return {
    id: `g:${ts}`,
    source: 'game',
    name: shown(t),
    native: t.native,
    script: t.script,
    kind: t.kind,
    sigs: t.kind === 'enum' ? [] : [`${t.kind === 'struct' ? 'struct' : 'class'} ${shown(t)}${chain.length ? ` extends ${chain[0].name}` : ''}`],
    doc: note?.intro ?? '',
    extends: chain,
    members,
    statics,
    enumMembers: t.kind === 'enum' ? t.members : [],
    usage:
      t.kind === 'enum'
        ? `Passed and returned by name, as a string: "${t.members[0] ?? 'Name'}".`
        : t.kind === 'struct'
          ? 'A struct: passed and returned by value, as a plain object with these fields.'
          : statics.length
            ? `Objects come back as references: call methods on them, or static functions as api.${shown(t)}.Name(...).`
            : 'Objects come back as references: call methods on them.',
    url: gameTypeUrl(t),
  };
}

function gameFuncEntry(ownerTs, name, kind) {
  const list = G.funcs.filter((f) => f.name === name && (ownerTs ? f.owner === ownerTs : f.kind === 'global') && (!kind || f.kind === kind));
  if (!list.length) return null;
  const f = list[0];
  const t = ownerTs ? G.types.get(ownerTs) : null;
  const note = t ? notesOf(t.native) : null;
  const where = f.kind === 'global' ? 'api' : f.kind === 'static' ? `api.${t ? shown(t) : ownerTs}` : t ? shown(t) : ownerTs;
  return {
    id: `g:${ownerTs ?? 'api'}${f.kind === 'static' ? '::' : '.'}${name}`,
    source: 'game',
    name: `${where}.${name}`,
    kind: f.kind === 'method' ? 'method' : 'function',
    sigs: list.map((x) => x.sig),
    flags: f.flags,
    call: callForm(f),
    doc: note?.members[name] ?? '',
    parent: t ? { id: `g:${ownerTs}`, name: shown(t) } : null,
    url: gameFuncUrl(f),
  };
}

/**
 * One entry in full: its signatures, doc, examples, members and link, by an id from search.
 * @param {string} id An id from search: "r:world.spawn", "g:PlayerPuppet", "g:PlayerPuppet.GetName".
 * @returns {object | null} The entry, or null when there is none.
 */
export function entry(id) {
  const s = String(id ?? '');
  if (s.startsWith('r:')) return rednodeEntry(s.slice(2));
  if (!s.startsWith('g:') || !parseGame()) return null;
  const g = s.slice(2);
  let m = /^(\w+)::(\w+)$/.exec(g);
  if (m) return gameFuncEntry(m[1], m[2], 'static');
  m = /^(\w+)#(\w+)$/.exec(g);
  if (m) {
    const t = G.types.get(m[1]);
    const f = t?.members.find((x) => x.kind === 'field' && x.name === m[2]);
    if (!f) return null;
    return { id: s, source: 'game', name: `${shown(t)}.${f.name}`, kind: 'field', sigs: [f.sig], doc: notesOf(t.native)?.members[f.name] ?? '', parent: { id: `g:${m[1]}`, name: shown(t) }, url: gameTypeUrl(t) };
  }
  m = /^(\w+)\.(\w+)$/.exec(g);
  if (m) return m[1] === 'api' ? gameFuncEntry(null, m[2], 'global') : gameFuncEntry(m[1], m[2], 'method');
  return gameTypeEntry(G.types.has(g) ? g : G.script.get(g) ?? G.native.get(g) ?? g);
}

/**
 * The one entry a word names, for F1: `world.spawn`, `spawn` after `world.`, a game type or
 * function. Null when the word names nothing or several things equally.
 * @param {string} word The word, with what comes before it after a dot: "world.spawn", "api.GameInstance".
 * @returns {string | null} An id for entry, or null.
 */
export function lookup(word) {
  const w = String(word ?? '').trim().replace(/^api\./, (x) => (R.has(word) ? x : ''));
  if (!w) return null;
  if (R.has(w)) return `r:${w}`;
  if (parseGame()) {
    if (G.types.has(w) || G.script.has(w) || G.native.has(w)) return `g:${G.types.has(w) ? w : G.script.get(w) ?? G.native.get(w)}`;
    const dot = w.lastIndexOf('.');
    if (dot > 0) {
      const owner = w.slice(0, dot);
      const ts = G.types.has(owner) ? owner : G.script.get(owner) ?? G.native.get(owner);
      const name = w.slice(dot + 1);
      if (ts) {
        const f = G.funcs.find((x) => x.owner === ts && x.name === name);
        if (f) return f.kind === 'static' ? `g:${ts}::${name}` : `g:${ts}.${name}`;
      }
      // Scripts write some global functions after a class, GameInstance.GetPlayer(game) for one.
      if (ts && G.funcs.some((f) => f.kind === 'global' && f.name === name)) return `g:api.${name}`;
    } else if (G.funcs.some((f) => f.kind === 'global' && f.name === w)) return `g:api.${w}`;
  }
  const { hits } = search(w, { limit: 500 });
  const last = (n) => n.slice(n.lastIndexOf('.') + 1).toLowerCase();
  const exact = hits.filter((h) => last(h.name) === last(w).toLowerCase());
  return exact.length === 1 ? exact[0].id : null;
}

// ---------- completion as you type (ME3) ----------

const MAX_OPTIONS = 300;
const KIND_TYPE = { method: 'method', function: 'function', property: 'property', variable: 'variable', interface: 'interface', class: 'class', type: 'type', constructor: 'function' };

// A rednode entry as a completion: its last name, its first signature and the doc's first paragraph.
function rOption(e) {
  const label = e.n.slice(e.n.lastIndexOf('.') + 1);
  const o = { label, type: KIND_TYPE[e.k] ?? 'property', detail: (e.s?.[0] ?? '').replace(`${e.n}`, label) };
  // The doc's first paragraph as plain text: the panel beside the list shows no markdown.
  const d = firstLine(e.d).replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1');
  if (d) o.info = d;
  return o;
}

function gOption(f, t) {
  const o = { label: f.name, type: 'function', detail: f.sig.slice(f.name.length) };
  if (f.flags) o.info = `${t ? `${shown(t)}: ` : ''}${f.flags}`;
  return o;
}

const startsWith = (label, prefix) => !prefix || label.toLowerCase().startsWith(prefix.toLowerCase());

// The game's names after "api.": global functions and the static functions' classes.
function apiOptions(prefix) {
  if (!parseGame()) return [];
  const out = [];
  for (const f of G.funcs) if (f.kind === 'global' && startsWith(f.name, prefix)) out.push(gOption(f));
  for (const t of G.types.values()) {
    if (!t.hasStatics) continue;
    const name = shown(t);
    if (startsWith(name, prefix)) out.push({ label: name, type: 'namespace', detail: t.script && t.script !== t.native ? `static functions of ${t.native}` : 'static functions' });
  }
  return out;
}

// The static functions of one class: "api.GameInstance." and the like.
function staticOptions(owner, prefix) {
  if (!parseGame()) return null;
  const ts = G.types.has(owner) ? owner : G.script.get(owner) ?? G.native.get(owner);
  if (!ts) return null;
  const t = G.types.get(ts);
  return G.funcs.filter((f) => f.owner === ts && f.kind === 'static' && startsWith(f.name, prefix)).map((f) => gOption(f, t));
}

// rednode-app.json: a field's name, and the values of the fields that take a few.
function manifestOptions(before) {
  const m = INDEX.manifest;
  if (!m) return null;
  let r = /"permissions"\s*:\s*\[[^\]]*"([\w:-]*)$/.exec(before);
  if (r) return { prefix: r[1], options: m.permissions.filter((p) => startsWith(p.name, r[1])).map((p) => ({ label: p.name, type: 'constant', info: p.what })) };
  r = /"hideWith"\s*:\s*\[[^\]]*"([\w-]*)$/.exec(before);
  if (r) return { prefix: r[1], options: m.hideWith.filter((v) => startsWith(v.name, r[1])).map((v) => ({ label: v.name, type: 'constant', info: v.what })) };
  r = /"(kind|anchor|fill|isolation)"\s*:\s*"([\w-]*)$/.exec(before);
  if (r) {
    const values = m.values[r[1]] ?? [];
    return { prefix: r[2], options: values.filter((v) => startsWith(v, r[2])).map((v) => ({ label: v, type: 'constant' })) };
  }
  // A field's name: a quote opened where a key goes (after "{", "," or a line's start).
  r = /(?:^|[{,]\s*|\n\s*)"(\w*)$/.exec(before);
  if (r) return { prefix: r[1], options: m.fields.filter((f) => startsWith(f.name, r[1])).map((f) => ({ label: f.name, type: 'property', detail: f.type, info: f.what })) };
  return null;
}

/**
 * Completions at the cursor: the rednode package's names after a dot (world.sp, game.player.),
 * the game's after api. (api.GetPlayer, api.GameInstance.), the package's own names as a word
 * starts, and in rednode-app.json its fields and their values.
 * @param {object} request { text: what comes before the cursor (its line, or for a manifest the file up to it), file: the file's name, explicit: Ctrl+Space }
 * @returns {object | null} { prefix, options: [{ label, type, detail, info }] }, or null for none.
 */
export function complete(request = {}) {
  const before = String(request.text ?? '').slice(-4000);
  if (/(^|[\\/])rednode-app\.json$/i.test(String(request.file ?? ''))) {
    const r = manifestOptions(before);
    return r ? { prefix: r.prefix, options: r.options.slice(0, MAX_OPTIONS) } : null;
  }
  const dotted = /(?:^|[^\w$.])((?:[A-Za-z_$][\w$]*\.)+)([\w$]*)$/.exec(before);
  if (dotted) {
    const chain = dotted[1].slice(0, -1);
    const prefix = dotted[2];
    let options = null;
    if (chain === 'api') options = apiOptions(prefix);
    else if (chain.startsWith('api.') && !chain.slice(4).includes('.')) options = staticOptions(chain.slice(4), prefix);
    else if (rChildren.has(chain)) options = rChildren.get(chain).map((n) => R.get(n)).filter((e) => startsWith(e.n.slice(chain.length + 1), prefix)).map(rOption);
    return options ? { prefix, options: options.slice(0, MAX_OPTIONS) } : null;
  }
  const word = /(?:^|[^\w$.])([A-Za-z_$][\w$]*)$/.exec(before);
  if (word && (word[1].length >= 2 || request.explicit)) {
    const options = INDEX.entries.filter((e) => !e.p && /^[a-z]/.test(e.n) && startsWith(e.n, word[1])).map(rOption);
    return options.length ? { prefix: word[1], options } : null;
  }
  return null;
}

/**
 * Help for the name under the pointer: its signature and the first part of its doc.
 * @param {string} word The name with what leads to it through dots: "world.spawn", "api.GetPlayer".
 * @returns {object | null} { id, name, kind, sigs, doc, source }, or null when it names nothing.
 */
export function hover(word) {
  const id = lookup(word);
  if (!id) return null;
  const e = entry(id);
  if (!e) return null;
  const doc = String(e.doc ?? '').split(/\n\n/).slice(0, 2).join('\n\n');
  return { id: e.id, name: e.name, kind: e.kind, source: e.source, sigs: (e.sigs ?? []).slice(0, 3), call: e.call ?? null, doc: doc.length > 900 ? `${doc.slice(0, 897)}...` : doc };
}

/**
 * What API Docs has read: the rednode API's version and size, and the game API's state.
 * @returns {object} { rednode: { version, entries }, game: { version, ready, error, types, functions, file } }
 */
export function info() {
  return {
    rednode: { version: INDEX.rednode, entries: INDEX.entries.length, top: INDEX.entries.filter((e) => !e.p).map((e) => e.n) },
    game: {
      version: INDEX.game,
      ready: !!G,
      error: gameError,
      types: G?.types.size ?? 0,
      functions: G?.funcs.length ?? 0,
      file: G?.file ?? null,
      ms: G?.ms ?? null,
    },
    docs: DOCS,
  };
}

/**
 * Reads the game API now rather than at the first search (it takes a second or two).
 * @returns {object} The same as info.
 */
export function prepare() {
  parseGame();
  return info();
}
