import test from 'node:test';
import assert from 'node:assert/strict';
import { renderJson } from './json-view.ts';

test('json excerpts escape values, tag keys and fold long arrays', () => {
  const html = renderJson({ name: '<img src=x>', path: '/x', prompts: [1, 2, 3, 4, 5], nested: { a: { b: { c: 1 } } } }, { maxItems: 2, maxDepth: 2 });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /data-k="name"/);
  assert.match(html, /class="j-k s-id" data-k="path"/);
  assert.match(html, /… 3 more/);
  assert.match(html, /\{…\}/);
  assert.match(renderJson({ '"><x': 1 }), /data-k="&quot;&gt;&lt;x"/);
});
