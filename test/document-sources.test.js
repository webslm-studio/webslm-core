import assert from 'node:assert/strict';
import test from 'node:test';
import { selectDocumentSources } from '../src/document-sources.js';

test('selects the passage relevant to the question', () => {
  const files = [{ name: 'note.txt', size: 2000, text: `${'Planning is underway. '.repeat(60)}\nThe launch date is March 3.\n${'Budget review is next. '.repeat(60)}` }];
  const result = selectDocumentSources(files, 'When is the launch date?', 1000);
  assert.match(result.files[0].used, /launch date is March 3/);
  assert.equal(result.sources[0].id, 'S1');
});
