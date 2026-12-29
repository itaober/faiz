/*
 * Pure operations on the month-sharded memo files (`memos/YYYY-MM.json`, newest month first in
 * the index). Relative imports only: tests/ load this under bare Node.
 */

interface IMemoLike {
  id: string;
}

const MEMO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isMemoDate = (value: string) => MEMO_DATE.test(value);

/** The Shanghai day a memo belongs to; `createdTime` is stored as `YYYY-MM-DD HH:mm:ss` there. */
export const memoDate = (memo: { createdTime: string }) => memo.createdTime.slice(0, 10);

/** `memo_<UTC YYYYMMDDHHmmss>_<base36>`, as the memo editor generates on open. */
const NEW_MEMO_ID = /^memo_(\d{6})\d{8}_[0-9a-z]{1,6}$/;

export const isNewMemoId = (id: unknown): id is string =>
  typeof id === 'string' && NEW_MEMO_ID.test(id);

/**
 * Prepends `memo` unless its id is already there, returning the memo the list holds: the editor
 * keeps one id per draft, so a publish retried after its response was lost finds its first
 * attempt instead of adding a twin. An unchanged `list` comes back as the same array.
 */
export const addMemoOnce = <T extends IMemoLike>(list: T[], memo: T) => {
  const landed = list.find(item => item.id === memo.id);
  return landed ? { list, memo: landed } : { list: [memo, ...list], memo };
};

/**
 * The months to read for `id`, likeliest first. The id holds the UTC time its editor opened, and
 * the memo is filed under the Shanghai month it was saved in, never earlier: so from the id's
 * month forward, then the rest for ids that don't follow that shape.
 */
export const memoMonthsToSearch = (id: string, months: readonly string[]) => {
  const from = NEW_MEMO_ID.exec(id)?.[1];
  if (!from) {
    return [...months];
  }
  return [...months.filter(month => month >= from).reverse(), ...months.filter(m => m < from)];
};

/** The month after `shown` in reading order, keyed by month so a new month doesn't shift it. */
export const olderMemoMonth = (months: readonly string[], shown: string) =>
  months.find(month => month < shown) ?? null;
