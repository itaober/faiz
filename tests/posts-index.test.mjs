import assert from 'node:assert/strict';
import test from 'node:test';

import {
  removePost,
  replacePost,
  sortPosts,
  upsertPost,
  withCreatedDate,
} from '../lib/data/posts-index.ts';

const post = (slug, overrides = {}) => ({
  slug,
  title: slug,
  createdTime: '2026-01-01 10:00',
  updatedTime: '2026-01-01 10:00',
  tags: [],
  ...overrides,
});

const slugs = posts => posts.map(p => p.slug);

// A conflicting write is replayed against a freshly read index, so each mutation
// has to be safe to apply twice — otherwise a replay duplicates or resurrects a
// post.

test('upsert is idempotent and does not duplicate the slug', () => {
  const index = [post('a'), post('b')];
  const once = upsertPost(index, post('c'));
  const twice = upsertPost(once, post('c'));

  assert.deepEqual(slugs(once), ['c', 'a', 'b']);
  assert.deepEqual(slugs(twice), slugs(once));

  // Re-adding an existing slug replaces it rather than appending a second entry.
  const replaced = upsertPost(index, post('a', { title: 'renamed' }));
  assert.deepEqual(slugs(replaced), ['a', 'b']);
  assert.equal(replaced[0].title, 'renamed');
});

test('replace is idempotent, including after a rename already applied', () => {
  const index = [post('old'), post('other')];
  const renamed = post('new');

  const once = replacePost(index, 'old', renamed);
  assert.deepEqual(slugs(once), ['new', 'other']);

  // Replaying: 'old' is gone now, so it must not re-add a second 'new'.
  const twice = replacePost(once, 'old', renamed);
  assert.deepEqual(slugs(twice), slugs(once));

  // In-place edit keeps its position.
  const inPlace = replacePost(index, 'old', post('old', { title: 'edited' }));
  assert.deepEqual(slugs(inPlace), ['old', 'other']);
  assert.equal(inPlace[0].title, 'edited');
});

test('remove is idempotent and leaves the rest alone', () => {
  const index = [post('a'), post('b')];
  const once = removePost(index, 'a');
  const twice = removePost(once, 'a');

  assert.deepEqual(slugs(once), ['b']);
  assert.deepEqual(slugs(twice), ['b']);
  assert.deepEqual(slugs(removePost(index, 'missing')), ['a', 'b']);
});

test('sort puts pinned first, then newest', () => {
  const sorted = sortPosts([
    post('old', { createdTime: '2026-01-01 10:00' }),
    post('new', { createdTime: '2026-03-01 10:00' }),
    post('pinned-old', { createdTime: '2025-01-01 10:00', pinned: true }),
  ]);

  assert.deepEqual(slugs(sorted), ['pinned-old', 'new', 'old']);
});

test('saving a post keeps its stored time of day', () => {
  // Unchanged day: the stored value comes back byte for byte, whatever its precision.
  assert.equal(withCreatedDate('2026-08-18 23:39', '2026-08-18'), '2026-08-18 23:39');
  assert.equal(withCreatedDate('2026-07-27 23:08:15', '2026-07-27'), '2026-07-27 23:08:15');
  // A new day moves the date only.
  assert.equal(withCreatedDate('2026-08-18 23:39', '2026-08-20'), '2026-08-20 23:39');
  // No day picked (or a cleared picker): nothing changes.
  assert.equal(withCreatedDate('2026-08-18 23:39'), '2026-08-18 23:39');
  assert.equal(withCreatedDate('2026-08-18 23:39', ''), '2026-08-18 23:39');
});

test('newestFirst orders exactly as comparing dayjs diffs did', async () => {
  const { default: dayjs } = await import('dayjs');
  const { newestFirst } = await import('../lib/created-time.ts');
  const items = Array.from({ length: 300 }, (_, i) => ({
    i,
    createdTime: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')} ${String(i % 24).padStart(2, '0')}:${i % 3 ? '00' : '00:30'}`,
  }));
  const before = [...items].sort((a, b) => dayjs(b.createdTime).diff(dayjs(a.createdTime)));
  assert.deepEqual([...items].sort(newestFirst(items)), before);
});
