import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { before, beforeEach } from 'node:test';

import { CONTENT_KEYS } from '../lib/content-keys.ts';
import { postAliasTarget } from '../lib/data/post-rename.ts';
import { StorageError } from '../lib/errors.ts';

const source = CONTENT_KEYS.post('before');
const target = CONTENT_KEYS.post('after');
const index = CONTENT_KEYS.postsIndex;
const files = new Map();
const paths = new Set();
let fault;
let revision = 0;
let indexReads = 0;

export const headers = async () => new Headers();
export const requireEditSession = async () => null;
export const revalidatePath = path => paths.add(path);
export const listContent = async () => [];
export const resolveAssetSrc = src => src;
export const readContent = async key => files.get(key)?.text ?? null;
export const readContentForUpdate = async key => files.get(key) ?? null;
export const readContentJson = async key => {
  if (key === index) indexReads++;
  return JSON.parse(await readContent(key));
};
export const readContentJsonForUpdate = async key => {
  const file = files.get(key);
  return file ? { data: JSON.parse(file.text), revision: file.revision } : null;
};
export const deleteContent = async key => files.delete(key);
export const writeContentJson = (key, data, expected) =>
  writeContent(key, JSON.stringify(data), expected);

export async function writeContent(key, text, expected) {
  const finalizing = key !== index && text && !text.includes('renamedFrom:');
  if ((fault === 'marker' && finalizing) || (fault === 'retirement' && key === source && !text))
    throw new StorageError(503, 'Interrupted cleanup');
  if (fault === 'concurrent edit' && finalizing)
    files.set(key, { text: text.replace('Updated', 'Later'), revision: String(++revision) });
  if ((files.get(key)?.revision ?? null) !== expected) throw new StorageError(412, 'Conflict');
  const file = { text, revision: String(++revision) };
  files.set(key, file);
  if (fault === 'index response' && key === index) throw new StorageError(503, 'Lost response');
  return { revision: file.revision };
}

let actions;
let editor;
let mdx;
let data;
let feed;
let search;
before(async () => {
  const lib = new URL('../lib/', import.meta.url);
  const feedRoute = new URL('../app/feed.xml/route.ts', import.meta.url);
  const stubs = new Set([
    'next/cache',
    'next/headers',
    '@/lib/assets',
    '@/lib/server/edit-session',
    '@/lib/storage/r2',
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL?.startsWith(lib.href) && context.parentURL !== feedRoute.href)
        return next(specifier, context);
      if (stubs.has(specifier)) return { url: import.meta.url, shortCircuit: true };
      const alias = /^@\/lib\/([a-z-]+(?:\/[a-z-]+)*)$/.exec(specifier);
      if (alias) return next(new URL(`${alias[1]}.ts`, lib).href, context);
      if (/^\.\/[a-z-]+$/.test(specifier)) return next(`${specifier}.ts`, context);
      if (specifier.startsWith('dayjs/plugin/')) return next(`${specifier}.js`, context);
      return next(specifier, context);
    },
  });
  try {
    actions = await import('../lib/actions/edit-post.ts');
    editor = await import('../lib/actions/load-editable-content.ts');
    mdx = await import('../lib/data/mdx.ts');
    data = await import('../lib/data/data.ts');
    feed = await import(feedRoute);
    search = await import('../lib/search/build-search-index.ts');
  } finally {
    hooks.deregister();
  }
});

const original = { slug: 'before', title: 'Post', tags: [], content: 'Original' };
let rename;
beforeEach(async t => {
  t.mock.method(console, 'error', () => {});
  files.clear();
  files.set(CONTENT_KEYS.site, {
    text: JSON.stringify({ name: 'Test', site: 'https://example.test' }),
  });
  fault = undefined;
  const created = await actions.createPostAction(original);
  assert.ok(created.success);
  rename = {
    ...original,
    slug: 'after',
    originalSlug: 'before',
    revision: created.data.revision,
    content: 'Updated',
  };
  paths.clear();
});

async function interrupt(stage) {
  fault = stage;
  const failed = await actions.updatePostAction(rename);
  assert.equal(failed.code, 'RATE_LIMIT');
  fault = undefined;
}

