import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addMemoOnce,
  isMemoDate,
  isNewMemoId,
  memoDate,
  memoMonthsToSearch,
  olderMemoMonth,
} from '../lib/data/memo-list.ts';

const memo = (id, content = id) => ({
  id,
  content,
  images: [],
  createdTime: '2026-12-01 10:00:00',
});

test('a retried publish whose first attempt landed does not add the memo twice', () => {
  const list = [memo('memo_20261201020000_b')];
  const once = addMemoOnce(list, memo('memo_20261201030000_a'));
  assert.deepEqual(
    once.list.map(m => m.id),
    ['memo_20261201030000_a', 'memo_20261201020000_b'],
  );
  const twice = addMemoOnce(once.list, memo('memo_20261201030000_a', 'resent'));
  assert.equal(twice.list, once.list);
  assert.equal(twice.memo.content, 'memo_20261201030000_a');
});

test('only an id the editor generates can create a memo', () => {
  assert.equal(isNewMemoId('memo_20261207143005_k3x9qa'), true);
  assert.equal(isNewMemoId('memo_20261207143005_i'), true);
  for (const id of ['', 'memo', 'memo_2026_x', '../memos/x', 'memo_20261207143005_ABC', 42]) {
    assert.equal(isNewMemoId(id), false, String(id));
  }
});

test("a memo is looked for from its id's month on, then everywhere else", () => {
  const months = ['202612', '202611', '202610', '202609'];
  // The id is the UTC time the editor opened; the file is the Shanghai month it was saved in,
  // which is the same month or a later one.
  assert.deepEqual(memoMonthsToSearch('memo_20261130200000_a', months), [
    '202611',
    '202612',
    '202610',
    '202609',
  ]);
  assert.deepEqual(memoMonthsToSearch('legacy-id', months), months);
  assert.deepEqual(memoMonthsToSearch('memo_20300101000000_a', months), [...months]);
});

test('load more continues from the last month shown, even after a new month appears', () => {
  const months = ['202611', '202610', '202609'];
  assert.equal(olderMemoMonth(months, '202610'), '202609');
  assert.equal(olderMemoMonth(months, '202609'), null);
  // First memo of December: the index gains a month at the top, the cursor still means 202610.
  assert.equal(olderMemoMonth(['202612', ...months], '202610'), '202609');
  // The month shown last was emptied and dropped from the index.
  assert.equal(olderMemoMonth(['202611', '202609'], '202610'), '202609');
});

test("a memo's day is its Shanghai date, not the UTC one in its id", () => {
  const late = { ...memo('memo_20261109161917_a'), createdTime: '2026-11-10 00:31:50' };
  assert.equal(memoDate(late), '2026-11-10');
  assert.equal(isMemoDate('2026-11-10'), true);
  assert.equal(isMemoDate(late.id), false);
});
