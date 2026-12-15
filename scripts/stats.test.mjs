import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildCalendarGrid, getLevel, renderSvg } from './stats.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stats = JSON.parse(readFileSync(resolve(ROOT_DIR, 'stats.json'), 'utf8'));

test('getLevel maps contribution count boundaries to levels 0..4', () => {
  const cases = [
    [0, 0],
    [1, 1],
    [9, 1],
    [10, 2],
    [39, 2],
    [40, 3],
    [99, 3],
    [100, 4],
  ];

  for (const [count, expectedLevel] of cases) {
    assert.equal(getLevel(count), expectedLevel, `count ${count}`);
  }
});

test('buildCalendarGrid starts 2025-12-16 on Tuesday (offset 2) across 53 columns', () => {
  const grid = buildCalendarGrid(stats.calendar.from, stats.calendar.counts);

  assert.equal(grid.startOffset, 2);
  assert.equal(grid.totalColumns, 53);
  assert.equal(grid.cells.length, 365);
  assert.deepEqual(
    { col: grid.cells[0].col, row: grid.cells[0].row, date: grid.cells[0].date },
    { col: 0, row: 2, date: '2025-12-16' },
  );
  assert.deepEqual(
    {
      col: grid.cells[364].col,
      row: grid.cells[364].row,
      date: grid.cells[364].date,
    },
    { col: 52, row: 2, date: stats.snapshot },
  );
});

test('calendar.counts sums to all.contributionsLastYear', () => {
  const total = stats.calendar.counts.reduce((sum, count) => sum + count, 0);
  assert.equal(total, stats.all.contributionsLastYear);
});

test('renderSvg is deterministic and includes title and all stats.json values', () => {
  for (const theme of ['light', 'dark']) {
    const first = renderSvg(stats, theme);
    const second = renderSvg(stats, theme);
    assert.equal(first, second);
    assert.match(first, /<title id="card-title">Snapshot, December 2026: 7,521/);
    for (const token of [
      'Snapshot, December 2026',
      '2025-12-16 to 2026-12-15',
      '7,521 contributions in the last year',
      'SINCE 2017',
      '7,269',
      '452',
      '42',
      '4,809',
      '291 / 308',
      '8',
    ]) {
      assert.ok(first.includes(token), `${theme} SVG missing "${token}"`);
    }
  }
});
