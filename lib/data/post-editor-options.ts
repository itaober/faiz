import type { PostIndex } from './data.ts';

export function postEditorOptions(posts: PostIndex, originalSlug?: string) {
  const takenSlugs = new Set<string>();
  const tags = new Set<string>();

  for (const post of posts) {
    for (const tag of post.tags) {
      if (tag.trim()) tags.add(tag);
    }
    if (post.slug === originalSlug) continue;
    takenSlugs.add(post.slug);
    for (const alias of post.aliases ?? []) takenSlugs.add(alias.slug);
  }

  return { takenSlugs: [...takenSlugs], tags: [...tags] };
}
