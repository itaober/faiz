import MemoCard from '@/app/memos/_components/memo-card';
import MemosStream from '@/app/memos/_components/memos-stream';
import MotionWrapper from '@/components/motion-wrapper';
import { getMemosByMonths, getMemosIndex } from '@/lib/data/memos';

const INITIAL_MONTHS = 2;
/** Roughly the memos in the first viewport: their images load eagerly. */
const EAGER_MEMOS = 3;

/**
 * Static first page: the newest months render into the prerendered HTML (data
 * refreshes at runtime via the content cache's revalidate + updateTag on save, same as
 * posts). Older months stream in client-side via the load-more server action,
 * so no searchParams touch this route and it never goes dynamic.
 */
export default async function MemosList() {
  const monthsIndex = await getMemosIndex();
  const loadedMonthKeys = monthsIndex.slice(0, INITIAL_MONTHS);
  const memos = await getMemosByMonths(loadedMonthKeys);

  return (
    <MotionWrapper>
      <div className="mt-6">
        <MemosStream
          initialOldest={loadedMonthKeys.at(-1) ?? null}
          initialMore={monthsIndex.length > INITIAL_MONTHS}
        >
          {memos.map((memo, index) => (
            <MotionWrapper key={memo.id}>
              <MemoCard memo={memo} eager={index < EAGER_MEMOS} />
            </MotionWrapper>
          ))}
        </MemosStream>
      </div>
    </MotionWrapper>
  );
}
