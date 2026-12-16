'use server';

import matter from 'gray-matter';
import { revalidatePath } from 'next/cache';

import { CONTENT_KEYS } from '@/lib/content-keys';
import { type PostIndex, PostIndexSchema, type PostMeta, PostMetaSchema } from '@/lib/data/data';
import {
  canonicalPostAt,
  ownsPostSlug,
  type PostAlias,
  renamedAliases,
} from '@/lib/data/post-rename';
import {
  removePost,
  replacePost,
  sortPosts,
  upsertPost,
  withCreatedDate,
} from '@/lib/data/posts-index';
import dayjs, { formatTime } from '@/lib/dayjs';
import { StorageError } from '@/lib/errors';
import { isStoredPostSlug, isValidPostSlug, POST_SLUG_TAKEN_MESSAGE } from '@/lib/post-slug';
import { normalizePostTag } from '@/lib/post-tags';
import { requireEditSession } from '@/lib/server/edit-session';
import { normalizeOptionalString, serializeMdx, writeMdx } from '@/lib/server/mdx-write';
import {
  deleteContent,
  readContentForUpdate,
  readContentJsonForUpdate,
  writeContent,
  writeContentJson,
} from '@/lib/storage/r2';
import {
  type ActionError,
  type ActionResult,
  createActionError,
  notFoundError,
  validationError,
} from '@/lib/types/action-result';

interface IPostPayload {
  title: string;
  slug: string;
  tags: string[];
  pinned?: boolean;
  /** Day picked in the editor, `YYYY-MM-DD`. */
  createdDate?: string;
  content: string;
}

type ICreatePostInput = IPostPayload;

interface IUpdatePostInput extends IPostPayload {
  originalSlug: string;
  /** Revision the editor loaded, so a concurrent edit is rejected instead of overwritten. */
  revision?: string;
}

/** A save also returns the revision it produced, so the open editor can save again. */
export interface IPostSaveResult {
  post: PostMeta;
  revision: string;
}

interface IDeletePostInput {
  slug: string;
}

type IndexSnapshot = { posts: PostIndex; revision: string | null };

const normalizeTags = (tags: unknown) =>
  Array.from(
    new Set(
      (Array.isArray(tags) ? tags : [])
        .filter((tag): tag is string => typeof tag === 'string')
        .map(normalizePostTag)
        .filter(Boolean),
    ),
  );

const validatePostPayload = (input: IPostPayload, originalSlug?: string): ActionError | null => {
  if (!normalizeOptionalString(input.title)) {
    return validationError('Title is required');
  }

  if (!isValidPostSlug(input.slug, originalSlug)) {
    return validationError('Invalid post address');
  }

  if (!normalizeOptionalString(input.content)) {
    return validationError('Content is required');
  }

  if (
    input.createdDate &&
    (typeof input.createdDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.createdDate) ||
      dayjs(input.createdDate).format('YYYY-MM-DD') !== input.createdDate)
  ) {
    return validationError('Invalid date');
  }

  if (input.tags !== undefined && !Array.isArray(input.tags)) {
    return validationError('Invalid tags');
  }

  return null;
};

/**
 * Reads the index with the revision it came from.
 *
 * A read failure propagates instead of being swallowed into an empty list:
 * treating "storage is down" as "there are no posts" combined with a blind
 * overwrite would replace the whole index with a single entry.
 */
const readPostList = async (): Promise<IndexSnapshot> => {
  const file = await readContentJsonForUpdate<unknown>(CONTENT_KEYS.postsIndex);
  return { posts: PostIndexSchema.parse(file?.data ?? []), revision: file?.revision ?? null };
};

/**
 * Applies one change to the index under an if-unchanged write.
 *
 * On a conflict the index moved between the read and the write, so re-read and replay
 * the mutation against the new list. Each mutation is a single add, replace or
 * remove keyed by slug, so replaying is safe; a second conflict gives up and
 * surfaces CONFLICT.
 */
