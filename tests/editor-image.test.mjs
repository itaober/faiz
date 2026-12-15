import assert from 'node:assert/strict';
import test from 'node:test';

import { buildAssetKey, coverImageId, photoKeys, photoLabels } from '../lib/utils/editor-image.ts';

test('a replaced cover never reuses a key, however long the name', () => {
  const name =
    'the-structure-of-scientific-revolutions-50th-anniversary-edition-revised-and-expanded';
  const keys = ['a1b2c3', 'z9y8x7'].map(uploadId =>
    buildAssetKey({ entityId: 'book', imageId: coverImageId(name, uploadId), scope: 'records' }),
  );
  assert.notEqual(keys[0], keys[1]);
  assert.match(keys[0], /_a1b2c3\.webp$/);
});

test('read and preview labels preserve alt when a caption is cleared and decode both fields once', () => {
  assert.deepEqual(photoLabels('Accessible description', ''), {
    alt: 'Accessible description',
    caption: '',
  });
  assert.deepEqual(photoLabels('Old caption'), { alt: 'Old caption', caption: 'Old caption' });
  assert.deepEqual(photoLabels(String.raw`alt\_`, String.raw`cap\_ slash\\end`), {
    alt: 'alt_',
    caption: 'cap_ slash\\end',
  });
});

test('duplicate gallery sources have distinct keys and reordering other sources keeps their keys', () => {
  const a = { src: 'same' };
  const b = { src: 'other' };
  const [first, second, other] = photoKeys([a, a, b]);
  assert.notEqual(first, second);
  assert.deepEqual(photoKeys([a, b, a]), [first, other, second]);
});
