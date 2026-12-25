'use client';

import { motion } from 'motion/react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

import { useEditMode } from '@/components/edit-mode-context';
import { isTransformableSrc } from '@/lib/assets';
import { ANIMATION } from '@/lib/constants/animation';
import { cn } from '@/lib/utils';

const getHref = (key: string): string => {
  switch (key) {
    case 'lines':
      return '/lines';
    case 'memos':
      return '/memos';
    case 'posts':
      return '/posts';
    case 'records':
      return '/records';
    case 'feed':
      return '/feed.xml';
    default:
      return '/';
  }
};

interface IHeaderClientProps {
  avatar: string;
  avatarAlt: string;
  navNodes: {
    key: string;
    node: ReactNode;
    hiddenOnMobile?: boolean;
    href?: string;
  }[];
}

export default function HeaderClient({ avatar, avatarAlt, navNodes }: IHeaderClientProps) {
  const pathname = usePathname();
  const { isEditMode, isEditModeLoaded } = useEditMode();
  const lastPathname = useRef(pathname);

  // Turns on the entrance animations (`.fz-enter`), before the new page first paints.
  useLayoutEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    document.documentElement.dataset.navigated = '';
  }, [pathname]);

  // iOS keeps `:active` on whatever the finger landed on for the whole of a drag. The browser cancels
  // the pointer once it starts scrolling, which is when the pressed look has to go.
  useEffect(() => {
    const onPointer = (event: PointerEvent) =>
      document.documentElement.toggleAttribute('data-panning', event.type === 'pointercancel');
    document.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
    document.addEventListener('pointercancel', onPointer, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointer, { capture: true });
      document.removeEventListener('pointercancel', onPointer, { capture: true });
    };
  }, []);

  const isActive = (key: string): boolean => {
    const href = getHref(key);
    if (href === '/') {
      return pathname === '/';
    }
    return pathname.startsWith(href);
  };

  return (
    <header className="bg-background/70 z-10 w-full backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 md:px-6 md:py-4">
        <Link href="/">
          <motion.div
            className="relative"
            // `initial={false}` rather than fading in from opacity 0: the server
            // HTML would otherwise arrive invisible and only appear once rAF
            // runs, which a background tab or a PWA resumed from the app
            // switcher can defer indefinitely — the failure motion-wrapper.tsx
            // was rewritten to avoid. The header is the one thing that must
            // never be the casualty of that.
            initial={false}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: ANIMATION.duration.slow, ease: ANIMATION.ease.out }}
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.97 }}
          >
            <Image
              src={avatar}
              alt={avatarAlt}
              width={48}
              height={48}
              unoptimized={!isTransformableSrc(avatar)}
              className="size-10 rounded-full select-none md:size-12"
            />
            {isEditModeLoaded && isEditMode && (
              <span
                className="bg-accent border-background absolute right-0 bottom-0 size-3 rounded-full border-2"
                title="Edit mode active"
              />
            )}
          </motion.div>
        </Link>
        <nav aria-label="Primary navigation">
          <ul className="group flex items-center gap-2.5 text-[15px] md:gap-6 md:text-base">
            {navNodes.map(el => {
              const active = el.href ? isActive(el.key) : false;
              const node =
                el.href && isValidElement<{ 'aria-current'?: 'page' }>(el.node)
                  ? cloneElement(el.node as ReactElement<{ 'aria-current'?: 'page' }>, {
                      'aria-current': active ? 'page' : undefined,
                    })
                  : el.node;

              return (
                <motion.li
                  key={el.key}
                  // Same reason as the avatar above. The opacity here is state,
                  // not an entrance — 0.7 inactive, 1 active — so starting at
                  // the animate value keeps the nav legible in server HTML and
                  // still cross-fades when the route changes. The entrance
                  // stagger went with it; it had nothing left to stagger.
                  initial={false}
                  animate={{
                    opacity: active ? 1 : 0.7,
                    y: 0,
                  }}
                  transition={{
                    duration: ANIMATION.duration.normal,
                    ease: ANIMATION.ease.out,
                  }}
                  whileHover={{
                    y: -ANIMATION.distance.minimal,
                    transition: { duration: ANIMATION.duration.fast },
                  }}
                  className={cn('inline-flex items-center', {
                    'hidden md:inline-flex': el.hiddenOnMobile,
                  })}
                >
                  {node}
                </motion.li>
              );
            })}
          </ul>
        </nav>
      </div>
    </header>
  );
}