const savePostsIndex = async (
  snapshot: IndexSnapshot,
  mutate: (posts: PostIndex, replayed: boolean) => PostIndex | Promise<PostIndex>,
) => {
  for (let attempt = 0; ; attempt++) {
    const { posts, revision } = attempt === 0 ? snapshot : await readPostList();
    const next = await mutate(posts, attempt > 0);
    if (next === posts) return;
    try {
      await writeContentJson(CONTENT_KEYS.postsIndex, sortPosts(next), revision);
      return;
    } catch (error) {
      const isConflict = error instanceof StorageError && error.status === 412;
      if (!isConflict || attempt > 0) {
        throw error;
      }
    }
  }
};

const conflict = (): never => {
  throw new StorageError(412, 'Post address or revision changed');
};
const readPostFile = (slug: string) => readContentForUpdate(CONTENT_KEYS.post(slug));

// R2 can conditionally replace an object. An empty post reads as missing and can be claimed again.
async function retireAddress(slug: string, revision: string) {
  try {
    await writeContent(CONTENT_KEYS.post(slug), '', revision);
  } catch (error) {
    if (!(error instanceof StorageError && error.status === 412)) throw error;
    if ((await readPostFile(slug))?.text) throw error;
  }
}

const revalidatePosts = (...slugs: string[]) => {
  revalidatePath('/posts');
  for (const slug of new Set(slugs)) revalidatePath(`/posts/${encodeURIComponent(slug)}`);
  revalidatePath('/feed.xml');
  revalidatePath('/sitemap.xml');
};

// A retry can reuse its own orphan after a failed index write, never overwrite another claimant.
async function writeNewAddress(
  post: PostMeta,
  input: IPostPayload,
  from?: PostAlias,
  previousAliasRevision?: string,
) {
  const key = CONTENT_KEYS.post(post.slug);
  const file = await readPostFile(post.slug);
  if (file && (!file.text || file.revision === previousAliasRevision)) {
    return writeMdx(key, { ...post, renamedFrom: from }, input.content, file.revision);
  }
  if (file) {
    const existing = matter(file.text).data;
    if (
      existing.renamedFrom?.slug !== from?.slug ||
      existing.renamedFrom?.revision !== from?.revision
    )
      return conflict();
    const previous = PostMetaSchema.parse(existing);
    post.updatedTime = previous.updatedTime;
    if (!from) post.createdTime = withCreatedDate(previous.createdTime, input.createdDate);
  }
  const raw = await serializeMdx(from ? { ...post, renamedFrom: from } : post, input.content);
  if (!file) return writeContent(key, raw, null, 'text/markdown; charset=utf-8');
  if (file.text !== raw) return conflict();
  return { revision: file.revision };
}

async function confirmSavedPost(
  input: IPostPayload,
  owner: PostMeta,
  from?: PostAlias,
): Promise<ActionResult<IPostSaveResult>> {
  const file = await readPostFile(owner.slug);
  if (!file?.text) return conflict();
  const post = PostMetaSchema.parse(owner);
  const { renamedFrom } = matter(file.text).data;
  const expected = await serializeMdx(
    {
      ...post,
      title: normalizeOptionalString(input.title),
      tags: normalizeTags(input.tags),
      pinned: input.pinned === true || undefined,
      createdTime: withCreatedDate(post.createdTime, input.createdDate),
      renamedFrom: renamedFrom && (from ?? renamedFrom),
    },
    input.content,
  );
  if (file.text !== expected) return from ? conflict() : validationError(POST_SLUG_TAKEN_MESSAGE);
  const { revision } =
    from && renamedFrom
      ? await writeMdx(CONTENT_KEYS.post(post.slug), post, input.content, file.revision)
      : file;
  return { success: true, data: { post, revision } };
}

