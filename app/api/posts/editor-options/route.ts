import type { NextRequest } from 'next/server';

import { getPostIndexInfo } from '@/lib/data/data';
import { postEditorOptions } from '@/lib/data/post-editor-options';
import { isStoredPostSlug } from '@/lib/post-slug';
import { hasEditSession } from '@/lib/server/edit-session';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
  if (!(await hasEditSession())) return new Response(null, { status: 401, headers });

  const params = request.nextUrl.searchParams;
  const slug = params.get('slug');
  if (params.size > 0 && (params.size !== 1 || !isStoredPostSlug(slug))) {
    return new Response(null, { status: 400, headers });
  }

  try {
    const posts = await getPostIndexInfo();
    return Response.json(postEditorOptions(posts ?? [], slug ?? undefined), { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
