'use client';

import dayjs from 'dayjs';
import { motion } from 'motion/react';
import Link, { useLinkStatus } from 'next/link';

import { Badge } from '@/components/badge';
import { ANIMATION } from '@/lib/constants/animation';
import type { PostMeta } from '@/lib/data/data';
import { cn } from '@/lib/utils';

/** Dims while the post is on its way, once that takes long enough to notice. */
const PostItemTitle = ({ title }: { title: string }) => {
  const { pending } = useLinkStatus();
  return (
    <motion.span
      className={cn(
        'text-foreground/80 group-hover:text-foreground text-lg transition-[color,opacity]',
        pending && 'opacity-50 delay-150',
      )}
      whileHover={{ x: ANIMATION.distance.minimal }}
      transition={{
        type: 'spring',
        stiffness: ANIMATION.spring.stiffness,
        damping: ANIMATION.spring.damping,
      }}
    >
      {title}
    </motion.span>
  );
};

const PostItem = (props: PostMeta) => {
  const { slug, title, createdTime, tags } = props;

  return (
    <motion.li
      variants={{
        hidden: { opacity: 0, y: ANIMATION.distance.small },
        visible: { opacity: 1, y: 0 },
      }}
      transition={{ duration: ANIMATION.duration.normal }}
    >
      <Link
        href={`/posts/${slug}`}
        className="group flex flex-col items-start gap-1 md:flex-row md:items-center md:gap-6"
      >
        <PostItemTitle title={title} />
        <div className="text-muted-foreground group-hover:text-foreground/80 flex flex-wrap items-baseline gap-1.5 text-xs transition-colors md:text-sm">
          <time dateTime={createdTime}>{dayjs(createdTime).format('MMM DD')}</time>
          {tags.length > 0 && <span>·</span>}
          <ul className="flex flex-wrap items-center gap-1.5">
            {tags.map(tag => (
              <li key={tag}>
                <Badge variant="outline" className="text-xs">
                  {tag}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      </Link>
    </motion.li>
  );
};

export default PostItem;
