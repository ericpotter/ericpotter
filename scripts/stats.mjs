import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DAY_MS = 86_400_000;
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

export const THEMES = {
  light: {
    bg: '#ffffff',
    border: '#d0d7de',
    divider: '#d8dee4',
    text: '#1f2328',
    muted: '#656d76',
    cellStroke: '#1b1f23',
    cellStrokeOpacity: '0.06',
    levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
  },
  dark: {
    bg: '#0d1117',
    border: '#30363d',
    divider: '#21262d',
    text: '#e6edf3',
    muted: '#8b949e',
    cellStroke: '#ffffff',
    cellStrokeOpacity: '0.05',
    levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'],
  },
};

export function getLevel(count) {
  if (count <= 0) return 0;
  if (count <= 9) return 1;
  if (count <= 39) return 2;
  if (count <= 99) return 3;
  return 4;
}

export function parseUtcDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${isoDate}`);
  }
  return ms;
}

export function formatUtcDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function buildCalendarGrid(fromIso, counts) {
  if (!Array.isArray(counts) || counts.length === 0) {
    throw new Error('calendar.counts must be a non-empty array');
  }
  const startMs = parseUtcDate(fromIso);
  const startOffset = new Date(startMs).getUTCDay();
  const totalSlots = startOffset + counts.length;
  const totalColumns = Math.ceil(totalSlots / 7);

  const cells = counts.map((count, index) => {
    const slot = startOffset + index;
    const col = Math.floor(slot / 7);
    const row = slot % 7;
    const date = formatUtcDate(startMs + index * DAY_MS);
    return {
      col,
      row,
      date,
      count,
      level: getLevel(count),
    };
  });

  const startSundayMs = startMs - startOffset * DAY_MS;
  const monthLabels = [];
  let prevMonth = -1;
  for (let col = 0; col < totalColumns; col += 1) {
    const sunday = new Date(startSundayMs + col * 7 * DAY_MS);
    const month = sunday.getUTCMonth();
    if (month !== prevMonth) {
      if (monthLabels.length === 0 || col - monthLabels[monthLabels.length - 1].col >= 2) {
        monthLabels.push({ col, label: MONTH_NAMES[month] });
      } else {
        monthLabels[monthLabels.length - 1] = { col, label: MONTH_NAMES[month] };
      }
      prevMonth = month;
    }
  }

  return {
    startOffset,
    totalColumns,
    fromDate: fromIso,
    toDate: cells[cells.length - 1].date,
    cells,
    monthLabels,
  };
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatNumber(value) {
  return Number(value).toLocaleString('en-US');
}

export function formatAltText(stats) {
  return (
    `${stats.label}: ${formatNumber(stats.all.contributionsLastYear)} ` +
    `contributions in the last year; ${formatNumber(stats.all.commits)} commits, ` +
    `${formatNumber(stats.all.pullRequests)} pull requests, and ` +
    `${formatNumber(stats.all.repos)} repos since ${stats.all.since}; ` +
    `${formatNumber(stats.work.commits)} work commits, ` +
    `${formatNumber(stats.work.pullRequestsMerged)} merged of ` +
    `${formatNumber(stats.work.pullRequests)} pull requests across ` +
    `${formatNumber(stats.work.repos)} repos.`
  );
}

const STATS_IMAGE_SRC = 'assets/stats-light.svg';
const IMG_TAG_RE = /<img(?=\s|\/?>)(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const ATTR_RE =
  /\s*([a-zA-Z_:][\w:.-]*)(?:(\s*=\s*")([^"]*)"|(?:\s*=\s*(?:'([^']*)'|([^\s"'=<>`]+))))?/g;

function parseImgAttributes(tag, tagStart) {
  const openLen = 4;
  const closeMatch = tag.match(/\s*\/?>$/);
  const body = tag.slice(openLen, tag.length - closeMatch[0].length);
  const bodyOffset = tagStart + openLen;

  const srcs = [];
  const alts = [];
  for (const match of body.matchAll(ATTR_RE)) {
    const name = match[1].toLowerCase();
    if (name === 'src') {
      srcs.push(match[3] ?? match[4] ?? match[5] ?? '');
    } else if (name === 'alt') {
      if (match[2] !== undefined) {
        const valueEnd = bodyOffset + match.index + match[0].length - 1;
        const valueStart = valueEnd - match[3].length;
        alts.push({ valueStart, valueEnd });
      } else {
        alts.push({ valueStart: null, valueEnd: null });
      }
    }
  }
  return { srcs, alts };
}

