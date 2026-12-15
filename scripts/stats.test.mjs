import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  THEMES,
  buildCalendarGrid,
  formatAltText,
  generateAll,
  getLevel,
  renderSvg,
  updateReadmeAlt,
} from './stats.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const liveStats = JSON.parse(readFileSync(resolve(ROOT_DIR, 'stats.json'), 'utf8'));

const FIXED_COUNTS = Array.from({ length: 365 }, (_, index) => {
  if (index === 0) return 0;
  if (index === 1) return 5;
  if (index === 2) return 25;
  if (index === 3) return 50;
  if (index === 4) return 120;
  return 1;
});

const FIXED_STATS = {
  snapshot: '2026-12-15',
  label: 'Snapshot, Test 2026',
  all: {
    commits: 1234,
    pullRequests: 56,
    repos: 12,
    since: 2020,
    contributionsLastYear: 560,
  },
  work: {
    commits: 789,
    pullRequestsMerged: 34,
    pullRequests: 40,
    repos: 5,
  },
  calendar: {
    from: '2025-12-16',
    counts: FIXED_COUNTS,
  },
};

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

test('buildCalendarGrid maps fixed input to levels, offset 2, and 53 columns', () => {
  const grid = buildCalendarGrid(FIXED_STATS.calendar.from, FIXED_STATS.calendar.counts);

  assert.equal(grid.startOffset, 2);
  assert.equal(grid.totalColumns, 53);
  assert.equal(grid.cells.length, 365);
  assert.deepEqual(
    grid.cells.slice(0, 5).map((cell) => cell.level),
    [0, 1, 2, 3, 4],
  );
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
    { col: 52, row: 2, date: '2026-12-15' },
  );
});

test('renderSvg is deterministic and renders fixed input numbers and levels', () => {
  for (const theme of ['light', 'dark']) {
    const first = renderSvg(FIXED_STATS, theme);
    const second = renderSvg(FIXED_STATS, theme);
    assert.equal(first, second);
    assert.match(first, /<title id="card-title">Snapshot, Test 2026: 560/);
    for (const token of [
      'Snapshot, Test 2026',
      '2025-12-16 to 2026-12-15',
      '560 contributions in the last year',
      'SINCE 2020',
      '1,234',
      '56',
      '12',
      '789',
      '34 / 40',
      '5',
      ...THEMES[theme].levels.map((color) => `fill="${color}"`),
    ]) {
      assert.ok(first.includes(token), `${theme} SVG missing "${token}"`);
    }
  }
});

test('formatAltText builds expected summary for fixed input', () => {
  assert.equal(
    formatAltText(FIXED_STATS),
    'Snapshot, Test 2026: 560 contributions in the last year; ' +
      '1,234 commits, 56 pull requests, and 12 repos since 2020; ' +
      '789 work commits, 34 merged of 40 pull requests across 5 repos.',
  );
});

test('updateReadmeAlt rewrites the alt attribute, escapes HTML, and rejects bad counts', () => {
  const sampleReadme =
    '<picture>\n  <img\n    alt="stale"\n    src="assets/stats-light.svg"\n  />\n</picture>\n';
  const specialStats = { ...FIXED_STATS, label: `A & B <"test"> '26` };
  const updated = updateReadmeAlt(sampleReadme, specialStats);

  assert.equal(
    updated,
    '<picture>\n  <img\n' +
      '    alt="A &amp; B &lt;&quot;test&quot;&gt; &apos;26: ' +
      '560 contributions in the last year; ' +
      '1,234 commits, 56 pull requests, and 12 repos since 2020; ' +
      '789 work commits, 34 merged of 40 pull requests across 5 repos."\n' +
      '    src="assets/stats-light.svg"\n  />\n</picture>\n',
  );
  assert.throws(() => updateReadmeAlt('<img src="a.svg" />', FIXED_STATS), /found 0/);
  assert.throws(
    () => updateReadmeAlt('<img alt="a" /><img alt="b" />', FIXED_STATS),
    /found 0/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" alt="a" /><img src="assets/stats-light.svg" alt="b" />',
        FIXED_STATS,
      ),
    /found 2/,
  );
  assert.throws(
    () => updateReadmeAlt('<img src="assets/stats-light.svg" />', FIXED_STATS),
    /found 0/,
  );
  assert.throws(
    () => updateReadmeAlt('<img src="assets/stats-light.svg" alt=\'stale\' />', FIXED_STATS),
    /double-quoted/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" alt="first" alt="second" />',
        FIXED_STATS,
      ),
    /found 2/,
  );
});

test('updateReadmeAlt leaves unrelated images untouched and accepts HTML attribute forms', () => {
  const expectedAlt = formatAltText(FIXED_STATS);
  const withOtherImages =
    '<img alt="badge" src="badge.svg" />\n' +
    '<img src="no-alt.svg" />\n' +
    '<img src="assets/stats-light.svg" alt="stale" />\n';

  assert.equal(
    updateReadmeAlt(withOtherImages, FIXED_STATS),
    '<img alt="badge" src="badge.svg" />\n' +
      '<img src="no-alt.svg" />\n' +
      `<img src="assets/stats-light.svg" alt="${expectedAlt}" />\n`,
  );

  const spacedAndSrcFirst = '<img src = "assets/stats-light.svg" alt = "stale" />';
  assert.equal(
    updateReadmeAlt(spacedAndSrcFirst, FIXED_STATS),
    `<img src = "assets/stats-light.svg" alt = "${expectedAlt}" />`,
  );

  const spacedAndAltFirst = '<img alt = "stale" src = "assets/stats-light.svg" />';
  assert.equal(
    updateReadmeAlt(spacedAndAltFirst, FIXED_STATS),
    `<img alt = "${expectedAlt}" src = "assets/stats-light.svg" />`,
  );
});

test('generateAll throws without modifying existing SVGs when README has no stats image', () => {
  const tempDir = mkdtempSync(resolve(tmpdir(), 'stats-test-'));
  try {
    const assetsDir = resolve(tempDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    const lightPath = resolve(assetsDir, 'stats-light.svg');
    const darkPath = resolve(assetsDir, 'stats-dark.svg');
    writeFileSync(lightPath, '<svg>existing-light</svg>', 'utf8');
    writeFileSync(darkPath, '<svg>existing-dark</svg>', 'utf8');
    writeFileSync(resolve(tempDir, 'stats.json'), JSON.stringify(FIXED_STATS), 'utf8');
    writeFileSync(resolve(tempDir, 'README.md'), '<img alt="other" src="other.svg" />\n', 'utf8');

    assert.throws(() => generateAll(tempDir), /found 0/);
    assert.equal(readFileSync(lightPath, 'utf8'), '<svg>existing-light</svg>');
    assert.equal(readFileSync(darkPath, 'utf8'), '<svg>existing-dark</svg>');
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('live stats.json satisfies snapshot invariants and matches generated outputs', () => {
  const total = liveStats.calendar.counts.reduce((sum, count) => sum + count, 0);
  assert.equal(total, liveStats.all.contributionsLastYear);

  const grid = buildCalendarGrid(liveStats.calendar.from, liveStats.calendar.counts);
  assert.equal(grid.toDate, liveStats.snapshot);

  for (const theme of ['light', 'dark']) {
    const svgPath = resolve(ROOT_DIR, 'assets', `stats-${theme}.svg`);
    assert.equal(readFileSync(svgPath, 'utf8'), renderSvg(liveStats, theme));
  }

  const readme = readFileSync(resolve(ROOT_DIR, 'README.md'), 'utf8');
  assert.equal(updateReadmeAlt(readme, liveStats), readme);
});
