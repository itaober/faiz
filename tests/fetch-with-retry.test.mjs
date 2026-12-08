import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchWithRetry } from '../lib/data/fetch-with-retry.ts';

const realFetch = globalThis.fetch;
const realWarn = console.warn;

const stubFetch = (t, handler) => {
  const calls = [];
  globalThis.fetch = (_url, init) => {
    calls.push(init);
    return handler(calls.length, init);
  };
  console.warn = () => {};
  t.after(() => {
    globalThis.fetch = realFetch;
    console.warn = realWarn;
  });
  return calls;
};

// Settles only when the request is aborted, like a connection that went quiet.
const hang = init =>
  new Promise((_, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal.reason));
  });

test('a stalled request times out and is retried instead of hanging', {
  timeout: 2000,
}, async t => {
  const calls = stubFetch(t, (attempt, init) =>
    attempt === 1 ? hang(init) : Promise.resolve(new Response('ok')),
  );

  const res = await fetchWithRetry(
    'https://r2.test/a',
    {},
    {
      retries: 1,
      initialDelay: 1,
      timeoutMs: 20,
    },
  );

  assert.equal(await res.text(), 'ok');
  assert.equal(calls.length, 2);
});

test('a stalled request with no retries left rejects with a timeout', {
  timeout: 2000,
}, async t => {
  stubFetch(t, (_, init) => hang(init));

  await assert.rejects(
    fetchWithRetry('https://r2.test/a?X-Amz-Signature=secret', {}, { retries: 0, timeoutMs: 20 }),
    error =>
      error.cause?.name === 'TimeoutError' &&
      error.message.includes('GET https://r2.test/a') &&
      !error.message.includes('secret'),
  );
});

test("the caller's own abort still cancels the request", { timeout: 2000 }, async t => {
  stubFetch(t, (_, init) => hang(init));
  const controller = new AbortController();
  const pending = fetchWithRetry(
    'https://r2.test/a',
    { signal: controller.signal },
    {
      retries: 0,
      timeoutMs: 1000,
    },
  );
  controller.abort(new Error('caller gave up'));
  await assert.rejects(pending, /caller gave up/);
});

test('an unparseable Retry-After falls back to the backoff instead of retrying at once', async t => {
  stubFetch(t, attempt =>
    Promise.resolve(
      attempt === 1
        ? new Response('busy', { status: 503, headers: { 'Retry-After': 'soon' } })
        : new Response('ok'),
    ),
  );

  const started = performance.now();
  await fetchWithRetry('https://r2.test/a', {}, { retries: 1, initialDelay: 60 });
  assert.ok(performance.now() - started >= 50, 'waited for the backoff');
});

test('a Retry-After date is honoured, capped at maxDelay', async t => {
  stubFetch(t, attempt =>
    Promise.resolve(
      attempt === 1
        ? new Response('busy', {
            status: 429,
            headers: { 'Retry-After': new Date(Date.now() + 60_000).toUTCString() },
          })
        : new Response('ok'),
    ),
  );

  const started = performance.now();
  await fetchWithRetry('https://r2.test/a', {}, { retries: 1, initialDelay: 1, maxDelay: 60 });
  assert.ok(performance.now() - started >= 50, 'waited until the cap');
});

test('the body of a response that is retried is released', async t => {
  let cancelled = false;
  stubFetch(t, attempt =>
    Promise.resolve(
      attempt === 1
        ? new Response(
            new ReadableStream({
              cancel() {
                cancelled = true;
              },
            }),
            { status: 500 },
          )
        : new Response('ok'),
    ),
  );

  await fetchWithRetry('https://r2.test/a', {}, { retries: 1, initialDelay: 1 });
  assert.equal(cancelled, true);
});
