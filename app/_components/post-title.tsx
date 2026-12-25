'use client';

import dayjs from 'dayjs';
import { CalendarIcon, HistoryIcon } from 'lucide-react';
import { Fragment, type ReactNode, useEffect, useState } from 'react';

import { Badge } from '@/components/badge';
import { useEditMode } from '@/components/edit-mode-context';
import { useConsecutiveClicks } from '@/hooks/use-consecutive-clicks';
import type { MDXData } from '@/lib/data/mdx';
import { cn } from '@/lib/utils';

interface IPostTitleProps extends Partial<MDXData> {
  title: string;
  titleNode?: ReactNode;
  metaNode?: ReactNode;
  tocAnchor?: boolean;
  className?: string;
  children?: ReactNode;
}

const PostTitle = ({
  title,
  titleNode,
  metaNode,
  tocAnchor = false,
  createdTime,
  updatedTime,
  tags,
  className,
  children,
}: IPostTitleProps) => {
  const { isEditMode, toggleEditMode } = useEditMode();
  const [mounted, setMounted] = useState(false);
  const metaList = [];
  const handleTitleClick = useConsecutiveClicks({
    threshold: 5,
    onTrigger: toggleEditMode,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  if (createdTime) {
    metaList.push({
      id: 'createdTime',
      icon: <CalendarIcon className="size-3.5" />,
      content: dayjs(createdTime).format('MMM DD, YYYY'),
    });
  }

  if (updatedTime && !dayjs(updatedTime).isSame(createdTime, 'day')) {
    metaList.push({
      id: 'updatedTime',
      icon: <HistoryIcon className="size-3.5" />,
      content: dayjs(updatedTime).format('MMM DD, YYYY'),
    });
  }

  if (tags && tags.length > 0) {
    metaList.push({
      id: 'tags',
      content: (
        <>
          {tags.map(tag => (
            <Badge key={tag} variant="outline">
              {tag}
            </Badge>
          ))}
        </>
      ),
    });
  }

  return (
    <div data-post-title-anchor={tocAnchor || undefined} className={cn('mb-8', className)}>
      <div className="flex items-start justify-between gap-4">
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: hidden owner-only gesture (consecutive clicks toggle edit mode); exposing it to the keyboard would put it in every reader's tab order */}
        <h1
          className="cursor-default text-3xl leading-tight font-bold tracking-[-0.01em] select-none md:text-4xl md:leading-10"
          onClick={handleTitleClick}
        >
          {titleNode ?? title}
        </h1>
        {mounted && isEditMode && children && (
          <div
            className={cn(
              'not-prose shrink-0 items-center gap-1 pt-1',
              titleNode ? 'hidden md:flex' : 'flex',
            )}
          >
            {children}
          </div>
        )}
      </div>
      {metaNode ? (
        <div className="text-muted-foreground mt-2 flex min-h-6 flex-wrap items-center gap-2 text-sm">
          {metaNode}
        </div>
      ) : metaList.length > 0 ? (
        <div
          className={cn(
            'text-muted-foreground mt-2 flex min-h-6 items-center gap-2 text-sm',
            titleNode ? 'overflow-x-auto whitespace-nowrap [scrollbar-width:none]' : 'flex-wrap',
          )}
        >
          {metaList.map((item, index, array) => (
            <Fragment key={item.id}>
              <div className="flex items-center gap-1">
                {item.icon}
                {item.content}
              </div>
              {index < array.length - 1 && <span>·</span>}
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default PostTitle;