for (const stage of ['index response', 'marker', 'retirement']) {
  test(`interruption at ${stage} hides the old address and retry finishes the move`, async () => {
    await interrupt(stage);
    assert.ok(paths.has('/posts/before') && paths.has('/posts/after'));
    assert.ok(files.get(source).text.includes('Original'));
    assert.equal(postAliasTarget(await data.getPostIndexInfo(), 'before'), 'after');
    assert.equal(await mdx.getPostMDX('before'), null);
    const old = await editor.loadEditableContentAction({ kind: 'post', slug: 'before' });
    assert.equal(old.code, 'NOT_FOUND');
    assert.equal((await mdx.getPostMDX('after')).content.trim(), 'Updated');
    assert.equal((await data.getPostListInfo())[0].aliases, undefined);

    paths.clear();
    const retry = await actions.updatePostAction(rename);
    assert.ok(retry.success);
    assert.ok(paths.has('/posts/before') && paths.has('/posts/after'));
    assert.equal(files.get(source).text, '');
    assert.ok(!files.get(target).text.includes('renamedFrom:'));
    assert.equal(retry.data.revision, files.get(target).revision);
    assert.deepEqual(await actions.updatePostAction(rename), retry);
  });
}

async function assertPublication(slug, content, published) {
  const post = await mdx.getPostMDX(slug);
  const edit = await editor.loadEditableContentAction({ kind: 'post', slug });
  const reads = indexReads;
  const rss = await (await feed.GET()).text();
  const docs = JSON.stringify(await search.buildSearchDocs());
  assert.equal(indexReads, reads + 2);
  assert.doesNotMatch(rss + docs, /aliases|revision|renamedFrom/);
  assert.deepEqual(
    {
      page: post?.content.trim() === content,
      editor: edit.data?.content.trim() === content,
      feed: rss.includes(content),
      search: docs.includes(content),
    },
    { page: published, editor: published, feed: published, search: published },
  );
}

test('a stale index cannot publish a staged return to a previous address', async () => {
  const stale = files.get(index);
  const moved = await actions.updatePostAction(rename);
  rename = {
    ...original,
    originalSlug: 'after',
    revision: moved.data.revision,
    content: 'Returning',
  };
  await interrupt('marker');
  const current = files.get(index);
  files.set(index, stale);
  await assertPublication('before', 'Returning', false);
  files.set(index, current);
  await assertPublication('before', 'Returning', true);
});

for (const field of ['slug', 'revision']) {
  test(`a staged move requires the source ${field} in the destination's index entry`, async () => {
    await interrupt('marker');
    const [post] = await data.getPostIndexInfo();
    post.aliases[0][field] = 'different';
    await writeContentJson(index, [post], files.get(index).revision);
    await assertPublication('after', 'Updated', false);
  });
}

test('cleanup cannot overwrite a concurrent edit or retire the source after a conflict', async () => {
  await interrupt('marker');
  fault = 'concurrent edit';
  assert.equal((await actions.updatePostAction(rename)).code, 'CONFLICT');
  assert.equal((await mdx.getPostMDX('after')).content.trim(), 'Later');
  assert.ok(files.get(source).text.includes('Original'));
  fault = undefined;
  assert.equal((await actions.updatePostAction(rename)).code, 'CONFLICT');
});

test('cleanup leaves a changed source intact', async () => {
  await interrupt('retirement');
  const changed = files.get(source).text.replace('Original', 'Later');
  await writeContent(source, changed, rename.revision);
  assert.equal((await actions.updatePostAction(rename)).code, 'CONFLICT');
  assert.equal(files.get(source).text, changed);
});

test('an older alias cannot finish a different move with identical content', async () => {
  const previous = rename;
  const first = await actions.updatePostAction({ ...rename, slug: 'middle' });
  rename = { ...rename, originalSlug: 'middle', revision: first.data.revision };
  await interrupt('marker');
  assert.equal((await actions.updatePostAction(previous)).code, 'CONFLICT');
  assert.ok(files.get(target).text.includes('renamedFrom:'));
  assert.ok((await actions.updatePostAction(rename)).success);
});

test('moving back to an alias protects the restored article from a stale retry', async () => {
  await interrupt('retirement');
  const restored = await actions.updatePostAction({
    ...original,
    content: 'Restored',
    originalSlug: 'after',
    revision: files.get(target).revision,
  });
  assert.ok(restored.success);
  assert.equal((await actions.updatePostAction(rename)).code, 'CONFLICT');
  assert.equal((await mdx.getPostMDX('before')).content.trim(), 'Restored');
  assert.equal(postAliasTarget(await data.getPostIndexInfo(), 'after'), 'before');
});

test('unlisted legacy files remain readable but staged addresses stay private', async () => {
  await interrupt('marker');
  files.delete(index);
  assert.equal((await mdx.getPostMDX('before')).content.trim(), 'Original');
  assert.equal(await mdx.getPostMDX('after'), null);
  const self = { slug: 'before', aliases: [{ slug: 'before', revision: 'old' }] };
  assert.equal(postAliasTarget([self], 'before'), undefined);
});
