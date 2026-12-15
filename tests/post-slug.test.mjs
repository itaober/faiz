import assert from 'node:assert/strict';
import test from 'node:test';

import { canonicalPostAt, ownsPostSlug, renamedAliases } from '../lib/data/post-rename.ts';
import {
  isPostSlug,
  isStoredPostSlug,
  isValidPostSlug,
  MAX_POST_SLUG_LENGTH,
  parsePostRoute,
  suggestPostSlug,
} from '../lib/post-slug.ts';

test('only ASCII titles suggest a single available route segment', () => {
  assert.equal(suggestPostSlug('  A summer / photo walk!  '), 'a-summer-photo-walk');
  for (const title of ['中文', 'Plog 上海', 'new', '—', 'a'.repeat(101)])
    assert.equal(suggestPostSlug(title), '');
  assert.ok(isPostSlug('a'.repeat(MAX_POST_SLUG_LENGTH)));
  for (const bad of [null, 1, 'New', 'part--two', 'slug-', '%2f', 'a/b', 'a\nb', 'new', '.'])
    assert.equal(isPostSlug(bad), false);
  assert.ok(isStoredPostSlug('existing--address'));
  assert.ok(isStoredPostSlug('旧文章'));
  for (const bad of ['..', 'a/b', 'a\\b', 'a\nb', 'a%2fb', 'a?b', '#x', 'new', '', null])
    assert.equal(isStoredPostSlug(bad), false);
  for (const legacy of ['old--name', '旧文章', 'legacy_name']) {
    assert.ok(isValidPostSlug(legacy, legacy));
    assert.equal(isValidPostSlug(legacy), false);
    assert.equal(isValidPostSlug(legacy, 'other'), false);
  }
});

test('post routes accept raw or encoded legacy names but never nested or malformed segments', () => {
  const legacy = '相册_2024--冬';
  assert.equal(parsePostRoute(legacy), legacy);
  assert.equal(parsePostRoute(encodeURIComponent(legacy)), legacy);
  for (const invalid of ['%E7', '%2e%2e', 'a%2fb', 'a%252fb', 'a%5cb', '%6Eew']) {
    assert.equal(parsePostRoute(invalid), null);
  }
});

test('repeated renames keep old links, and promoting an alias removes it from history', () => {
  const first = { slug: 'post' };
  const second = { slug: 'photo-walk', aliases: renamedAliases(first, 'photo-walk', 'v1') };
  const third = { slug: 'spring-walk', aliases: renamedAliases(second, 'spring-walk', 'v2') };
  assert.ok(ownsPostSlug(third, 'post'));
  assert.ok(ownsPostSlug(third, 'photo-walk'));
  assert.deepEqual(renamedAliases(third, 'post', 'v3'), [
    { slug: 'photo-walk', revision: 'v2' },
    { slug: 'spring-walk', revision: 'v3' },
  ]);
});

test('an edit can recover only at its sole canonical address', () => {
  const album = { slug: 'gallery', aliases: [{ slug: 'old-name', revision: 'v1' }] };
  const other = { slug: 'other' };
  assert.equal(canonicalPostAt([other, album], 'gallery'), album);
  assert.equal(canonicalPostAt([album], 'old-name'), undefined);
  assert.equal(canonicalPostAt([other], 'gallery'), undefined);
  const collision = { ...other, aliases: [{ slug: 'gallery', revision: 'v2' }] };
  assert.equal(canonicalPostAt([album, collision], 'gallery'), undefined);
  assert.equal(canonicalPostAt([collision, album], 'gallery'), undefined);
});
