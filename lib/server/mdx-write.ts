import matter from 'gray-matter';

import { preparePhotoMarkup } from '@/lib/post-images';
import { assertCompilableMdx } from '@/lib/server/mdx-validate';
import { writeContent } from '@/lib/storage/r2';

/** Trimmed string, or '' when the value is missing / blank. */
export const normalizeOptionalString = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : '';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Object.prototype.toString.call(value) === '[object Object]';

/** Recursively drop `undefined` entries so they don't serialize into frontmatter. */
const stripUndefinedValues = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(stripUndefinedValues).filter(item => item !== undefined);
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, item]) => {
        const cleaned = stripUndefinedValues(item);
        return cleaned === undefined ? [] : [[key, cleaned]];
      }),
    );
  }

  return value;
};

export const serializeMdx = async (data: Record<string, unknown>, content: string) => {
  const body = `${preparePhotoMarkup(content, 'preserve').trimEnd()}\n`;
  await assertCompilableMdx(body);
  return matter.stringify(body, stripUndefinedValues(data) as Record<string, unknown>);
};

export const writeMdx = async (
  key: string,
  data: Record<string, unknown>,
  content: string,
  revision: string | null,
) => writeContent(key, await serializeMdx(data, content), revision, 'text/markdown; charset=utf-8');
