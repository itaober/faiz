export type PostAlias = { slug: string; revision: string };
export type PostAddress = { slug: string; aliases?: PostAlias[] };

export const ownsPostSlug = (post: PostAddress, slug: string) =>
  post.slug === slug || post.aliases?.some(alias => alias.slug === slug) === true;

export const renamedAliases = (post: PostAddress, target: string, revision: string) => [
  ...(post.aliases ?? []).filter(alias => alias.slug !== target && alias.slug !== post.slug),
  { slug: post.slug, revision },
];
