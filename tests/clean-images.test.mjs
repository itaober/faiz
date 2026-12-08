import assert from 'node:assert/strict';
import test from 'node:test';

import { encodeKey } from '../lib/assets.ts';
import { isContentImageScope } from '../lib/content-editing-validation.ts';
import { findOrphans } from '../scripts/clean-images.mjs';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-11-11T00:00:00Z');
const old = now - 2 * DAY;

test('keeps an image any content or history copy mentions, in any form', () => {
  const objects = [
    { key: 'memos/memo_a.webp', lastModified: old },
    { key: 'records/music_David Tao.webp', lastModified: old },
    { key: 'posts/weekly_15_黑松露炒饭.webp', lastModified: old },
    { key: 'memos/memo_gone.webp', lastModified: old },
  ];
  const contents = [
    '[{"images":["memos/memo_a.webp"]}]',
    '{"coverUrl":"records/music_David Tao.webp"}',
    '![](posts/weekly_15_%E9%BB%91%E6%9D%BE%E9%9C%B2%E7%82%92%E9%A5%AD.webp)',
  ];
  assert.deepEqual(
    findOrphans(objects, contents, now).map(({ key }) => key),
    ['memos/memo_gone.webp'],
  );
});

test('leaves fresh uploads and hand-placed site files alone', () => {
  const objects = [
    { key: 'memos/memo_new.webp', lastModified: now - DAY / 2 },
    { key: 'site/avatar.webp', lastModified: old },
  ];
  assert.deepEqual(findOrphans(objects, [], now), []);
});

test('finds exactly what a plain substring check finds, so no image in use is ever deleted', () => {
  // The definition the scan must match: kept when any text contains the key or its URL encoding.
  const naive = (objects, contents) =>
    objects.filter(
      ({ key, lastModified }) =>
        isContentImageScope(key.split('/')[0]) &&
        now - lastModified >= DAY &&
        !contents.some(text => text.includes(key) || text.includes(encodeKey(key))),
    );
  const keys = [
    'memos/a.webp',
    'memos/a.webp.bak',
    'memos/ab.webp',
    'posts/黑.webp',
    `posts/${encodeURIComponent('黑')}.webp`,
    'records/x y.webp',
    'pages/p.webp',
    'memos',
    'site/avatar.webp',
  ];
  const pieces = [...keys, ...keys.map(encodeKey), 'memo', 'posts/', '/', '"', ' ', 'memos/a'];
  let seed = 7;
  const pick = list => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return list[seed % list.length];
  };
  for (let round = 0; round < 2000; round++) {
    const objects = keys.map(key => ({ key, lastModified: pick([old, now]) }));
    const contents = Array.from({ length: pick([0, 1, 2, 3]) }, () =>
      Array.from({ length: pick([1, 2, 3, 4]) }, () => pick(pieces)).join(''),
    );
    assert.deepEqual(
      findOrphans(objects, contents, now),
      naive(objects, contents),
      contents.join('|'),
    );
  }
});