export function updateReadmeAlt(readme, stats) {
  const statsAlts = [];
  let statsImgCount = 0;

  for (const match of readme.matchAll(IMG_TAG_RE)) {
    const { srcs, alts } = parseImgAttributes(match[0], match.index);
    if (srcs.length === 1 && srcs[0] === STATS_IMAGE_SRC) {
      statsImgCount += 1;
      statsAlts.push(...alts);
    }
  }

  if (statsImgCount !== 1) {
    throw new Error(
      `Expected exactly 1 img tag with src="${STATS_IMAGE_SRC}" in README.md, ` +
        `found ${statsImgCount}`,
    );
  }
  if (statsAlts.length !== 1) {
    throw new Error(
      `Expected exactly 1 double-quoted alt attribute on stats img tag in README.md, ` +
        `found ${statsAlts.length}`,
    );
  }
  const [{ valueStart, valueEnd }] = statsAlts;
  if (valueStart === null) {
    throw new Error('Expected a double-quoted alt attribute on stats img tag in README.md');
  }

  const escaped = escapeXml(formatAltText(stats));
  return `${readme.slice(0, valueStart)}${escaped}${readme.slice(valueEnd)}`;
}

export function renderSvg(stats, themeName) {
  const theme = THEMES[themeName];
  if (!theme) {
    throw new Error(`Unknown theme: ${themeName}`);
  }

  const grid = buildCalendarGrid(stats.calendar.from, stats.calendar.counts);
  const cellSize = 11;
  const cellGap = 3;
  const step = cellSize + cellGap;
  const gridX = 56;
  const gridY = 68;
  const gridWidth = grid.totalColumns * step - cellGap;
  const cardWidth = gridX + gridWidth + 25;
  const cardHeight = 294;
  const rightEdge = gridX + gridWidth;

  const titleText =
    `${stats.label}: ${formatNumber(stats.all.contributionsLastYear)} ` +
    `contributions in the last year`;

  const monthTexts = grid.monthLabels
    .map(
      ({ col, label }) =>
        `  <text x="${gridX + col * step}" y="58" font-size="10" ` +
        `fill="${theme.muted}">${escapeXml(label)}</text>`,
    )
    .join('\n');

  const dayLabels = [
    { row: 1, label: 'Mon' },
    { row: 3, label: 'Wed' },
    { row: 5, label: 'Fri' },
  ]
    .map(
      ({ row, label }) =>
        `  <text x="24" y="${gridY + row * step + 9}" font-size="10" ` +
        `fill="${theme.muted}">${label}</text>`,
    )
    .join('\n');

  const cellRects = grid.cells
    .map(({ col, row, date, count, level }) => {
      const x = gridX + col * step;
      const y = gridY + row * step;
      const unit = count === 1 ? 'contribution' : 'contributions';
      return (
        `  <rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" ` +
        `rx="2" ry="2" fill="${theme.levels[level]}" ` +
        `stroke="${theme.cellStroke}" stroke-opacity="${theme.cellStrokeOpacity}">` +
        `<title>${escapeXml(date)}: ${count} ${unit}</title></rect>`
      );
    })
    .join('\n');

  const legendX = [694, 708, 722, 736, 750];
  const legendRects = theme.levels
    .map(
      (color, index) =>
        `  <rect x="${legendX[index]}" y="176" width="${cellSize}" ` +
        `height="${cellSize}" rx="2" ry="2" fill="${color}" ` +
        `stroke="${theme.cellStroke}" stroke-opacity="${theme.cellStrokeOpacity}"/>`,
    )
    .join('\n');

  const allStats = [
    { x: 24, value: formatNumber(stats.all.commits), label: 'Commits' },
    { x: 152, value: formatNumber(stats.all.pullRequests), label: 'Pull requests' },
    { x: 280, value: formatNumber(stats.all.repos), label: 'Repos' },
  ];

  const workStats = [
    { x: 434, value: formatNumber(stats.work.commits), label: 'Commits' },
    {
      x: 562,
      value:
        `${formatNumber(stats.work.pullRequestsMerged)} / ` +
        `${formatNumber(stats.work.pullRequests)}`,
      label: 'PRs merged / total',
    },
    { x: 716, value: formatNumber(stats.work.repos), label: 'Repos' },
  ];

  const renderMetricGroup = (items) =>
    items
      .map(
        ({ x, value, label }) =>
          `  <text x="${x}" y="254" font-size="20" font-weight="600" ` +
          `fill="${theme.text}">${escapeXml(value)}</text>\n` +
          `  <text x="${x}" y="272" font-size="12" ` +
          `fill="${theme.muted}">${escapeXml(label)}</text>`,
      )
      .join('\n');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${cardWidth}" height="${cardHeight}" ` +
      `viewBox="0 0 ${cardWidth} ${cardHeight}" role="img" aria-labelledby="card-title">`,
    `  <title id="card-title">${escapeXml(titleText)}</title>`,
    `  <style>text { font-family: ${FONT_FAMILY}; }</style>`,
    `  <rect x="0.5" y="0.5" width="${cardWidth - 1}" height="${cardHeight - 1}" ` +
      `rx="6" fill="${theme.bg}" stroke="${theme.border}"/>`,
    `  <text x="24" y="34" font-size="14" font-weight="600" ` +
      `fill="${theme.text}">${escapeXml(stats.label)}</text>`,
    `  <text x="${rightEdge}" y="34" font-size="12" text-anchor="end" ` +
      `fill="${theme.muted}">${escapeXml(grid.fromDate)} to ${escapeXml(grid.toDate)}</text>`,
    monthTexts,
    dayLabels,
    cellRects,
    `  <text x="${gridX}" y="186" font-size="12" fill="${theme.muted}">` +
      `${escapeXml(formatNumber(stats.all.contributionsLastYear))} ` +
      `contributions in the last year</text>`,
    `  <text x="688" y="185" font-size="11" text-anchor="end" ` +
      `fill="${theme.muted}">Less</text>`,
    legendRects,
    `  <text x="${rightEdge}" y="185" font-size="11" text-anchor="end" ` +
      `fill="${theme.muted}">More</text>`,
    `  <line x1="24" y1="204" x2="${cardWidth - 24}" y2="204" stroke="${theme.divider}"/>`,
    `  <line x1="410" y1="216" x2="410" y2="278" stroke="${theme.divider}"/>`,
    `  <text x="24" y="228" font-size="11" font-weight="600" letter-spacing="0.4" ` +
      `fill="${theme.muted}">ALL TIME (SINCE ${escapeXml(stats.all.since)})</text>`,
    renderMetricGroup(allStats),
    `  <text x="434" y="228" font-size="11" font-weight="600" letter-spacing="0.4" ` +
      `fill="${theme.muted}">WORK</text>`,
    renderMetricGroup(workStats),
    '</svg>',
    '',
  ].join('\n');
}

export function generateAll(rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')) {
  const statsPath = resolve(rootDir, 'stats.json');
  const assetsDir = resolve(rootDir, 'assets');
  const readmePath = resolve(rootDir, 'README.md');

  const stats = JSON.parse(readFileSync(statsPath, 'utf8'));
  const readme = readFileSync(readmePath, 'utf8');
  const lightSvg = renderSvg(stats, 'light');
  const darkSvg = renderSvg(stats, 'dark');
  const updatedReadme = updateReadmeAlt(readme, stats);

  mkdirSync(assetsDir, { recursive: true });
  writeFileSync(resolve(assetsDir, 'stats-light.svg'), lightSvg, 'utf8');
  writeFileSync(resolve(assetsDir, 'stats-dark.svg'), darkSvg, 'utf8');
  if (updatedReadme !== readme) {
    writeFileSync(readmePath, updatedReadme, 'utf8');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  generateAll();
}
