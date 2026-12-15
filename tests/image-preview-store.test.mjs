import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import test from 'node:test';

import {
  registerImagePreview,
  releaseImagePreviews,
  resolveEditorImageSrc,
  resolveEditorThumbnailSrc,
} from '../components/editing/tiptap/image-preview-store.ts';

test('a released preview is revoked and the key falls back to the asset URL', () => {
  const key = 'posts/hello/a.webp';
  const previewSrc = URL.createObjectURL(new Blob(['x']));
  registerImagePreview(key, previewSrc);
  assert.equal(resolveEditorImageSrc(key), previewSrc);
  assert.equal(resolveEditorThumbnailSrc(key), previewSrc);

  releaseImagePreviews([key]);

  assert.notEqual(resolveEditorImageSrc(key), previewSrc);
  assert.equal(resolveObjectURL(previewSrc), undefined);
});

test('thumbnails leave external and already resized URLs alone', () => {
  for (const src of [
    'https://images.example/photo.webp',
    'https://assets.example/cdn-cgi/image/width=128/posts/photo.webp',
    '/images/local.webp',
  ]) {
    assert.equal(resolveEditorThumbnailSrc(src), src);
  }
});

test('releasing only touches the keys it is given', () => {
  const kept = URL.createObjectURL(new Blob(['y']));
  registerImagePreview('posts/hello/b.webp', kept);

  releaseImagePreviews(['posts/hello/missing.webp']);

  assert.equal(resolveEditorImageSrc('posts/hello/b.webp'), kept);
  assert.notEqual(resolveObjectURL(kept), undefined);
});
