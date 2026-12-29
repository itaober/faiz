import { cache } from 'react';
import { z } from 'zod';

import { CONTENT_KEYS, memoMonthFromKey } from '@/lib/content-keys';
import dayjs, { formatTime, TIMEZONE } from '@/lib/dayjs';
import { NotFoundError } from '@/lib/errors';
import {
  listContent,
  readContentJson,
  readContentJsonForUpdate,
  writeContentJson,
} from '@/lib/storage/r2';

import { addMemoOnce, memoDate, memoMonthsToSearch } from './memo-list';

export const MemoSchema = z.object({
  id: z.string(),
  content: z.string(),
  images: z.array(z.string()).default([]),
  createdTime: z.string(),
  updatedTime: z.string().optional(),
});

export const MemoListSchema = z.array(MemoSchema);

export type Memo = z.infer<typeof MemoSchema>;
export type MemoList = z.infer<typeof MemoListSchema>;

const getMemoMonthFromCreatedTime = (createdTime?: string) => {
  if (!createdTime) {
    return null;
  }
  const parsed = dayjs.tz(createdTime, TIMEZONE);
  if (!parsed.isValid()) {
    return null;
  }
  return parsed.format('YYYYMM');
};

const sortMemoList = (list: MemoList) =>
  [...list].sort((a, b) => b.createdTime.localeCompare(a.createdTime));

/*
 * A failed read throws rather than reading as "no memos": the page then errors and keeps its last
 * good render, instead of caching an empty month or a 404 for a memo that exists.
 */

/** Months that have a memo file, newest first. */
export const getMemosIndex = cache(async (): Promise<string[]> => {
  const keys = await listContent(CONTENT_KEYS.memosFolder);
  const months = keys.map(memoMonthFromKey).filter((month): month is string => Boolean(month));
  return months.sort((a, b) => b.localeCompare(a));
});

const parseMemoList = (key: string, data: unknown) => {
  const parsed = MemoListSchema.safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error(`[memos] ${key} does not hold a memo list`, { cause: parsed.error });
  }
  return parsed.data;
};

export const getMemosByMonth = async (month: string): Promise<MemoList> => {
  if (!/^\d{6}$/.test(month)) {
    return [];
  }
  const key = CONTENT_KEYS.memos(month);
  return sortMemoList(parseMemoList(key, await readContentJson(key)));
};

export const getMemosByMonths = async (months: string[]): Promise<MemoList> => {
  if (!months.length) {
    return [];
  }
  const results = await Promise.all(months.map(month => getMemosByMonth(month)));
  return results.flat();
};

/** The memos of a `YYYY-MM-DD` day, in the order they were written. */
export const getMemosByDate = cache(async (date: string): Promise<MemoList> => {
  const memos = await getMemosByMonth(date.slice(0, 7).replace('-', ''));
  return memos.filter(memo => memoDate(memo) === date).reverse();
});

/** A memo by id for its permalink, reading its likeliest month first; null when no file has it. */
export const getMemoById = cache(async (id: string): Promise<Memo | null> => {
  for (const month of memoMonthsToSearch(id, await getMemosIndex())) {
    const memo = (await getMemosByMonth(month)).find(item => item.id === id);
    if (memo) {
      return memo;
    }
  }
  return null;
});

/** The latest two months, for the feed. */
export const getMemos = cache(
  async (): Promise<MemoList> => getMemosByMonths((await getMemosIndex()).slice(0, 2)),
);

interface ICreateMemoInput {
  id: string;
  content: string;
  images?: string[];
}

export const prependMemo = async (input: ICreateMemoInput): Promise<Memo> => {
  const createdTime = formatTime();
  const memoMonth = getMemoMonthFromCreatedTime(createdTime);
  if (!memoMonth) {
    throw new Error('Invalid memo createdTime');
  }

  const memosKey = CONTENT_KEYS.memos(memoMonth);
  // null on the first memo of a month: no revision means "create", which is right.
  const file = await readContentJsonForUpdate<unknown>(memosKey);
  const list = parseMemoList(memosKey, file?.data);
  const next = addMemoOnce(list, {
    id: input.id,
    content: input.content,
    images: input.images ?? [],
    createdTime,
  });
  if (next.list !== list) {
    await writeContentJson(memosKey, next.list, file?.revision ?? null);
  }
  return next.memo;
};

interface IUpdateMemoInput {
  id: string;
  content: string;
  images?: string[];
  createdTime: string;
}

export const updateMemo = async (input: IUpdateMemoInput): Promise<Memo> => {
  const memoMonth = getMemoMonthFromCreatedTime(input.createdTime);
  if (!memoMonth) {
    throw new Error('Invalid memo createdTime');
  }

  const memosKey = CONTENT_KEYS.memos(memoMonth);
  const file = await readContentJsonForUpdate<unknown>(memosKey);
  const list = parseMemoList(memosKey, file?.data);

  const memoIndex = list.findIndex(m => m.id === input.id);
  if (memoIndex === -1) {
    throw new NotFoundError('Memo not found');
  }

  const oldMemo = list[memoIndex];
  const updatedMemo: Memo = {
    ...oldMemo,
    content: input.content,
    images: input.images ?? oldMemo.images,
    updatedTime: formatTime(),
  };

  const updatedList = [...list];
  updatedList[memoIndex] = updatedMemo;

  await writeContentJson(memosKey, updatedList, file?.revision ?? null);

  return updatedMemo;
};

interface IDeleteMemoInput {
  id: string;
  createdTime: string;
}

export const deleteMemo = async (input: IDeleteMemoInput): Promise<Memo> => {
  const memoMonth = getMemoMonthFromCreatedTime(input.createdTime);
  if (!memoMonth) {
    throw new Error('Invalid memo createdTime');
  }

  const memosKey = CONTENT_KEYS.memos(memoMonth);
  const file = await readContentJsonForUpdate<unknown>(memosKey);
  const list = parseMemoList(memosKey, file?.data);

  const memoToDelete = list.find(m => m.id === input.id);
  if (!memoToDelete) {
    throw new NotFoundError('Memo not found');
  }

  const filteredList = list.filter(m => m.id !== input.id);

  await writeContentJson(memosKey, filteredList, file?.revision ?? null);

  return memoToDelete;
};
