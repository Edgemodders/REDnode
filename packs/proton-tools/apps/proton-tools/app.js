// Proton Tools' page: four tabs over the package's own service (service.mjs), which does the
// file reads. The page only draws and copies.
import { service, ui } from 'rednode';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids) e.append(k);
  return e;
};

let svc = null;
const connect = async () => (svc ??= await service.connect('proton-tools'));

function status(text) {
  $('status').textContent = text;
  clearTimeout(status.t);
  status.t = setTimeout(() => ($('status').textContent = ''), 3000);
}
const copy = (text, label) =>
  ui.copy(String(text ?? '')).then(
    () => status(`Copied ${label}`),
    (err) => status(`Copy failed: ${err.message}`),
  );
const copyButton = (text, label = 'it') => {
  const b = el('rn-button', { variant: 'ghost', textContent: 'Copy' });
  b.setAttribute('variant', 'ghost');
  b.addEventListener('click', () => copy(text, label));
  return b;
};
const showError = (where, err) => {
  where.replaceChildren(el('tr', {}, el('td', { colSpan: 4, className: 'bad', textContent: err.message })));
};

// ---------- Check ----------

const FIX_TAB = 3;
async function loadCheck() {
  const body = $('checkRows');
  try {
    const c = await (await connect()).check();
    $('checkHint').textContent = c.wine.wine
      ? `Proton ${c.wine.proton ?? '(version unknown)'} on ${c.wine.kernel}${c.wine.flatpak ? ', Steam as a Flatpak' : ''}.`
      : 'Not running under Proton: this pack is for Proton players. Paths and Logs still work.';
    body.replaceChildren(
      ...c.rows.map((r) => {
        const fix = r.fix
          ? Object.assign(el('rn-button', { textContent: 'How to fix' }), {
              onclick: () => openFix(r.fix),
            })
          : '';
        if (fix) fix.setAttribute('variant', 'ghost');
        return el(
          'tr',
          {},
          el('td', {}, el('span', { className: `state ${r.state}`, textContent: r.state.toUpperCase() })),
          el('td', { textContent: r.name }),
          el('td', { textContent: r.value }),
          el('td', { className: 'copy' }, fix),
        );
      }),
    );
  } catch (err) {
    showError(body, err);
  }
}
$('recheck').addEventListener('click', () => loadCheck().then(() => status('Checked')));
$('copyReport').addEventListener('click', async () => {
  try {
    copy(await (await connect()).report(), 'the report');
  } catch (err) {
    status(err.message);
  }
});

// ---------- Paths ----------

async function loadPaths() {
  const body = $('pathRows');
  try {
    const p = await (await connect()).paths();
    body.replaceChildren(
      ...p.rows.map((r) =>
        el(
          'tr',
          { className: r.found ? '' : 'missing', title: r.found ? '' : 'Not there yet' },
          el('td', { textContent: r.name }),
          el('td', { className: 'path', textContent: r.win }),
          el('td', { className: 'path', textContent: r.unix ?? '(not under Proton)' }),
          el('td', { className: 'copy' }, r.unix ? copyButton(r.unix, 'the Linux path') : copyButton(r.win, 'the path')),
        ),
      ),
    );
    $('driveRows').replaceChildren(
      ...(p.drives.length
        ? p.drives.map((d) => el('tr', {}, el('td', { textContent: d.drive }), el('td', { className: 'path', textContent: d.unix ?? '?' })))
        : [el('tr', {}, el('td', { colSpan: 2, className: 'info', textContent: 'Only under Proton.' }))]),
    );
  } catch (err) {
    showError(body, err);
  }
}
async function convert() {
  const out = $('convOut');
  try {
    const r = await (await connect()).convert($('conv').value);
    out.replaceChildren();
    if (!r.to) {
      out.textContent = r.note ?? 'Wine could not convert that path';
      return;
    }
    out.append(el('span', { textContent: `${r.direction}: ${r.to} ` }), copyButton(r.to, 'the converted path'));
  } catch (err) {
    out.textContent = err.message;
  }
}
$('convGo').addEventListener('click', convert);
$('conv').addEventListener('keydown', (e) => e.key === 'Enter' && convert());

// ---------- Logs ----------

let logList = [];
async function loadLogs() {
  try {
    logList = await (await connect()).logs();
    const pick = $('logPick');
    const was = pick.value;
    pick.options = logList.map((l) => ({ value: l.file, label: l.name }));
    pick.value = logList.some((l) => l.file === was) ? was : logList[0]?.file ?? '';
    await showLog();
  } catch (err) {
    $('logText').textContent = err.message;
  }
}
async function showLog() {
  const file = $('logPick').value;
  if (!file) {
    $('logInfo').textContent = 'No logs found yet.';
    $('logText').textContent = '';
    return;
  }
  const meta = logList.find((l) => l.file === file);
  try {
    const t = await (await connect()).tail(file);
    $('logInfo').textContent = `${file}: last ${t.lines.length} of ${t.total} lines${meta ? `, changed ${new Date(meta.modified).toLocaleTimeString()}` : ''}`;
    $('logText').textContent = t.lines.join('\n');
    const box = $('logText').parentElement;
    box.scrollTop = box.scrollHeight;
  } catch (err) {
    $('logText').textContent = err.message;
  }
}
$('logPick').addEventListener('change', showLog);
$('logReload').addEventListener('click', () => loadLogs().then(() => status('Reloaded')));
$('logCopy').addEventListener('click', () => copy($('logText').textContent, 'the log'));

// ---------- Modding from Linux ----------

async function loadCommands() {
  const box = $('cmds');
  try {
    const c = await (await connect()).commands();
    box.replaceChildren(
      ...c.commands.map((cmd) =>
        el(
          'div',
          { className: 'cmd', id: `fix-${cmd.id}` },
          el('h4', { textContent: cmd.title }),
          el('p', { textContent: cmd.why }),
          ...cmd.commands.map((line) =>
            line.startsWith('#')
              ? el('p', { textContent: line.slice(1).trim() })
              : el('div', { className: 'cmdline' }, el('pre', { textContent: line }), copyButton(line, 'the command')),
          ),
        ),
      ),
    );
  } catch (err) {
    box.textContent = err.message;
  }
}
function openFix(id) {
  $('tabs').select(FIX_TAB);
  requestAnimationFrame(() => $(`fix-${id}`)?.scrollIntoView({ block: 'start' }));
}

loadCheck();
loadPaths();
loadLogs();
loadCommands();
