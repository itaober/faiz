import assert from 'node:assert/strict';
import test from 'node:test';

import { postEditorOptions } from '../lib/data/post-editor-options.ts';

const posts = [
  {
    slug: 'photo-walk',
    title: 'Photo walk',
    tags: ['React', '随笔', 'Photo Walk'],
    aliases: [
      { slug: 'old-walk', revision: 'v1' },
      { slug: '旧文章_2024', revision: 'v2' },
    ],
  },
  { slug: 'notes', tags: ['随笔', 'react', '', '  '] },
];

test('a new post sees only occupied addresses and unique, original tag spellings', () => {
  assert.deepEqual(postEditorOptions(posts), {
    takenSlugs: ['photo-walk', 'old-walk', '旧文章_2024', 'notes'],
    tags: ['React', '随笔', 'Photo Walk', 'react'],
  });
});

test('editing releases only this post’s addresses and keeps all of its tags', () => {
  assert.deepEqual(postEditorOptions(posts, 'photo-walk'), {
    takenSlugs: ['notes'],
    tags: ['React', '随笔', 'Photo Walk', 'react'],
  });
  assert.deepEqual(postEditorOptions(posts, 'old-walk'), postEditorOptions(posts));
});

test('an address also claimed by another post remains taken', () => {
  const other = { slug: 'other', tags: [], aliases: [{ slug: 'old-walk', revision: 'v3' }] };
  const options = postEditorOptions([...posts, other], 'photo-walk');
  assert.deepEqual(options.takenSlugs, ['notes', 'other', 'old-walk']);
});

test('an empty index has no suggestions or conflicts', () => {
  assert.deepEqual(postEditorOptions([]), { takenSlugs: [], tags: [] });
});
