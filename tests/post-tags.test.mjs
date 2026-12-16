import assert from 'node:assert/strict';
import test from 'node:test';

import { addPostTags, normalizePostTag, postTagChoices } from '../lib/post-tags.ts';

test('new tags use the same spelling as saved post metadata', () => {
  assert.equal(normalizePostTag('  春天  \t 散步  '), '春天-散步');
  assert.equal(normalizePostTag('  #Next.js  '), '#Next.js');
  assert.equal(normalizePostTag('  '), '');
});

test('selected tags appear first without changing the post order or duplicating history', () => {
  const current = ['weekly', 'Jot'];
  const choices = postTagChoices(current, ['jot', 'TRANS', 'weekly', 'trans'], '');
  assert.deepEqual(choices, [
    { name: 'Jot', selected: true },
    { name: 'weekly', selected: true },
    { name: 'TRANS', selected: false },
  ]);
  assert.deepEqual(current, ['weekly', 'Jot']);
});

test('search reuses exact names and offers creation after partial matches', () => {
  const history = ['Photo-Walk', '旅行'];
  assert.deepEqual(postTagChoices([], history, ' photo  walk '), [
    { name: 'Photo-Walk', selected: false },
  ]);
  assert.deepEqual(postTagChoices([], history, '旅'), [
    { name: '旅行', selected: false },
    { name: '旅', selected: false, create: true },
  ]);
  assert.deepEqual(postTagChoices([], [], '    '), []);
  assert.deepEqual(postTagChoices([], [], '  新 标签 '), [
    { name: '新-标签', selected: false, create: true },
  ]);
});

test('typing or pasting a batch keeps existing spelling, order and unique names', () => {
  assert.deepEqual(
    addPostTags(['Jot'], ['weekly', 'JOT'], ' WEEKLY, ,jot，春天  散步,Daily, DAILY,'),
    ['Jot', 'weekly', '春天-散步', 'Daily'],
  );
  assert.deepEqual(addPostTags(['weekly'], [], ' , ， '), ['weekly']);
  assert.deepEqual(addPostTags([], [], ' , ， '), []);
});

test('empty separators and repeated names leave existing tags untouched', () => {
  const value = ['Photo Walk', 'Jot', 'jot'];
  assert.equal(addPostTags(value, [], '， , '), value);
  assert.equal(addPostTags(value, [], 'photo-walk, JOT'), value);
  assert.deepEqual(addPostTags(value, ['Weekly'], 'weekly, JOT'), [...value, 'Weekly']);
});
