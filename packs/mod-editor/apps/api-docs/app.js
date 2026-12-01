// API Docs' page (ME2, docs/mod-editor.md): search the rednode API and the game API, read an
// entry, follow its types, copy its link to the docs site. The searching is done by this
// package's own service (service.mjs); the Mod Editor's F1 sends a word through it.
import { service, ui } from 'rednode';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const status = (text, bad = false) => {
  $('status').textContent = text;
  $('status').title = text;
  $('status').classList.toggle('bad', bad);
};
const store = {
  get(k) {
    try {
      return localStorage.getItem(`api-docs:${k}`);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`api-docs:${k}`, String(v));
    } catch {
      // no storage: nothing kept
    }
  },
};

let docs = null; // this package's service
let current = null; // the entry shown
const history = []; // ids shown before it, for Back
let searchSeq = 0;

// ---------- markdown (doc comments and notes): paragraphs, lists, tables, code ----------

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Code that names something to look up: a dotted name, a type's name, or one of the package's own.
let topNames = new Set();
const linkable = (c) => /^[\w$.]+$/.test(c) && (c.includes('.') || /^[A-Z]/.test(c) || topNames.has(c));

function inline(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, (_, c) => `<code${linkable(c) ? ` class="link" data-word="${c}"` : ''}>${c}</code>`)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<span class="link" data-url="${u}" title="Copy the link">${t}</span>`);
}

function markdown(md) {
  const out = [];
  const lines = String(md ?? '').replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const body = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i += 1;
      out.push(`<pre><code>${escapeHtml(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      const [head, ...rest] = body;
      out.push(
        `<table><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr>${rest
          .map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</table>`,
      );
      continue;
    }
    if (/^\s*[-*] /.test(line)) {
      const items = [];
      while (i < lines.length && (/^\s*[-*] /.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\s*[-*] /.test(lines[i])) items.push(lines[i].replace(/^\s*[-*] /, ''));
        else items[items.length - 1] += ` ${lines[i].trim()}`;
        i += 1;
      }
      out.push(`<ul>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^#{1,4} /.test(line)) {
      out.push(`<p><b>${inline(line.replace(/^#+ /, ''))}</b></p>`);
      i += 1;
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^```|^\s*\||^\s*[-*] |^#{1,4} /.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('');
}

// A signature with its type names clickable: the capitalised words that may name a type.
const KEYWORDS = new Set(['Promise', 'Partial', 'Record', 'Array', 'Readonly', 'Omit', 'Pick', 'Exclude', 'Extract', 'ReturnType']);
function signature(text) {
  const pre = el('pre', 'sig');
  const code = el('code');
  for (const part of String(text).split(/([A-Za-z_$][\w$]*)/)) {
    if (/^[A-Z][\w$]*$/.test(part) && !KEYWORDS.has(part)) {
      const s = el('span', 'link', part);
      s.dataset.word = part;
      code.append(s);
    } else code.append(part);
  }
  pre.append(code);
  return pre;
}

function copyButton(text, label = 'Copy') {
  const b = el('button', 'mini copy', label);
  b.title = 'Copy to the clipboard';
  b.addEventListener('click', async (e) => {
    e.stopPropagation();
    await ui.copy(text);
    status('Copied.');
  });
  return b;
}

// ---------- the results ----------

const KIND_WORDS = { method: 'method', function: 'function', property: 'property', field: 'field', variable: 'value', interface: 'interface', class: 'class', struct: 'struct', enum: 'enum', type: 'type', constructor: 'constructor', static: 'static' };

function showHits(result) {
  const box = $('hits');
  box.textContent = '';
  for (const h of result.hits) {
    const row = el('div', 'hit');
    row.dataset.id = h.id;
    if (current?.id === h.id) row.classList.add('on');
    const name = el('div', 'name');
    name.append(el('span', `tag ${h.source}`, h.source === 'game' ? 'game' : 'rednode'), h.name);
    row.append(name);
    const sub = h.sig || h.summary || KIND_WORDS[h.kind] || h.kind;
    row.append(el('div', 'sub', `${KIND_WORDS[h.kind] ?? h.kind}${sub && sub !== KIND_WORDS[h.kind] ? ` · ${sub}` : ''}`));
    row.title = [h.sig, h.summary].filter(Boolean).join('\n');
    row.addEventListener('click', () => open(h.id));
    box.append(row);
  }
  if (result.total > result.hits.length) box.append(el('div', 'more', `${result.total - result.hits.length} more: type more of the name.`));
  if (!result.hits.length && result.query) box.append(el('div', 'more', `Nothing matches "${result.query}".`));
}

async function runSearch() {
  const q = $('q').value.trim();
  const source = $('source').value || 'all';
  store.set('q', q);
  store.set('source', source);
  const seq = ++searchSeq;
  if (!q) {
    $('hits').textContent = '';
    return null;
  }
  try {
    const t0 = performance.now();
    const result = await docs.search(q, { source });
    if (seq !== searchSeq) return null;
    showHits(result);
    if (result.game.error && source !== 'rednode') status(`The game API could not be read: ${result.game.error}`, true);
    else status(`${result.total} found in ${Math.round(performance.now() - t0)} ms`);
    return result;
  } catch (err) {
    status(err.message, true);
    return null;
  }
}

let typing = 0;
$('q').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(runSearch, 120);
});
$('q').addEventListener('submit', async () => {
  clearTimeout(typing);
  const r = await runSearch();
  // The entry the name names exactly, else the first hit.
  const exact = $('q').value.trim() && (await docs.lookup($('q').value.trim()));
  if (exact) open(exact);
  else if (r?.hits[0]) open(r.hits[0].id);
});
$('source').addEventListener('change', () => runSearch());

// ---------- one entry ----------

function section(title) {
  const h = el('h2', null, title);
  return h;
}

function memberList(list, prefix) {
  const box = el('div', 'members');
  for (const m of list) {
    const row = el('div', `member${m.noted ? ' noted' : ''}`);
    row.append(el('div', 'm', m.sig || `${prefix ?? ''}${m.name}`));
    if (m.summary) row.append(el('div', 's', m.summary));
    row.title = m.noted ? 'REDnode has a note on this' : '';
    row.addEventListener('click', () => open(m.id));
    box.append(row);
  }
  return box;
}

function render(e) {
  const box = $('entry');
  box.textContent = '';
  box.scrollTop = 0;
  const crumbs = el('div', 'crumbs');
  crumbs.append(el('span', `tag ${e.source}`, e.source === 'game' ? 'game' : 'rednode'), `${KIND_WORDS[e.kind] ?? e.kind}`);
  if (e.parent) {
    crumbs.append(' of ');
    const p = el('span', 'link', e.parent.name);
    p.addEventListener('click', () => open(e.parent.id));
    crumbs.append(p);
  }
  if (e.native && e.native !== e.name) crumbs.append(`  ·  native name ${e.native}`);
  box.append(crumbs, el('h1', null, e.name));

  for (const s of e.sigs ?? []) {
    const pre = signature(s);
    pre.append(copyButton(s));
    box.append(pre);
  }
  if (e.call) {
    box.append(section('Call it'));
    const pre = signature(e.call);
    box.append(pre);
  }
  if (e.flags) box.append(el('p', 'url', e.flags));
  if (e.extends?.length) {
    const p = el('p');
    p.append('Extends ');
    e.extends.forEach((x, n) => {
      const s = el('span', 'link', x.name);
      s.addEventListener('click', () => open(x.id));
      p.append(...(n ? [' < ', s] : [s]));
    });
    box.append(p);
  }
  if (e.usage) box.append(el('p', null, e.usage));
  if (e.doc) {
    if (e.source === 'game') box.append(section("REDnode's notes"));
    const d = el('div', e.source === 'game' ? 'note' : '');
    d.innerHTML = markdown(e.doc);
    box.append(d);
  }
  if (e.params?.length) {
    box.append(section('Parameters'));
    const t = el('table');
    for (const [name, doc] of e.params) {
      const tr = el('tr');
      tr.append(el('td'), el('td'));
      tr.firstChild.append(el('code', null, name));
      tr.lastChild.innerHTML = inline(doc);
      t.append(tr);
    }
    box.append(t);
  }
  for (const [n, x] of (e.examples ?? []).entries()) {
    box.append(section(e.examples.length > 1 ? `Example ${n + 1}` : 'Example'));
    const code = x.replace(/^```\w*\n?/, '').replace(/\n?```$/, '');
    const pre = el('pre');
    pre.append(el('code', null, code), copyButton(code));
    box.append(pre);
  }
  if (e.enumMembers?.length) {
    box.append(section(`Values (${e.enumMembers.length})`));
    const list = el('div', 'enum');
    for (const v of e.enumMembers) list.append(el('code', null, v));
    box.append(list);
  }
  if (e.members?.length) {
    const fields = e.members.filter((m) => m.kind === 'field' || m.kind === 'property');
    const rest = e.members.filter((m) => !(m.kind === 'field' || m.kind === 'property'));
    if (rest.length) {
      box.append(section(`${e.source === 'game' ? 'Methods' : 'Members'} (${rest.length})`));
      box.append(memberList(rest));
    }
    if (fields.length) {
      box.append(section(`${e.source === 'game' ? 'Fields' : 'Properties'} (${fields.length})`));
      box.append(memberList(fields));
    }
  }
  if (e.statics?.length) {
    box.append(section(`Static functions, api.${e.name}.Name(...) (${e.statics.length})`));
    box.append(memberList(e.statics));
  }
  if (e.url) {
    box.append(section('On the docs site'));
    const p = el('p');
    p.append(el('span', 'url', e.url), ' ');
    const b = copyButton(e.url, 'Copy link');
    b.classList.remove('copy');
    p.append(b);
    box.append(p);
  }
}

async function open(id, { back = false } = {}) {
  try {
    const e = await docs.entry(id);
    if (!e) {
      status(`No entry for ${id.replace(/^[rg]:/, '')}`, true);
      return;
    }
    if (!back && current && current.id !== e.id) history.push(current.id);
    current = e;
    $('back').disabled = !history.length;
    store.set('entry', e.id);
    render(e);
    for (const row of $('hits').children) row.classList?.toggle('on', row.dataset.id === e.id);
  } catch (err) {
    status(err.message, true);
  }
}

// A word in a signature or a doc: the entry it names, or a search for it.
async function follow(word) {
  const id = await docs.lookup(word);
  if (id) return open(id);
  $('q').value = word;
  const r = await runSearch();
  if (r?.hits.length === 1) open(r.hits[0].id);
}

$('entry').addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-word], [data-url]');
  if (!t) return;
  if (t.dataset.url) {
    const url = /^https?:/.test(t.dataset.url) ? t.dataset.url : new URL(t.dataset.url, current?.url ?? 'https://edgemodders.github.io/REDnode/').href;
    ui.copy(url).then(() => status(`Copied ${url}`));
    return;
  }
  follow(t.dataset.word);
});

function goBack() {
  const id = history.pop();
  if (id) open(id, { back: true });
  $('back').disabled = !history.length;
}
$('back').addEventListener('click', goBack);
window.addEventListener('keydown', (ev) => {
  if (ev.altKey && ev.key === 'ArrowLeft') {
    ev.preventDefault();
    goBack();
  } else if (ev.ctrlKey && ev.key.toLowerCase() === 'f') {
    ev.preventDefault();
    $('q').focus?.();
  }
});

// ---------- the list's width ----------

{
  const saved = Number(store.get('list'));
  if (saved > 160) $('main').style.setProperty('--list', `${saved}px`);
  let drag = null;
  $('splitter').addEventListener('pointerdown', (ev) => {
    drag = { x: ev.clientX, w: $('hits').getBoundingClientRect().width };
    $('splitter').classList.add('on');
    $('splitter').setPointerCapture(ev.pointerId);
  });
  $('splitter').addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const w = Math.max(180, Math.min(window.innerWidth - 300, drag.w + ev.clientX - drag.x));
    $('main').style.setProperty('--list', `${w}px`);
  });
  $('splitter').addEventListener('pointerup', () => {
    if (!drag) return;
    drag = null;
    $('splitter').classList.remove('on');
    store.set('list', Math.round($('hits').getBoundingClientRect().width));
  });
}

// ---------- F1 from the Mod Editor ----------

async function showWord(word) {
  if (!word) return;
  const id = await docs.lookup(word);
  if (id) await open(id);
  $('q').value = word.includes('.') && !id ? word : word.slice(word.lastIndexOf('.') + 1);
  await runSearch();
  if (!id) status(`Nothing is named exactly "${word}": the closest names are listed.`);
}

// ---------- start ----------

async function start() {
  $('source').options = [
    { value: 'all', label: 'Everything' },
    { value: 'rednode', label: 'rednode package' },
    { value: 'game', label: 'Game API' },
  ];
  $('source').value = store.get('source') || 'all';
  try {
    docs = await service.connect('api-docs');
  } catch (err) {
    status(`API Docs' search is not running: ${err.message}`, true);
    return;
  }
  docs.$on('show', async () => {
    const s = await docs.takeShow();
    if (s) await showWord(s.word);
  });
  const info = await docs.info();
  topNames = new Set(info.rednode.top ?? []);
  status(`rednode ${info.rednode.version}: ${info.rednode.entries} names. Reading the game's API...`);
  const asked = await docs.takeShow();
  if (asked) await showWord(asked.word);
  else {
    const q = store.get('q');
    if (q) {
      $('q').value = q;
      await runSearch();
    }
    const last = store.get('entry');
    if (last) await open(last);
  }
  // The game's types: read once, in the service, so the first game search is not the slow one.
  const ready = await docs.prepare();
  if (ready.game.error) status(`The game API could not be read: ${ready.game.error}`, true);
  else if (!$('q').value) status(`rednode ${ready.rednode.version}: ${ready.rednode.entries} names. Game ${ready.game.version}: ${ready.game.types} types, ${ready.game.functions} functions.`);
}

start();
