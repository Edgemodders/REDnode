// The Test session window (#57 step 2): an assistant, such as Claude Code, asked for a test
// session through the MCP tool test_session_start, and REDnode asks the player here. The
// assistant's call waits for the answer, up to 2 minutes. The host opens this window while a
// request waits and closes it once answered; only this window can answer.
// The player may change the session's length before Allow (0.101.4): the field starts at what the
// assistant asked for, and takes 1 to 480 minutes. The window is as tall as its content.
// The boxes under it (0.106.0; 0.105.3 had the last one alone), all off at every request: what
// else the assistant may do while the session runs. Look, mods, code, saves and agent open
// REDnode's own windows to its window_input (each control names the box it needs); tools lets
// tools on this PC (the editor channel, such as EDGEdirector in VS Code) call mods' services.

const $ = (id) => document.getElementById(id);
let request = null;
let busy = false;

function show(r) {
  request = r;
  $('error').hidden = true;
  if (!r) return;
  $('assistant').textContent = r.assistant;
  $('minutes').textContent = `${r.minutes} minute${r.minutes === 1 ? '' : 's'}`;
  $('why').textContent = r.why ? `For: ${r.why}` : '';
  $('why').hidden = !r.why;
  $('length').value = String(r.minutes);
  for (const t of document.querySelectorAll('[data-box]')) t.checked = false;
  if (r.agentCapUSD !== undefined) $('agent-what').textContent = `Type in REDagent's chat, which spends on your Anthropic key: up to $${Number(r.agentCapUSD).toFixed(2)} this session.`;
  $('range').textContent = `(1 to ${r.maxMinutes ?? 480})`;
  setBusy(false);
  fit();
}

// The player's length: whole minutes, 1 to the host's limit, or null with the error shown.
function chosenMinutes() {
  const max = request?.maxMinutes ?? 480;
  const text = String($('length').value).trim();
  const n = Number(text);
  if (!/^\d+$/.test(text) || n < 1 || n > max) {
    showError(`The length is whole minutes, 1 to ${max}.`);
    return null;
  }
  return n;
}

function showError(text) {
  $('error').textContent = text;
  $('error').hidden = false;
  fit();
}

function setBusy(on) {
  busy = on;
  $('allow').disabled = on;
  $('deny').disabled = on;
  $('left').innerHTML = on ? 'One moment…' : 'Press <kbd>F10</kbd> to use the mouse here.';
  if (request?.waiting && !on) $('left').append(` ${request.waiting} more waiting.`);
}

async function answer(allow) {
  if (!request || busy) return;
  const minutes = allow ? chosenMinutes() : undefined;
  if (allow && minutes === null) return;
  $('error').hidden = true;
  setBusy(true);
  try {
    const boxes = allow ? [...document.querySelectorAll('[data-box]')].filter((t) => t.checked).map((t) => t.dataset.box) : [];
    await window.rednode.testask.answer(request.aid, allow, minutes, boxes);
  } catch (err) {
    setBusy(false);
    showError(String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
}

// As tall as the window's content: its title bar, the text (a long reason wraps to more lines),
// the field and the buttons. The host keeps the width and clamps the height.
let fitTimer = 0;
let lastHeight = 0;
function fit() {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    const want = contentHeight();
    if (!want || Math.abs(want - lastHeight) < 2) return;
    lastHeight = want;
    window.rednode.windowAction('fit', { height: want }).catch(() => {});
  }, 30);
}

// The height the window needs: from its top to the bottom of the button row, with the panel's
// own padding (14 px) and border below it. The rows lay out the same whether or not they fit, so
// this holds when the window is too short and when it is too tall.
function contentHeight() {
  const win = document.querySelector('rn-window');
  const row = $('buttons');
  if (!win || !row || win.hasAttribute('rolled')) return 0; // rolled up: nothing to measure
  const body = win.shadowRoot?.querySelector('.body');
  const below = body ? parseFloat(getComputedStyle(body).paddingBottom) || 14 : 14;
  const border = parseFloat(getComputedStyle(win).borderBottomWidth) || 0;
  // The row is sticky (it stays in view when the text is taller than the window): measure the
  // text's end, the error line if shown, and add the row's own height.
  const last = !$('error').hidden ? $('error') : $('foot');
  const end = last.getBoundingClientRect().bottom + parseFloat(getComputedStyle(last).marginBottom || '0') + (body?.scrollTop ?? 0);
  return Math.ceil(end - win.getBoundingClientRect().top + row.offsetHeight + below + border + 2);
}

$('allow').addEventListener('click', () => answer(true));
$('deny').addEventListener('click', () => answer(false));
$('length').addEventListener('submit', () => answer(true));
$('length').addEventListener('input', () => {
  if (!$('error').hidden) {
    $('error').hidden = true;
    fit();
  }
});
window.rednode.testask.pending().then(show, () => {});
window.rednode.on((m) => {
  if (m.event === 'testask') show(m.request);
  // Reset position puts the window back to the manifest's size: fit it again.
  if (m.event === 'window-info') {
    lastHeight = 0;
    fit();
  }
});
document.fonts?.ready.then(fit);
