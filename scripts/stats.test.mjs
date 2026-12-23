import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  latestYear,
  renderHero,
  renderSvg,
  updateReadmeAlt,
} from './stats.mjs';

import { heroArt, weekTotals } from './hero-art.mjs';
import { text, textWidth } from './text.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const savedStats = JSON.parse(readFileSync(resolve(ROOT_DIR, 'stats.json'), 'utf8'));
const liveStats = { ...savedStats, calendar: latestYear(savedStats.calendar) };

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

test('weeks start on Sunday and include partial weeks at both ends', () => {
  assert.deepEqual(weekTotals({ from: '2026-01-03', counts: [4, 5, 1, 0, 0, 0, 0, 3, 8] }),
    [4, 9, 8]);
});

test('empty weeks show water and a boat, tied peaks flag the later week', () => {
  const empty = heroArt([0, 0], 'light', 'desktop');
  assert.ok(empty.includes('#1c5f9b') && empty.includes('#6b4226'));
  assert.ok(!empty.includes('#2a1c18'));
  const tied = heroArt([10, 10], 'light', 'desktop');
  assert.ok(!tied.includes('#1c5f9b') && !tied.includes('#6b4226'));
  assert.ok(tied.includes('translate(402 204)')); // Column 71, limited to 15 squares.
  assert.ok(tied.includes('#2a1c18'));
});

test('early highest week keeps the flag pole, omits person at week 0, and clamps person x >= 0', () => {
  const early = [800, ...Array(52).fill(5)];
  const desktop = heroArt(early, 'light', 'desktop');
  // Peak is week 0 (col 0, H=15 -> y=204): pole sits at x=0, flag flies right, and person is omitted.
  assert.ok(desktop.includes('<g transform="translate(0 204)"><rect x="0" y="0" width="6" height="6" fill="#14233f"/><rect x="6" y="0" width="24" height="6" fill="#e4572e"/>'));
  assert.ok(!desktop.includes('#2a1c18'));

  const week1Peak = [5, 800, ...Array(51).fill(5)];
  const phone = heroArt(week1Peak, 'light', 'phone');
  // On phone (cols=77, n=53), week 1 starts at col 2 (x=8), H=30 -> y=(105-30)*4 - 24 = 276.
  assert.ok(phone.includes('<g transform="translate(8 276)"><rect x="0" y="0" width="4" height="4" fill="#14233f"/><rect x="4" y="0" width="16" height="4" fill="#e4572e"/>'));
  // Person at week 0 starts at x=0 (clamped from negative x), H=2 -> y=(105-2)*4 - 30 = 382.
  assert.ok(phone.includes('<g transform="translate(0 382)"><rect x="6" y="0" width="12" height="3" fill="#2a1c18"/>'));
});

test('heroArt places boat in earlier equal gap, moves person off water, offsets 10 weeks, and snows at 60%', () => {
  const tiedGaps = heroArt([0, 10, 0], 'light', 'desktop');
  assert.ok(tiedGaps.includes('<g transform="translate(114 294)">'));
  assert.ok(!tiedGaps.includes('<g transform="translate(678 294)">'));

  const waterToLand = heroArt([0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 10], 'light', 'desktop');
  assert.ok(waterToLand.includes('<g transform="translate(136 230)">'));

  const tenWeek = heroArt([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 10], 'light', 'desktop');
  assert.ok(tenWeek.includes('<g transform="translate(64 230)">'));

  const belowSnow = heroArt([59, 100], 'dark', 'desktop');
  const atSnow = heroArt([60, 100], 'dark', 'desktop');
  assert.ok(!/<rect x="0" [^>]*fill="#dbe2ff"\/>/.test(belowSnow));
  assert.ok(/<rect x="0" [^>]*fill="#dbe2ff"\/>/.test(atSnow));
});

test('desktop caption follows the calendar across years', () => {
  const hero = renderHero({ from: '2026-12-31', counts: [1, 2] }, 'dark', 'desktop');
  assert.ok(hero.includes(text('Each step is one week of contributions, December 2026 to January 2027',
    30, 367, 'M', 14.5, '#ffffff')));
});

