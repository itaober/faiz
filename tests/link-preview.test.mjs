import assert from 'node:assert/strict';
import test from 'node:test';

import {
  capRead,
  cleanText,
  getLinkPreview,
  isBlockedLinkAddress,
  parseLinkPreviewHtml,
} from '../lib/server/link-preview.ts';
import { signLinkIconUrl, verifyLinkIconSignature } from '../lib/server/link-preview-signature.ts';

test('keeps public IPv4 separate from IPv4-mapped IPv6 blocking', () => {
  assert.equal(isBlockedLinkAddress('8.8.8.8', 4), false);
  assert.equal(isBlockedLinkAddress('127.0.0.1', 4), true);
  assert.equal(isBlockedLinkAddress('::ffff:8.8.8.8', 6), true);
  assert.equal(isBlockedLinkAddress('64:ff9b::7f00:1', 6), true);
  assert.equal(isBlockedLinkAddress('64:ff9b:1::7f00:1', 6), true);
  assert.equal(isBlockedLinkAddress('2002:7f00:1::', 6), true);
  assert.equal(isBlockedLinkAddress('2001:0:4136:e378:8000:63bf:3fff:fdd2', 6), true);
});

test('signs only the exact favicon URL', () => {
  const previousSecret = process.env.LINK_PREVIEW_SIGNING_SECRET;
  process.env.LINK_PREVIEW_SIGNING_SECRET = 'test-link-preview-secret';

  try {
    const url = 'https://example.com/favicon.ico';
    const signature = signLinkIconUrl(url);
    assert.ok(signature);
    assert.equal(verifyLinkIconSignature(url, signature), true);
    assert.equal(verifyLinkIconSignature('https://example.com/other.png', signature), false);
    assert.equal(verifyLinkIconSignature(url, `${signature}x`), false);
    assert.equal(verifyLinkIconSignature(url, '你'.repeat(43)), false);
  } finally {
    if (previousSecret === undefined) {
      delete process.env.LINK_PREVIEW_SIGNING_SECRET;
    } else {
      process.env.LINK_PREVIEW_SIGNING_SECRET = previousSecret;
    }
  }
});

test('rejects direct private-network preview targets', async () => {
  await assert.rejects(
    getLinkPreview('http://127.0.0.1/'),
    /Private network links are not allowed/,
  );
  await assert.rejects(
    getLinkPreview('http://[::ffff:127.0.0.1]/'),
    /Private network links are not allowed/,
  );
});

test('rejects invalid preview URLs before any request is made', async () => {
  await assert.rejects(getLinkPreview('ftp://example.com/'), /Unsupported link protocol/);
  await assert.rejects(
    getLinkPreview('http://user:pass@example.com/'),
    /Link credentials are not allowed/,
  );
  await assert.rejects(
    getLinkPreview('http://example.com:8080/'),
    /Non-standard link ports are not allowed/,
  );
  await assert.rejects(getLinkPreview('http://staging.localhost/'), /Local links are not allowed/);
});

test('caps oversized HTML instead of refusing it, but still refuses oversized icons', () => {
  const max = 100;

  // Under budget: keep everything, keep reading.
  assert.deepEqual(capRead(0, 40, max, true), { keep: 40, done: false });
  assert.deepEqual(capRead(60, 40, max, true), { keep: 40, done: false });

  // Over budget with truncation (HTML): keep what fits, stop. A page that
  // inlines a hydration payload runs past the cap long after </head>.
  assert.deepEqual(capRead(0, 291_429, max, true), { keep: 100, done: true });
  assert.deepEqual(capRead(90, 40, max, true), { keep: 10, done: true });

  // Over budget without truncation (icons): reject — half an image is corrupt.
  assert.equal(capRead(0, 291_429, max, false), undefined);
  assert.equal(capRead(90, 40, max, false), undefined);

  // Exactly at the cap is not over it.
  assert.deepEqual(capRead(60, 40, max, false), { keep: 40, done: false });
});

// Anyone can point the preview at a page they control, so markup that never closes must not
// make the parser rescan the rest of the page from every opening.
test('hostile pages parse in linear time', () => {
  const url = new URL('https://example.com/');
  const pages = [
    '<meta '.repeat(15_000),
    '<link '.repeat(15_000),
    '<title>'.repeat(15_000),
    `<title>${'<'.repeat(40_000)}</title>`,
    `<meta property="og:title" content="${'<'.repeat(40_000)}">`,
  ];
  for (const html of pages) {
    const started = performance.now();
    parseLinkPreviewHtml(html, url);
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 250, `${html.slice(0, 20)}… took ${elapsed.toFixed(0)}ms`);
  }
});

test('parses the same metadata as before from ordinary pages', () => {
  process.env.LINK_PREVIEW_SIGNING_SECRET ??= 'test-link-preview-secret';
  const html = `<!doctype html><html><head>
    <TITLE data-x="1">Fallback &amp; <b>title</b></TITLE>
    <meta name="description" content="First">
    <meta name="description" content="Second">
    <META PROPERTY="og:title" CONTENT="OG &lt;b&gt;title&lt;/b&gt;">
    <meta property="og:site_name" content='Site'>
    <metadata name="og:description" content="not a meta tag">
    <link rel="stylesheet" href="/a.css"><link rel="icon" type="image/svg+xml" href="/i.svg">
    <link rel="shortcut icon" href="/favicon.png">
  </head></html>`;
  const data = parseLinkPreviewHtml(html, new URL('https://www.example.com/post'));
  assert.equal(data.title, 'OG title');
  assert.equal(data.description, 'First');
  assert.equal(data.siteName, 'Site');
  assert.equal(data.hostname, 'example.com');
  assert.match(data.iconUrl, /url=https%3A%2F%2Fwww\.example\.com%2Ffavicon\.png/);

  const titleOnly = parseLinkPreviewHtml(
    '<title>One</title><title>Two</title>',
    new URL('https://example.com/'),
  );
  assert.equal(titleOnly.title, 'One');
  const unclosed = parseLinkPreviewHtml('<title>Never closed', new URL('https://example.com/'));
  assert.equal(unclosed.title, 'example.com');
  assert.equal(cleanText('a <b>bold</b> < not a tag', 100), 'a bold < not a tag');
});
