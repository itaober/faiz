import z from 'zod';

import { CONTENT_KEYS } from '@/lib/content-keys';
import { readContentJson } from '@/lib/storage/r2';

import { cachedResource } from './common';

/** Null when the file does not exist; throws when it does not match `schema`. */
const readJson = async <T>(key: string, schema: z.ZodType<T>) => {
  const data = await readContentJson(key);
  return data === null ? null : schema.parse(data);
};

export const MetaSchema = z.object({
  name: z.string(),
  bio: z.string().optional(),
  avatar: z.string().optional(),
  site: z.string().optional(),
  social: z
    .object({
      github: z.string().optional(),
    })
    .optional(),
});

export const getMetaInfo = cachedResource('meta', () => readJson(CONTENT_KEYS.site, MetaSchema));

export const RecordItemSchema = z.object({
  title: z.string(),
  link: z.string(),
  coverUrl: z.string(),
  createdTime: z.string(),
  rating: z.number().optional(),
  comment: z.string().optional(),
  type: z.enum(['book', 'movie', 'tv', 'music', 'game']),
});
export const RecordsSchema = z.object({
  book: z.array(RecordItemSchema),
  movie: z.array(RecordItemSchema),
  tv: z.array(RecordItemSchema),
  music: z.array(RecordItemSchema),
  game: z.array(RecordItemSchema),
});

export type RecordType = keyof z.infer<typeof RecordsSchema>;
export type RecordItem = z.infer<typeof RecordItemSchema>;
export type Records = z.infer<typeof RecordsSchema>;

export const getRecordsInfo = cachedResource('records', () =>
  readJson(CONTENT_KEYS.records, RecordsSchema),
);

export const PostMetaSchema = z.object({
  slug: z.string(),
  title: z.string(),
  createdTime: z.string(),
  updatedTime: z.string(),
  tags: z.array(z.string()).default([]),
  pinned: z.boolean().optional(),
});
export const PostListSchema = z.array(PostMetaSchema);

export type PostMeta = z.infer<typeof PostMetaSchema>;
export type PostList = z.infer<typeof PostListSchema>;

export const PostIndexSchema = z.array(
  PostMetaSchema.extend({
    aliases: z.array(z.object({ slug: z.string(), revision: z.string() })).optional(),
  }),
);
export type PostIndex = z.infer<typeof PostIndexSchema>;

export const getPostIndexInfo = cachedResource('post index', () =>
  readJson(CONTENT_KEYS.postsIndex, PostIndexSchema),
);
export const getPostListInfo = cachedResource('post list', () =>
  readJson(CONTENT_KEYS.postsIndex, PostListSchema),
);