test('stats use outlines and wrap the phone calendar after 27 weeks', () => {
  for (const mode of ['light', 'dark']) {
    const theme = THEMES[mode];
    const desktop = renderSvg(FIXED_STATS, mode);
    assert.equal(desktop, renderSvg(FIXED_STATS, mode));
    assert.ok(desktop.includes(text('560 contributions in the last year', 28, 192,
      'M', 14.5, theme.text)));
    assert.ok(desktop.includes(text('34 / 40', 576, 257, 'J', 48, theme.text)));
    const phone = renderSvg(FIXED_STATS, mode, 'phone');
    assert.doesNotMatch(phone, /<text/);
    for (const [i, color] of theme.levels.entries()) {
      const y = 112 + i * 10;
      assert.ok(phone.includes(`<rect x="20" y="${y}" width="8" height="8" fill="${color}"`));
    }
    assert.ok(phone.includes('<rect x="280" y="152"'));
    assert.ok(phone.includes('<rect x="20" y="192"'));
  }
});

test('large work totals shrink together with 12px between adjacent values', () => {
  const stats = structuredClone(FIXED_STATS);
  stats.work.pullRequests = 123456789;
  const svg = renderSvg(stats, 'light', 'phone');
  const size = 36 * (130 / textWidth('34 / 123,456,789', 'J', 36));
  assert.ok(size < 36);
  assert.ok(svg.includes(text('789', 20, 429, 'J', size, THEMES.light.text)));
  assert.ok(svg.includes(text('5', 246, 429, 'J', size, THEMES.light.text)));
});

test('phone stats card omits an earlier month label when it would overlap the next', () => {
  const stats = structuredClone(FIXED_STATS);
  stats.calendar.from = '2025-12-23';
  const phone = renderSvg(stats, 'light', 'phone');
  assert.ok(!phone.includes(text('Dec', 20, 73, 'R', 13, THEMES.light.muted)));
  assert.ok(phone.includes(text('Jan', 40, 73, 'R', 13, THEMES.light.muted)));
  assert.ok(phone.includes(text('Dec', 250, 173, 'R', 13, THEMES.light.muted)));
  const desktop = renderSvg(stats, 'light', 'desktop');
  assert.ok(desktop.includes(text('Dec', 36, 61, 'R', 13, THEMES.light.muted)));
});

test('editing one daily count regenerates eight images and the README total', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'profile-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    resolve(dir, 'README.md'),
    '<img src="assets/stats-light.svg" alt=""><img src="assets/stats-dark.svg" alt="">',
  );
  const stats = structuredClone(FIXED_STATS);
  function generate() {
    writeFileSync(resolve(dir, 'stats.json'), JSON.stringify(stats));
    generateAll(dir);
    return ['hero', 'stats'].flatMap(name =>
      ['light', 'dark', 'phone-light', 'phone-dark'].map(suffix =>
        readFileSync(resolve(dir, 'assets', `${name}-${suffix}.svg`), 'utf8')));
  }
  const before = generate();
  stats.calendar.counts[0] = 1000;
  stats.all.contributionsLastYear += 1000;
  const after = generate();
  assert.ok(after.every((svg, i) => svg !== before[i]));
  const matches = readFileSync(resolve(dir, 'README.md'), 'utf8').match(/1,560 contributions/g);
  assert.equal(matches?.length, 2);
});

test('formatAltText builds expected summary for fixed input', () => {
  assert.equal(
    formatAltText(FIXED_STATS),
    'Snapshot, Test 2026: 560 contributions in the last year; ' +
      '1,234 commits, 56 pull requests, and 12 repos since 2020; ' +
      '789 work commits, 34 merged of 40 pull requests across 5 repos.',
  );
});

