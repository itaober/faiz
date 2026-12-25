'use client';

import { SearchIcon } from 'lucide-react';
import { motion } from 'motion/react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { callKeyboard } from '@/lib/call-keyboard';
import { ANIMATION } from '@/lib/constants/animation';

// Palette (+ MiniSearch) is a separate chunk, loaded only when search opens —
// zero cost on initial page load.
const loadSearchCommand = () => import('./search-command');
const SearchCommand = dynamic(loadSearchCommand, { ssr: false });

export default function SearchEntry() {
  const [open, setOpen] = useState(false);

  // Rendered before it has loaded, a palette that fails to load takes the whole page with it.
  const openSearch = useCallback(() => {
    loadSearchCommand().then(
      () => setOpen(true),
      () => toast.error('Failed to open search'),
    );
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        // Only opens here; while open, SearchCommand owns ⌘K so closing plays
        // its exit animation instead of a hard unmount.
        openSearch();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openSearch]);

  return (
    <>
      <motion.button
        type="button"
        onClick={() => {
          callKeyboard();
          openSearch();
        }}
        className="focus-ring icon-button hover:bg-muted/70 size-7 text-current"
        aria-label="Search"
        whileHover={{ scale: 1.04 }}
        whileTap={{ scale: 0.97 }}
        transition={{ duration: ANIMATION.duration.fast, ease: ANIMATION.ease.out }}
      >
        <SearchIcon className="size-5" />
      </motion.button>
      {open ? <SearchCommand onClose={() => setOpen(false)} /> : null}
    </>
  );
}