export async function createPostAction(
  input: ICreatePostInput,
): Promise<ActionResult<IPostSaveResult>> {
  const denied = await requireEditSession();
  if (denied) {
    return denied;
  }

  const invalid = validatePostPayload(input);
  if (invalid) {
    return invalid;
  }

  const slug = input.slug;
  let stage = 'read index';
  try {
    const index = await readPostList();
    const owner = index.posts.find(post => ownsPostSlug(post, slug));
    if (owner?.slug === slug) return await confirmSavedPost(input, owner);
    if (owner) return validationError(POST_SLUG_TAKEN_MESSAGE);

    const now = formatTime();
    const post: PostMeta = {
      slug,
      title: normalizeOptionalString(input.title),
      createdTime: withCreatedDate(now, input.createdDate),
      updatedTime: now,
      tags: normalizeTags(input.tags),
      pinned: input.pinned === true || undefined,
    };

    stage = 'publish post';
    const written = await publishNewAddress(index, post, input);
    return { success: true, data: { post, revision: written.revision } };
  } catch (error) {
    console.error('[posts] create failed', { slug, stage, error });
    return createActionError(error, 'Failed to create post');
  }
}

async function recoverRenamedPost(
  posts: PostIndex,
  input: IUpdatePostInput,
): Promise<ActionResult<IPostSaveResult>> {
  const owner = canonicalPostAt(posts, input.slug);
  const old = owner?.aliases?.find(alias => alias.slug === input.originalSlug);
  if (!owner || !old || old.revision !== input.revision) return notFoundError('Post not found');
  try {
    const confirmed = await confirmSavedPost(input, owner, old);
    if (confirmed.success) await retireAddress(old.slug, old.revision);
    return confirmed;
  } finally {
    revalidatePosts(owner.slug, ...(owner.aliases ?? []).map(alias => alias.slug));
  }
}

async function publishNewAddress(
  index: IndexSnapshot,
  post: PostMeta,
  input: IPostPayload,
  origin?: { post: PostIndex[number]; revision: string },
) {
  const from = origin && { slug: origin.post.slug, revision: origin.revision };
  if (from && (await readPostFile(from.slug))?.revision !== from.revision) return conflict();
  const aliases = origin?.post.aliases ?? [];
  const written = await writeNewAddress(
    post,
    input,
    from,
    aliases.find(alias => alias.slug === post.slug)?.revision,
  );
  try {
    await savePostsIndex(index, async current => {
      const source = current.find(item => item.slug === from?.slug);
      if (current.some(item => item !== source && ownsPostSlug(item, post.slug))) return conflict();
      if (!from) return upsertPost(current, post);
      if (!source) return conflict();
      const [oldFile, newFile] = await Promise.all([
        readPostFile(from.slug),
        readPostFile(post.slug),
      ]);
      if (oldFile?.revision !== from.revision || newFile?.revision !== written.revision)
        return conflict();
      return replacePost(current, from.slug, {
        ...post,
        aliases: renamedAliases(source, post.slug, from.revision),
      });
    });
  } catch (error) {
    const { posts } = await readPostList();
    if (!posts.some(item => item.slug === post.slug)) {
      await retireAddress(post.slug, written.revision);
    }
    throw error;
  } finally {
    revalidatePosts(post.slug, ...(from ? [from.slug, ...aliases.map(alias => alias.slug)] : []));
  }
  if (!from) return written;
  const published = await writeMdx(
    CONTENT_KEYS.post(post.slug),
    post,
    input.content,
    written.revision,
  );
  await retireAddress(from.slug, from.revision);
  return published;
}

async function readMatchingEdit(post: PostMeta, content: string): Promise<IPostSaveResult> {
  const file = await readPostFile(post.slug);
  if (!file?.text) return conflict();
  // Rebuild the original write with its timestamp; every other field and the body must match.
  const { updatedTime } = matter(file.text).data;
  if (typeof updatedTime !== 'string') return conflict();
  const saved = { ...post, updatedTime };
  if (file.text !== (await serializeMdx(saved, content))) return conflict();
  return { post: saved, revision: file.revision };
}

