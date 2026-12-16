import matter from 'gray-matter';
import z from 'zod';

import { CONTENT_KEYS } from '@/lib/content-keys';
import { readContent } from '@/lib/storage/r2';

import { cachedResource } from './common';
import { getPostIndexInfo, type PostIndex, PostMetaSchema } from './data';
import { canonicalPostAt, postAliasTarget } from './post-rename';

// Frontmatter and the posts index hold the same fields, so they share
// one schema — pages/*.mdx uses the same shape as posts.
export const MDXSchema = z.object({
  content: z.string(),
  data: PostMetaSchema,
});

export type MDXData = z.infer<typeof MDXSchema>['data'];

// ================================
// Helpers
// ================================
export const parseMDX = (raw: string | null) => (raw ? MDXSchema.parse(matter(raw)) : null);

// ================================
// MDX Fetchers
// ================================
export const getAboutMDX = cachedResource('about.mdx', async () =>
  parseMDX(await readContent(CONTENT_KEYS.page('about'))),
);

export const getLinesMDX = cachedResource('lines.mdx', async () =>
  parseMDX(await readContent(CONTENT_KEYS.page('lines'))),
);

export async function publishedPostContent(
  slug: string,
  raw: string | null,
  posts?: PostIndex | null,
) {
  if (!raw) return null;
  const index = posts === undefined ? await getPostIndexInfo() : posts;
  if (postAliasTarget(index, slug)) return null;
  const parsed = matter(raw);
  const { renamedFrom } = parsed.data;
  if (renamedFrom !== undefined) {
    const owner = canonicalPostAt(index ?? [], slug);
    if (
      !owner?.aliases?.some(
        alias => alias.slug === renamedFrom?.slug && alias.revision === renamedFrom.revision,
      )
    )
      return null;
  }
  return parsed;
}

export const getPostMDX = cachedResource('post', async (post: string | PostIndex[number]) => {
  const slug = typeof post === 'string' ? post : post.slug;
  const [raw, posts] = await Promise.all([
    readContent(CONTENT_KEYS.post(slug)),
    typeof post === 'string' ? getPostIndexInfo() : [post],
  ]);
  const parsed = await publishedPostContent(slug, raw, posts);
  return parsed ? MDXSchema.parse(parsed) : null;
});
