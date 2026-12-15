export type PostAlias = { slug: string; revision: string };
export type PostAddress = { slug: string; aliases?: PostAlias[] };

export const ownsPostSlug = (post: PostAddress, slug: string) =>
  post.slug === slug || post.aliases?.some(alias => alias.slug === slug) === true;

export function canonicalPostAt<T extends PostAddress>(posts: T[], slug: string) {
  const owners = posts.filter(post => ownsPostSlug(post, slug));
  return owners.length === 1 && owners[0].slug === slug ? owners[0] : undefined;
}

export const renamedAliases = (post: PostAddress, target: string, revision: string) => [
  ...(post.aliases ?? []).filter(alias => alias.slug !== target && alias.slug !== post.slug),
  { slug: post.slug, revision },
];
