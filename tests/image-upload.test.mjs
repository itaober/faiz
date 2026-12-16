import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { uploadImages } from '../components/editing/image-upload.ts';

function uploads(t) {
  const requests = [];
  const batches = [];
  const previous = globalThis.XMLHttpRequest;
  globalThis.XMLHttpRequest = class {
    upload = {};
    open(method, url) {
      assert.equal(method, 'PUT');
      this.url = url;
    }
    setRequestHeader() {}
    send(blob) {
      this.blob = blob;
      requests.push(this);
    }
    abort() {
      this.onabort();
    }
    respond(status = 200) {
      this.status = status;
      this.onload();
    }
  };
  t.after(() => {
    if (previous) globalThis.XMLHttpRequest = previous;
    else delete globalThis.XMLHttpRequest;
  });
  const sign = async images => {
    batches.push(images.map(image => image.key));
    return images.map(({ key }) => ({ key, uploadUrl: key, headers: {} }));
  };
  return { batches, requests, sign };
}

function image(n) {
  return { key: `posts/photo_${n}.webp`, blob: new Blob(['photo']) };
}

test('signs 16 images together and starts at most three uploads at a time', async t => {
  const { batches, requests, sign } = uploads(t);
  const images = Array.from({ length: 17 }, (_, index) => image(index));
  const beforeUpload = t.mock.fn();
  const progress = [];
  const task = uploadImages(
    {
      images: [...images, images[0], image('removed')],
      content: images.map(item => item.key).join('\n'),
      beforeUpload,
      onProgress: (done, total) => progress.push([done, total]),
    },
    sign,
  );
  let finished = 0;
  while (finished < images.length) {
    await setImmediate();
    const active = requests.slice(finished);
    assert.ok(active.length > 0 && active.length <= 3);
    for (const request of active) request.respond();
    finished += active.length;
  }
  await task;
  assert.equal(beforeUpload.mock.callCount(), 1);
  assert.deepEqual(
    batches.map(batch => batch.length),
    [16, 1],
  );
  assert.deepEqual(
    progress,
    Array.from({ length: 18 }, (_, index) => [index, 17]),
  );
});

test('only pending replacements run the check and a rejection stops signing', async t => {
  const saved = image(1);
  const replacement = image(1);
  const removed = image(2);
  const uploaded = new Map([[saved.key, saved.blob]]);
  const beforeUpload = t.mock.fn(async () => {
    throw new Error('Upload blocked');
  });
  const sign = t.mock.fn(async () => {
    throw new Error('Unexpected signing');
  });
  const input = { content: saved.key, uploaded, beforeUpload };
  await uploadImages({ ...input, images: [removed] }, sign);
  await uploadImages({ ...input, images: [replacement, saved] }, sign);
  assert.equal(beforeUpload.mock.callCount(), 0);

  await assert.rejects(
    uploadImages({ ...input, images: [saved, replacement] }, sign),
    /Upload blocked/,
  );
  assert.equal(beforeUpload.mock.callCount(), 1);
  assert.equal(sign.mock.callCount(), 0);
  assert.equal(uploaded.get(saved.key), saved.blob);
});

test('permanent failure drains active uploads and a retry reuses only matching blobs', async t => {
  const { batches, requests, sign } = uploads(t);
  const images = Array.from({ length: 4 }, (_, index) => image(index));
  const uploaded = new Map();
  const first = uploadImages({ images, uploaded }, sign);
  let reported = false;
  const failure = assert.rejects(first, /403/).then(() => {
    reported = true;
  });
  await setImmediate();
  requests[0].respond(403);
  await setImmediate();
  assert.equal(reported, false);
  requests[1].respond();
  requests[2].respond();
  await failure;
  assert.equal(requests.length, 3);

  const changed = image(2);
  const next = uploadImages({ images: [images[0], images[1], changed, images[3]], uploaded }, sign);
  await setImmediate();
  assert.deepEqual(batches[1], [images[0].key, changed.key, images[3].key]);
  assert.equal(requests[4].blob, changed.blob);
  for (const request of requests.slice(3)) request.respond();
  await next;
  assert.equal(uploaded.size, 4);
});

test('retrying a post save signs nothing when the remaining photos already uploaded', async t => {
  const { batches, requests, sign } = uploads(t);
  const images = [image(1), image(2)];
  const uploaded = new Map();
  const first = uploadImages({ images, uploaded }, sign);
  await setImmediate();
  for (const request of requests) request.respond();
  await first;

  const progress = [];
  await uploadImages(
    { images, uploaded, content: images[1].key, onProgress: (...counts) => progress.push(counts) },
    sign,
  );
  assert.deepEqual(progress, [[1, 1]]);
  assert.equal(batches.length, 1);
  assert.equal(requests.length, 2);
});

test('progressing uploads continue past 60 seconds; a stall and 503 retry within the limit', async t => {
  const { requests, sign } = uploads(t);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const task = uploadImages({ images: [image(1)] }, sign);
  const failed = assert.rejects(task, /503/);
  await setImmediate();
  for (let n = 1; n <= 3; n++) {
    t.mock.timers.tick(50_000);
    requests[0].upload.onprogress({ loaded: n });
  }
  assert.equal(requests.length, 1);
  t.mock.timers.tick(60_000);
  await setImmediate();
  t.mock.timers.tick(500);
  await setImmediate();
  requests[1].respond(503);
  await setImmediate();
  t.mock.timers.tick(1000);
  await setImmediate();
  requests[2].respond(503);
  await failed;
  assert.equal(requests.length, 3);
});

test('rejects an invalid signing response before starting any PUT', async t => {
  const { requests, sign } = uploads(t);
  await assert.rejects(
    uploadImages({ images: [image(1), image(2)] }, async items => (await sign(items)).reverse()),
    /unexpected image key/,
  );
  assert.equal(requests.length, 0);
});

test('refreshes an expiring signature before a queued upload starts', async t => {
  const { batches, requests, sign } = uploads(t);
  t.mock.timers.enable({ apis: ['Date'] });
  const images = Array.from({ length: 4 }, (_, i) => image(i));
  const task = uploadImages({ images }, sign);
  await setImmediate();
  t.mock.timers.tick(600_000);
  for (const request of requests) request.respond();
  await setImmediate();
  assert.deepEqual(batches[1], [images[3].key]);
  requests[3].respond();
  await task;
});