async function savePostEdit(
  index: IndexSnapshot,
  post: PostMeta,
  content: string,
  revision: string,
) {
  let recovery: IndexSnapshot | undefined;
  let saved: IPostSaveResult;
  try {
    const written = await writeMdx(CONTENT_KEYS.post(post.slug), post, content, revision);
    saved = { post, revision: written.revision };
  } catch (error) {
    if (!(error instanceof StorageError && error.status === 412)) throw error;
    recovery = await readPostList();
    saved = await readMatchingEdit(post, content);
  }

  await savePostsIndex(recovery ?? index, async (current, replayed) => {
    const owner = canonicalPostAt(current, post.slug);
    if (!owner || (replayed && (await readPostFile(post.slug))?.revision !== saved.revision))
      return conflict();
    if (recovery || replayed) {
      const metadata = (item: PostMeta) => JSON.stringify(PostMetaSchema.parse(item));
      if (metadata(owner) === metadata(saved.post)) return current;
    }
    return replacePost(current, post.slug, { ...owner, ...saved.post });
  });
  return saved;
}

export async function updatePostAction(
  input: IUpdatePostInput,
): Promise<ActionResult<IPostSaveResult>> {
  const denied = await requireEditSession();
  if (denied) {
    return denied;
  }

  const invalid = validatePostPayload(input, input.originalSlug);
  if (invalid) {
    return invalid;
  }

  const slug = input.slug;
  const originalSlug = input.originalSlug;
  if (!isStoredPostSlug(originalSlug) || typeof input.revision !== 'string' || !input.revision)
    return validationError('Invalid original address or revision');
  let stage = 'read index';
  try {
    const index = await readPostList();
    const existingPost = index.posts.find(post => post.slug === originalSlug);

    if (!existingPost) return await recoverRenamedPost(index.posts, input);
    if (index.posts.some(item => item !== existingPost && ownsPostSlug(item, slug))) {
      return validationError(POST_SLUG_TAKEN_MESSAGE);
    }

    const post: PostMeta = {
      slug,
      title: normalizeOptionalString(input.title),
      createdTime: withCreatedDate(existingPost.createdTime, input.createdDate),
      updatedTime: formatTime(),
      tags: normalizeTags(input.tags),
      pinned: input.pinned === true || undefined,
    };

    if (slug !== originalSlug) {
      stage = 'rename post';
      const written = await publishNewAddress(index, post, input, {
        post: existingPost,
        revision: input.revision,
      });
      return { success: true, data: { post, revision: written.revision } };
    }
    stage = 'save post edit';
    const saved = await savePostEdit(index, post, input.content, input.revision);
    revalidatePosts(slug);
    return { success: true, data: saved };
  } catch (error) {
    console.error('[posts] update failed', { slug, originalSlug, stage, error });
    return createActionError(error, 'Failed to update post');
  }
}

export async function deletePostAction(input: IDeletePostInput): Promise<ActionResult> {
  const denied = await requireEditSession();
  if (denied) {
    return denied;
  }

  const slug = input.slug;
  if (!isStoredPostSlug(slug)) {
    return validationError('Invalid post address');
  }
  let stage = 'read index';
  try {
    const index = await readPostList();
    const post = index.posts.find(post => post.slug === slug);
    if (!post) {
      return notFoundError('Post not found');
    }

    stage = 'delete post';
    await deleteContent(CONTENT_KEYS.post(slug));
    stage = 'write index';
    await savePostsIndex(index, current => removePost(current, slug));

    revalidatePosts(slug, ...(post.aliases ?? []).map(alias => alias.slug));
    return { success: true };
  } catch (error) {
    console.error('[posts] delete failed', { slug, stage, error });
    return createActionError(error, 'Failed to delete post');
  }
}
