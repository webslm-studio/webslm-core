import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('the session isolates turns and clears history on stop, reset and switch', async t => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { createWebSLM, demoModel } = await server.ssrLoadModule('/src/api.js');
  let request;
  const engine = {
    ready: true, model: demoModel,
    async chat(options) {
      request = options;
      if (options.messages.at(-1).content === 'stop') {
        return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
      }
      return { text: 'Example' };
    },
    async stored() { return { [demoModel.url]: 42 }; },
    async remove(url) { assert.equal(url, demoModel.url); },
    async loadLocal() {},
  };
  const session = createWebSLM({ engine });
  assert.equal(await session.cachedBytes(), 42);
  await session.ask('first');
  const pending = session.ask('stop');
  await assert.rejects(session.ask('while busy'), /Wait/);
  session.stop();
  await assert.rejects(pending, { name: 'AbortError' });
  await session.ask('next');
  assert.deepEqual(request.messages.slice(1).map(m => m.content), ['first','Example','next']);
  session.clear();
  await session.ask('new chat');
  assert.equal(request.messages.length, 2);
  await session.open({});
  await session.ask('new model');
  assert.equal(request.messages.length, 2);
  await session.removeDownload();
});
