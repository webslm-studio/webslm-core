import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'vite';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const text = path => read(path).toString().replaceAll('\r\n', '\n');

test('runtime disclosures match the installed package', () => {
  const version = JSON.parse(text('node_modules/@wllama/wllama/package.json')).version;
  assert.equal(JSON.parse(text('package.json')).dependencies['@wllama/wllama'], version);
  for (const path of ['README.md', 'index.html', 'NOTICE']) {
    assert.ok(text(path).includes('wllama ' + version), path);
    assert.ok(text(path).includes('https://github.com/ngxson/wllama/releases/tag/' + version), path);
  }
  assert.ok(text('NOTICE').includes(text('node_modules/@wllama/wllama/LICENCE').trim()));
});

test('the static build includes the pinned WASM, sample and software notices', async () => {
  const result = await build({ logLevel: 'silent', build: { write: false } });
  const files = result.output;
  const wasm = files.find(file => file.fileName.endsWith('.wasm'));
  assert.ok(wasm);
  assert.ok(read('node_modules/@wllama/wllama/esm/wasm/wllama.wasm').equals(wasm.source));
  assert.ok(!files.some(file => file.fileName.endsWith('.gguf')));
  const html = files.find(file => file.fileName === 'index.html').source;
  for (const name of ['sample-note.txt', 'NOTICE', 'LICENSE']) {
    assert.ok(html.includes('href="./' + name + '"'), name);
    const asset = files.find(file => file.fileName === name);
    assert.ok(asset && read(name).equals(asset.source), name);
  }
});
