import assert from 'node:assert/strict';
import test from 'node:test';

import { cachedResource } from '../lib/data/common.ts';
import { StorageError } from '../lib/errors.ts';

test('a failed read throws instead of rendering as a missing file', async () => {
  const outage = new StorageError(503, 'Failed to read posts/hello.mdx: 503');
  const getPost = cachedResource('post', async () => {
    throw outage;
  });

  await assert.rejects(
    getPost('hello'),
    error => error.message === '[content] post hello failed to load' && error.cause === outage,
  );
});

test('a missing file still reads as null', async () => {
  const getPost = cachedResource('post', async () => null);
  assert.equal(await getPost('gone'), null);
});
