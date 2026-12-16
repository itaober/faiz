export const MAX_POST_SLUG_LENGTH = 100;
export const POST_SLUG_TAKEN_MESSAGE = 'URL already in use.';

export const isPostSlug = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= MAX_POST_SLUG_LENGTH &&
  value !== 'new' &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export const suggestPostSlug = (title: string) => {
  if (/[^\x20-\x7e]/.test(title)) return '';
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return isPostSlug(slug) ? slug : '';
};

// An existing permalink may predate the editor's naming convention.
export const isStoredPostSlug = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 1000 &&
  value !== 'new' &&
  /^[\p{L}\p{N}\p{M}_-]+$/u.test(value);

export const isValidPostSlug = (value: unknown, original?: string): boolean =>
  isPostSlug(value) || (value === original && isStoredPostSlug(original));

export function parsePostRoute(value: string) {
  try {
    const slug = decodeURIComponent(value);
    return isStoredPostSlug(slug) ? slug : null;
  } catch {
    return null;
  }
}
