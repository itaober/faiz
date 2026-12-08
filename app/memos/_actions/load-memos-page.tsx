'use server';

import MotionWrapper from '@/components/motion-wrapper';
import { olderMemoMonth } from '@/lib/data/memo-list';
import { getMemosByMonth, getMemosIndex } from '@/lib/data/memos';

import MemoCard from '../_components/memo-card';

// Each memo compiles its MDX here, so one call renders a bounded number of months.
const MAX_MONTHS = 12;

const isMonth = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{6}$/.test(value);

export interface LoadedMemosPage {
  /** One entry per month, so reloading months already on screen keeps each card mounted. */
  items: React.ReactNode[];
  /** Oldest month in `items`; the next load continues after it. Null when none was older. */
  oldest: string | null;
  more: boolean;
}

/**
 * Server-rendered "load more": the next month older than `after` — or, to refresh what is on
 * screen after an edit, every month older than `after` down to `through` — as RSC nodes, so the
 * list route stays static while pagination happens client-side. Months are the cursor rather
 * than positions, so a month added or emptied meanwhile doesn't shift what comes next.
 */
export async function loadMemosPageAction(
  after: string,
  through?: string,
): Promise<LoadedMemosPage> {
  if (!isMonth(after) || (through !== undefined && !isMonth(through))) {
    return { items: [], oldest: null, more: false };
  }
  const index = await getMemosIndex();
  const older = index.filter(month => month < after);
  const months = (
    through === undefined ? older.slice(0, 1) : older.filter(month => month >= through)
  ).slice(0, MAX_MONTHS);
  const pages = await Promise.all(months.map(month => getMemosByMonth(month)));
  const oldest = months.at(-1) ?? null;

  return {
    items: pages.map(memos =>
      memos.map(memo => (
        <MotionWrapper key={memo.id}>
          <MemoCard memo={memo} />
        </MotionWrapper>
      )),
    ),
    oldest,
    more: olderMemoMonth(index, oldest ?? after) !== null,
  };
}