test('updateReadmeAlt rewrites light and dark alt attributes, escapes HTML, and rejects bad counts', () => {
  const sampleReadme =
    '<picture>\n  <img\n    alt="stale"\n    src="assets/stats-light.svg"\n  />\n</picture>\n' +
    '<picture>\n  <img\n    alt="stale"\n    src="assets/stats-dark.svg"\n  />\n</picture>\n';
  const specialStats = { ...FIXED_STATS, label: `A & B <"test"> '26` };
  const updated = updateReadmeAlt(sampleReadme, specialStats);
  const expectedEscaped =
    'A &amp; B &lt;&quot;test&quot;&gt; &apos;26: ' +
    '560 contributions in the last year; ' +
    '1,234 commits, 56 pull requests, and 12 repos since 2020; ' +
    '789 work commits, 34 merged of 40 pull requests across 5 repos.';

  assert.equal(
    updated,
    `<picture>\n  <img\n    alt="${expectedEscaped}"\n    src="assets/stats-light.svg"\n  />\n</picture>\n` +
      `<picture>\n  <img\n    alt="${expectedEscaped}"\n    src="assets/stats-dark.svg"\n  />\n</picture>\n`,
  );
  assert.throws(() => updateReadmeAlt('<img src="a.svg" />', FIXED_STATS), /found 0/);
  assert.throws(
    () => updateReadmeAlt('<img src="assets/stats-light.svg" alt="a" />', FIXED_STATS),
    /found 0/,
  );
  assert.throws(
    () => updateReadmeAlt('<img src="assets/stats-dark.svg" alt="a" />', FIXED_STATS),
    /found 0/,
  );
  assert.throws(
    () => updateReadmeAlt('<img alt="a" /><img alt="b" />', FIXED_STATS),
    /found 0/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" alt="a" /><img src="assets/stats-light.svg" alt="b" />' +
          '<img src="assets/stats-dark.svg" alt="c" />',
        FIXED_STATS,
      ),
    /found 2/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" alt="a" />' +
          '<img src="assets/stats-dark.svg" alt="b" /><img src="assets/stats-dark.svg" alt="c" />',
        FIXED_STATS,
      ),
    /found 2/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" /><img src="assets/stats-dark.svg" alt="b" />',
        FIXED_STATS,
      ),
    /found 0/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" alt=\'stale\' /><img src="assets/stats-dark.svg" alt="b" />',
        FIXED_STATS,
      ),
    /double-quoted/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" alt="a" /><img src="assets/stats-dark.svg" alt=\'stale\' />',
        FIXED_STATS,
      ),
    /double-quoted/,
  );
  assert.throws(
    () =>
      updateReadmeAlt(
        '<img src="assets/stats-light.svg" alt="first" alt="second" />' +
          '<img src="assets/stats-dark.svg" alt="b" />',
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
    '<img src="assets/stats-light.svg" alt="stale" />\n' +
    '<img src="assets/stats-dark.svg" alt="stale" />\n';

  assert.equal(
    updateReadmeAlt(withOtherImages, FIXED_STATS),
    '<img alt="badge" src="badge.svg" />\n' +
      '<img src="no-alt.svg" />\n' +
      `<img src="assets/stats-light.svg" alt="${expectedAlt}" />\n` +
      `<img src="assets/stats-dark.svg" alt="${expectedAlt}" />\n`,
  );

  const spacedAndSrcFirst =
    '<img src = "assets/stats-light.svg" alt = "stale" />' +
    '<img src = "assets/stats-dark.svg" alt = "stale" />';
  assert.equal(
    updateReadmeAlt(spacedAndSrcFirst, FIXED_STATS),
    `<img src = "assets/stats-light.svg" alt = "${expectedAlt}" />` +
      `<img src = "assets/stats-dark.svg" alt = "${expectedAlt}" />`,
  );

  const spacedAndAltFirst =
    '<img alt = "stale" src = "assets/stats-dark.svg" />' +
    '<img alt = "stale" src = "assets/stats-light.svg" />';
  assert.equal(
    updateReadmeAlt(spacedAndAltFirst, FIXED_STATS),
    `<img alt = "${expectedAlt}" src = "assets/stats-dark.svg" />` +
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

test('generateAll throws without writing files when contributionsLastYear differs from daily sum', t => {
  const tempDir = mkdtempSync(resolve(tmpdir(), 'stats-mismatch-'));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));
  const assetsDir = resolve(tempDir, 'assets');
  mkdirSync(assetsDir, { recursive: true });
  const lightPath = resolve(assetsDir, 'stats-light.svg');
  const darkPath = resolve(assetsDir, 'stats-dark.svg');
  const readmePath = resolve(tempDir, 'README.md');
  const initialReadme =
    '<img src="assets/stats-light.svg" alt="existing" />' +
    '<img src="assets/stats-dark.svg" alt="existing" />';
  writeFileSync(lightPath, '<svg>existing-light</svg>', 'utf8');
  writeFileSync(darkPath, '<svg>existing-dark</svg>', 'utf8');
  writeFileSync(readmePath, initialReadme, 'utf8');

  const mismatch = structuredClone(FIXED_STATS);
  mismatch.all.contributionsLastYear = 9999;
  writeFileSync(resolve(tempDir, 'stats.json'), JSON.stringify(mismatch), 'utf8');

  assert.throws(() => generateAll(tempDir), /contributionsLastYear.*9999.*560/);
  assert.equal(readFileSync(lightPath, 'utf8'), '<svg>existing-light</svg>');
  assert.equal(readFileSync(darkPath, 'utf8'), '<svg>existing-dark</svg>');
  assert.equal(readFileSync(readmePath, 'utf8'), initialReadme);
});

test('live stats.json satisfies snapshot invariants and matches generated outputs', () => {
  const total = liveStats.calendar.counts.reduce((sum, count) => sum + count, 0);
  assert.equal(total, liveStats.all.contributionsLastYear);

  const grid = buildCalendarGrid(liveStats.calendar.from, liveStats.calendar.counts);
  assert.equal(grid.toDate, liveStats.snapshot);
  assert.equal(grid.cells.length, 365);
  assert.equal(savedStats.calendar.from, '2017-01-01');

  for (const theme of ['light', 'dark']) {
    for (const size of ['desktop', 'phone']) {
      const suffix = size === 'phone' ? `phone-${theme}` : theme;
      const read = name => readFileSync(resolve(ROOT_DIR, 'assets', `${name}-${suffix}.svg`), 'utf8');
      assert.equal(read('stats'), renderSvg(liveStats, theme, size));
      assert.equal(read('hero'), renderHero(liveStats.calendar, theme, size));
    }
  }

  const readme = readFileSync(resolve(ROOT_DIR, 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /prefers-color-scheme/);
  assert.equal(updateReadmeAlt(readme, liveStats), readme);

  const assetPaths = readme.match(/assets\/[^\s"'>]+/g) ?? [];
  assert.ok(assetPaths.length > 0);
  for (const assetPath of assetPaths) {
    assert.ok(existsSync(resolve(ROOT_DIR, assetPath)), `missing ${assetPath}`);
  }

  const modeLinks = [...readme.matchAll(/<a\s+[^>]*href="([^"]*#gh-(light|dark)-mode-only)"[^>]*>([\s\S]*?)<\/a>/g)];
  assert.equal(modeLinks.length, 22);
  for (const [, href, mode, body] of modeLinks) {
    const innerPaths = body.match(/assets\/[^\s"'>]+/g) ?? [];
    assert.ok(innerPaths.length > 0, `no assets in ${href}`);
    for (const assetPath of innerPaths) {
      assert.ok(assetPath.endsWith(`-${mode}.svg`), `${assetPath} in ${href}`);
    }
  }

  const links = [...readme.matchAll(/<a\s+href="([^"]*)"|\[[^\]]+\]\(([^)]+)\)/g)]
    .map(match => match[1] ?? match[2]);
  assert.deepEqual(links, [
    '#gh-light-mode-only',
    '#gh-dark-mode-only',
    'https://eric.edify.games',
    'https://www.linkedin.com/in/tsung-yueh-lai/',
    'https://eric.edify.games/Tsung-Yueh_Lai_Resume.pdf',
    'https://www.longfellowdb.com/#gh-light-mode-only',
    'https://www.longfellowdb.com/#gh-dark-mode-only',
    '#gh-light-mode-only',
    '#gh-dark-mode-only',
    '#gh-light-mode-only',
    '#gh-dark-mode-only',
    '#gh-light-mode-only',
    '#gh-dark-mode-only',
    '#gh-light-mode-only',
    '#gh-dark-mode-only',
    'https://leaseqa-client.vercel.app/#gh-light-mode-only',
    'https://leaseqa-client.vercel.app/#gh-dark-mode-only',
    'https://kambaz-next-js-tsungyueh-lai.vercel.app/#gh-light-mode-only',
    'https://kambaz-next-js-tsungyueh-lai.vercel.app/#gh-dark-mode-only',
    'https://github.com/ericpotter/autheria#gh-light-mode-only',
    'https://github.com/ericpotter/autheria#gh-dark-mode-only',
    'https://github.com/ericpotter/kambaz-next-js-tsungyueh-lai',
    'https://youtube.com/shorts/g5GCZxCHmIs',
    '#gh-light-mode-only',
    '#gh-dark-mode-only',
    '#gh-light-mode-only',
    '#gh-dark-mode-only',
  ]);
});
