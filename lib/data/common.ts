import { cache } from 'react';

/**
 * Wraps a data-layer getter in React `cache()` (per-request dedup). A missing file is the
 * producer's null; a failed or invalid read throws, naming what was read, so a revalidation
 * keeps serving the last good page instead of caching a 404 or an empty list.
 */
export const cachedResource = <Args extends unknown[], T>(
  label: string,
  produce: (...args: Args) => Promise<T>,
) =>
  cache(async (...args: Args): Promise<T> => {
    try {
      return await produce(...args);
    } catch (error) {
      throw new Error(`[content] ${[label, ...args].join(' ')} failed to load`, { cause: error });
    }
  });
