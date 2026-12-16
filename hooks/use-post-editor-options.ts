'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { postEditorOptions } from '@/lib/data/post-editor-options';
import { isStoredPostSlug } from '@/lib/post-slug';

type EditorOptions = ReturnType<typeof postEditorOptions>;
const emptyTags: string[] = [];

async function readOptions(url: string): Promise<EditorOptions | null> {
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const data: EditorOptions = await response.json();
    if (!Array.isArray(data?.tags) || !Array.isArray(data.takenSlugs)) return null;
    return {
      tags: data.tags.filter(tag => typeof tag === 'string' && tag.trim()),
      takenSlugs: data.takenSlugs.filter(isStoredPostSlug),
    };
  } catch {
    return null;
  }
}

export function usePostEditorOptions(signedIn: boolean, editing: boolean, originalSlug?: string) {
  const url = originalSlug
    ? `/api/posts/editor-options?${new URLSearchParams({ slug: originalSlug })}`
    : '/api/posts/editor-options';
  const [tags, setTags] = useState(emptyTags);
  const request = useRef<{
    url: string;
    data: Promise<EditorOptions | null>;
    takenSlugs?: string[];
  } | null>(null);

  const refresh = useCallback(async () => {
    const data = readOptions(url);
    request.current = { url, data };
    const result = await data;
    if (request.current?.data === data) {
      if (result) {
        request.current.takenSlugs = result.takenSlugs;
        setTags(result.tags);
      } else request.current = null;
    }
    return result;
  }, [url]);

  const ensureOptions = useCallback(() => {
    if (signedIn && !request.current) void refresh();
  }, [signedIn, refresh]);

  useEffect(() => {
    if (!signedIn || request.current?.url !== url) {
      request.current = null;
      setTags(emptyTags);
    }
    if (editing) ensureOptions();
  }, [signedIn, editing, url, ensureOptions]);

  const isTakenBeforeUpload = async (slug: string) => {
    const current = request.current;
    if (!signedIn || current?.url !== url) return false;
    const latest = await (current.takenSlugs?.includes(slug) ? refresh() : current.data);
    return latest?.takenSlugs.includes(slug) ?? false;
  };

  return { tags: signedIn ? tags : emptyTags, ensureOptions, isTakenBeforeUpload };
}
