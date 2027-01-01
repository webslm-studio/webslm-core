import './style.css';
import { createWebSLM, demoModel } from './api.js';

const $ = id => document.getElementById(id);
const session = createWebSLM();
let busy = false;
const status = value => { $('status').textContent = value; };

function clearScreen() {
  $('question').value = ''; $('document').value = '';
  $('answer').textContent = session.ready ? 'Ask a question to begin.' : 'Load a model to begin.';
  $('passages').textContent = ''; $('passagePanel').hidden = true;
  $('scores').textContent = '';
}
async function refresh() {
  const bytes = await session.cachedBytes();
  if (busy) return;
  $('downloadModel').textContent = bytes ? 'Load saved SmolLM2' : 'Download SmolLM2 360M (390 MB)';
  $('remove').hidden = !bytes;
  $('remove').textContent = 'Remove download (' + Math.round(bytes / 1e6) + ' MB)';
  $('unload').hidden = !session.ready;
  $('benchmark').disabled = !session.ready;
}
async function run(task, canStop = false) {
  if (busy) return;
  busy = true;
  for (const el of document.querySelectorAll('button, input, textarea')) el.disabled = el.id !== 'stop';
  $('stop').hidden = !canStop;
  try { await task(); }
  catch (error) {
    const stopped = error.name === 'AbortError' || $('stop').disabled;
    status(stopped ? 'Stopped. Partial answers are excluded from the chat.' : error.message);
    if ($('answer').textContent === 'Thinking…') $('answer').textContent = stopped ? 'Stopped.' : 'No answer.';
  } finally {
    busy = false; $('stop').hidden = true;
    for (const el of document.querySelectorAll('button, input, textarea')) el.disabled = false;
    await refresh();
  }
}
$('stop').onclick = () => { session.stop(); $('stop').disabled = true; status('Stopping…'); };
$('clear').onclick = () => { session.clear(); clearScreen(); status('Conversation cleared.'); };
$('downloadModel').onclick = () => run(async () => {
  clearScreen(); status('Loading model…');
  await session.load({
    onProgress: f => status('Downloading ' + Math.round(f * 100) + '%'),
    onVerify: f => status('Checking integrity ' + Math.round(f * 100) + '%'),
  });
  status(demoModel.name + ' is ready on this device.');
  clearScreen();
}, true);
$('localModel').onchange = e => {
  const file = e.target.files[0]; e.target.value = '';
  if (file) run(async () => {
    clearScreen(); status('Opening local model…'); await session.open(file);
    status(file.name + ' is ready on this device.'); clearScreen();
  });
};
$('remove').onclick = () => {
  if (confirm('Remove the saved SmolLM2 model from this browser?')) run(async () => {
    await session.removeDownload();
    if (!session.ready) clearScreen();
    status('Download removed.');
  });
};
$('unload').onclick = () => run(async () => {
  await session.unload(); clearScreen(); status('Model unloaded. Saved downloads stay in this browser.');
});
$('benchmark').onclick = () => run(async () => {
  $('scores').textContent = '';
  const rows = await session.benchmark(label => status('Testing ' + label.toLowerCase() + '…'));
  $('scores').textContent = rows.map(r => [r.label, r.passed ? 'Pass' : 'Check', r.output || 'No answer',
    Math.round(r.elapsedMs) + ' ms', r.tokensPerSecond ? r.tokensPerSecond.toFixed(1) + ' tokens/s' : ''].filter(Boolean).join(' · ')).join('\n');
  status(rows.filter(r => r.passed).length + '/' + rows.length + ' checks passed on this device.');
}, true);
$('chatForm').onsubmit = event => {
  event.preventDefault();
  if (!session.ready) return status('Choose a model first.');
  run(async () => {
    $('passagePanel').hidden = true; $('answer').textContent = 'Thinking…';
    const result = await session.ask($('question').value, {
      document: $('document').files[0],
      onDelta: ({ text }) => { $('answer').textContent = text || 'Thinking…'; },
    });
    $('passages').textContent = result.passages; $('passagePanel').hidden = !result.passages;
    $('answer').textContent = result.text || '(No answer.)';
    status('Answer complete. Check important details.');
  }, true);
};
refresh();
