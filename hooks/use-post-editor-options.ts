'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { postEditorOptions } from '@/lib/data/post-editor-options';
import { isStoredPostSlug } from '@/lib/post-slug';

type EditorOptions = ReturnType<typeof postEditorOptions>;
const emptyOptions: EditorOptions = { tags: [], takenSlugs: [] };

async function readOptions(url: string): Promise<EditorOptions> {
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return emptyOptions;
    const data: EditorOptions = await response.json();
    if (!Array.isArray(data?.tags) || !Array.isArray(data.takenSlugs)) return emptyOptions;
    return {
      tags: data.tags.filter(tag => typeof tag === 'string' && tag.trim()),
      takenSlugs: data.takenSlugs.filter(isStoredPostSlug),
    };
  } catch {
    return emptyOptions;
  }
}

export function usePostEditorOptions(signedIn: boolean, editing: boolean, originalSlug?: string) {
  const url = originalSlug
    ? `/api/posts/editor-options?${new URLSearchParams({ slug: originalSlug })}`
    : '/api/posts/editor-options';
  const [options, setOptions] = useState(emptyOptions);
  const request = useRef<{ url: string; data: Promise<EditorOptions> } | null>(null);

  const refresh = useCallback(async () => {
    const data = readOptions(url);
    request.current = { url, data };
    const result = await data;
    if (request.current?.data === data) setOptions(result);
    return result;
  }, [url]);

  useEffect(() => {
    if (!signedIn || request.current?.url !== url) {
      request.current = null;
      setOptions(emptyOptions);
    }
    if (signedIn && editing && !request.current) void refresh();
  }, [signedIn, editing, url, refresh]);

  const { tags, takenSlugs } = signedIn ? options : emptyOptions;
  const isTakenBeforeUpload = async (slug: string) => {
    const latest = await (takenSlugs.includes(slug) ? refresh() : request.current?.data);
    return latest?.takenSlugs.includes(slug) ?? false;
  };

  return { tags, takenSlugs, isTakenBeforeUpload };
}
