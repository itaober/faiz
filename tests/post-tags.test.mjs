import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addPostTags,
  defaultPostTagChoice,
  normalizePostTag,
  postTagChoices,
  togglePostTag,
} from '../lib/post-tags.ts';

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

test('Enter creates a prefix of an already selected tag and never removes a selection', () => {
  const value = ['react-native'];
  const prefix = defaultPostTagChoice(postTagChoices(value, [], 'react'));
  assert.deepEqual(togglePostTag(value, prefix), ['react-native', 'react']);
  for (const query of ['', '  ', 'React-Native', 'react native']) {
    assert.equal(defaultPostTagChoice(postTagChoices(value, [], query)), undefined);
  }
});

test('Enter still prefers one unselected match and leaves multiple matches for navigation', () => {
  const history = ['Photo-Walk', 'Plog'];
  assert.equal(defaultPostTagChoice(postTagChoices([], history, 'pho'))?.name, 'Photo-Walk');
  assert.equal(defaultPostTagChoice(postTagChoices([], history, 'p')), undefined);
  assert.equal(defaultPostTagChoice(postTagChoices([], history, '散步'))?.name, '散步');
});

test('explicitly removing a tag clears all legacy spellings represented by that choice', () => {
  const value = ['React', 'react', 'Photo Walk', 'photo-walk', 'jot'];
  const [react] = postTagChoices(value, [], 'react');
  const [photo] = postTagChoices(value, [], 'photo');
  assert.deepEqual(togglePostTag(togglePostTag(value, react), photo), ['jot']);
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
