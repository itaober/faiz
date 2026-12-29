import { ArrowLeftIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import MotionWrapper from '@/components/motion-wrapper';
import { isMemoDate, memoDate } from '@/lib/data/memo-list';
import { getMemoById, getMemosByDate, getMemosByMonths, getMemosIndex } from '@/lib/data/memos';
import { buildDescription, buildPageMetadata } from '@/lib/utils/seo';

import MemoCard from '../_components/memo-card';
import MemoList from '../_components/memo-list';
import { MemosProvider } from '../_context/memos-context';

interface IMemoPageProps {
  /** A memo's id, or a `YYYY-MM-DD` day for all of that day's memos. */
  params: Promise<{ id: string }>;
}

const getPageMemos = async (id: string) => {
  if (isMemoDate(id)) {
    return getMemosByDate(id);
  }
  const memo = await getMemoById(id);
  return memo ? [memo] : [];
};

// Prerender every memo and day permalink; new ones created after a build still render
// on demand (dynamicParams) and are cached like any ISR page, which is also how
// they render when storage can't be listed at build time.
export async function generateStaticParams() {
  try {
    const memos = await getMemosByMonths(await getMemosIndex());
    return [...new Set(memos.flatMap(memo => [memo.id, memoDate(memo)]))].map(id => ({ id }));
  } catch (error) {
    console.error('[memos] prerendering no permalinks: memos unavailable at build', error);
    return [];
  }
}

export async function generateMetadata({ params }: IMemoPageProps): Promise<Metadata> {
  const { id } = await params;
  const memos = await getPageMemos(id);
  if (memos.length === 0) {
    return {};
  }
  const description = buildDescription(memos.map(memo => memo.content).join('\n\n'), 'Memo');
  return buildPageMetadata({
    title: isMemoDate(id) ? `Memos #${id}` : description.slice(0, 40),
    description,
    canonical: `/memos/${id}`,
  });
}

export default async function MemoPage({ params }: IMemoPageProps) {
  const { id } = await params;
  const memos = await getPageMemos(id);
  if (memos.length === 0) {
    notFound();
  }

  return (
    <MemosProvider>
      <MotionWrapper>
        <div className="mt-6">
          <Link
            href="/memos"
            className="focus-ring text-muted-foreground hover:text-foreground mb-4 inline-flex items-center gap-1 rounded-sm text-sm"
          >
            <ArrowLeftIcon className="size-4" />
            Memos
          </Link>
          <MemoList>
            {memos.map((memo, index) => (
              <MemoCard key={memo.id} memo={memo} eager={index === 0} />
            ))}
          </MemoList>
        </div>
      </MotionWrapper>
    </MemosProvider>
  );
}
