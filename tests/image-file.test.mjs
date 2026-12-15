import assert from 'node:assert/strict';
import test from 'node:test';

import { IMAGE_FILE_ACCEPT, isHeifImage, isSupportedImageFile } from '../lib/constants/image.ts';

test('HEIF file pickers and validation agree for both MIME types and file extensions', () => {
  const accept = IMAGE_FILE_ACCEPT.split(',');
  for (const [type, name] of [
    ['image/heic', 'no-extension'],
    ['image/heif', 'photo.bin'],
    ['', 'portrait.HEIC'],
    ['application/octet-stream', 'landscape.HeIf'],
  ]) {
    const file = new File([], name, { type });
    assert.ok(
      accept.includes(type) || accept.includes(name.slice(name.lastIndexOf('.')).toLowerCase()),
    );
    assert.ok(isHeifImage(file));
    assert.ok(isSupportedImageFile(file));
  }
});

test('the extension fallback is limited to untyped HEIF files', () => {
  for (const [name, type] of [
    ['photo.heic.txt', ''],
    ['photo.heic', 'text/plain'],
    ['other.png', ''],
  ]) {
    assert.equal(isSupportedImageFile(new File([], name, { type })), false);
  }
  const jpeg = new File([], 'photo.heic', { type: 'image/jpeg' });
  assert.ok(isSupportedImageFile(jpeg));
  assert.equal(isHeifImage(jpeg), false);
});
