'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { ANIMATION } from '@/lib/constants/animation';

import { loadMemosPageAction } from '../_actions/load-memos-page';
import MemoList from './memo-list';

interface MemosStreamProps {
  children: React.ReactNode;
  /** Oldest month the server rendered into `children`; loading continues after it. */
  initialOldest: string | null;
  initialMore: boolean;
}

interface ILoaded {
  items: React.ReactNode[];
  oldest: string | null;
  more: boolean;
}

/**
 * Owns infinite scroll for the static memos page: the first months arrive as
 * server-rendered children, later months are appended from the load-more
 * server action (also server-rendered) without re-rendering the route.
 */
export default function MemosStream({ children, initialOldest, initialMore }: MemosStreamProps) {
  // Null until a load lands below `children`; until then the cursor follows the props.
  const [loaded, setLoaded] = useState<ILoaded | null>(null);
  const [isPending, startTransition] = useTransition();
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestedRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const shownChildrenRef = useRef(children);
  const oldest = loaded ? loaded.oldest : initialOldest;
  const cursor = (loaded ? loaded.more : initialMore) ? oldest : null;

  const loadMore = useCallback(() => {
    if (cursor === null || requestedRef.current === cursor) {
      return;
    }
    requestedRef.current = cursor;
    const generation = generationRef.current;
    startTransition(async () => {
      try {
        const page = await loadMemosPageAction(cursor);
        if (generation !== generationRef.current) {
          return;
        }
        // Updates after an `await` fall out of the transition; as urgent updates the
        // still-streaming items would suspend the page-level <Suspense> and blank the list.
        startTransition(() =>
          setLoaded(prev => ({
            items: [...(prev?.items ?? []), ...page.items],
            oldest: page.oldest ?? cursor,
            more: page.more,
          })),
        );
      } catch (error) {
        console.error('[memos] loading older memos failed', { after: cursor, error });
        toast.error('Failed to load older memos');
      }
    });
  }, [cursor]);

  // A save refreshes the route, which re-renders only `children`: reload the months appended
  // below them too, so a memo edited or deleted there doesn't keep showing as it was.
  const through = loaded?.oldest ?? null;
  useEffect(() => {
    if (shownChildrenRef.current === children) {
      return;
    }
    shownChildrenRef.current = children;
    generationRef.current += 1;
    requestedRef.current = null;
    if (!through || !initialOldest) {
      return;
    }
    const generation = generationRef.current;
    startTransition(async () => {
      try {
        const page = await loadMemosPageAction(initialOldest, through);
        if (generation !== generationRef.current) {
          return;
        }
        startTransition(() =>
          setLoaded({ items: page.items, oldest: page.oldest ?? initialOldest, more: page.more }),
        );
      } catch (error) {
        console.error('[memos] reloading older memos failed', {
          after: initialOldest,
          through,
          error,
        });
      }
    });
  }, [children, initialOldest, through]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || cursor === null) {
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        if (!entries[0]?.isIntersecting) {
          // A load that failed is tried again once the end of the list comes back into view.
          requestedRef.current = null;
        } else if (!isPending) {
          loadMore();
        }
      },
      { rootMargin: '800px' },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [cursor, isPending, loadMore]);

  return (
    <>
      <MemoList>
        {children}
        {loaded?.items}
      </MemoList>
      {cursor !== null && (
        <div className="mt-8 flex items-center justify-center">
          <div ref={sentinelRef} className="h-1 w-1" aria-hidden="true" />
          <AnimatePresence initial={false}>
            {isPending ? (
              <motion.div
                className="bg-border relative h-px w-16 overflow-hidden rounded-full"
                initial={{ opacity: 0, scaleX: 0.92 }}
                animate={{ opacity: 1, scaleX: 1 }}
                exit={{ opacity: 0, scaleX: 0.96 }}
                transition={{ duration: 0.2, ease: ANIMATION.ease.out }}
                aria-hidden="true"
              >
                <motion.div
                  className="bg-foreground/40 absolute inset-y-0 left-0 w-1/2 rounded-full"
                  initial={{ x: '-120%' }}
                  animate={{ x: '220%' }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: 0.9,
                    ease: ANIMATION.ease.out,
                    repeat: Number.POSITIVE_INFINITY,
                    repeatDelay: 0.05,
                  }}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      )}
    </>
  );
}
