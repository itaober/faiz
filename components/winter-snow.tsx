'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const SnowEffect = dynamic(
  () => import('@/components/snow-effect').then(module => module.SnowEffect),
  { ssr: false },
);

/**
 * Snow from December to February. The pages are prerendered, so the month has to come from the
 * reader's clock; the rest of the year none of the snow is downloaded.
 */
export function WinterSnow() {
  const [isWinter, setIsWinter] = useState(false);

  useEffect(() => {
    setIsWinter([11, 0, 1].includes(new Date().getMonth()));
  }, []);

  return isWinter ? <SnowEffect density="normal" /> : null;
}
