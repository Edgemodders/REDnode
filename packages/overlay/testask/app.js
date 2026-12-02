// The Test session window (#57 step 2): an assistant, such as Claude Code, asked for a test
// session through the MCP tool test_session_start, and REDnode asks the player here. The
// assistant's call waits for the answer, up to 2 minutes. The host opens this window while a
// request waits and closes it once answered; only this window can answer.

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
  setBusy(false);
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
  setBusy(true);
  try {
    await window.rednode.testask.answer(request.aid, allow);
  } catch (err) {
    setBusy(false);
    $('error').textContent = String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    $('error').hidden = false;
  }
}

$('allow').addEventListener('click', () => answer(true));
$('deny').addEventListener('click', () => answer(false));
window.rednode.testask.pending().then(show, () => {});
window.rednode.on((m) => {
  if (m.event === 'testask') show(m.request);
});
