// Relative imports only: tests/ load this under bare Node.
import dayjs from 'dayjs';

/**
 * Compares items newest `createdTime` first, as `dayjs(b).diff(dayjs(a))` does, with each time
 * parsed once up front rather than twice per comparison.
 */
export const newestFirst = <T extends { createdTime: string }>(items: readonly T[]) => {
  const times = new Map(items.map(item => [item, dayjs(item.createdTime).valueOf()] as const));
  return (a: T, b: T) => (times.get(b) ?? Number.NaN) - (times.get(a) ?? Number.NaN);
};
