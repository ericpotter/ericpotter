import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { heroArt, weekTotals } from './hero-art.mjs';
import { text, textWidth } from './text.mjs';

export const DAY_MS = 86_400_000;
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
export const THEMES = {
  light: {
    bg: '#edf6fb', border: '#14233f', divider: '#d3e8f3', text: '#14233f', muted: '#47597a',
    levels: ['#cde1ee', '#bfe38f', '#7cc957', '#3f8f45', '#1b5230'],
  },
  dark: {
    bg: '#171d3f', border: '#6675cf', divider: '#232b59', text: '#ffffff', muted: '#b3bce8',
    levels: ['#2a3263', '#2f6d5a', '#46a37a', '#93e391', '#ffd84a'],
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

// stats.json keeps every day; the images draw only the last 365.
export function latestYear({ from, counts }) {
  const skipped = Math.max(0, counts.length - 365);
  return {
    from: formatUtcDate(parseUtcDate(from) + skipped * DAY_MS),
    counts: counts.slice(skipped),
  };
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

const STATS_IMAGE_SRCS = ['assets/stats-light.svg', 'assets/stats-dark.svg'];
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
  const bySrc = new Map(STATS_IMAGE_SRCS.map(src => [src, []]));

  for (const match of readme.matchAll(IMG_TAG_RE)) {
    const { srcs, alts } = parseImgAttributes(match[0], match.index);
    if (srcs.length === 1 && bySrc.has(srcs[0])) {
      bySrc.get(srcs[0]).push(alts);
    }
  }

  const replacements = [];
  for (const [targetSrc, foundTags] of bySrc) {
    if (foundTags.length !== 1) {
      throw new Error(
        `Expected exactly 1 img tag with src="${targetSrc}" in README.md, ` +
          `found ${foundTags.length}`,
      );
    }
    const [alts] = foundTags;
    if (alts.length !== 1) {
      throw new Error(
        `Expected exactly 1 double-quoted alt attribute on ${targetSrc} img tag in README.md, ` +
          `found ${alts.length}`,
      );
    }
    const [{ valueStart, valueEnd }] = alts;
    if (valueStart === null) {
      throw new Error(
        `Expected a double-quoted alt attribute on ${targetSrc} img tag in README.md`,
      );
    }
    replacements.push({ valueStart, valueEnd });
  }

  replacements.sort((a, b) => a.valueStart - b.valueStart);
  const escaped = escapeXml(formatAltText(stats));
  let result = '';
  let cursor = 0;
  for (const { valueStart, valueEnd } of replacements) {
    result += readme.slice(cursor, valueStart) + escaped;
    cursor = valueEnd;
  }
  return result + readme.slice(cursor);
}

export const monthYear = new Intl.DateTimeFormat('en-US', {
  month: 'long', year: 'numeric', timeZone: 'UTC',
});

export function renderHero(calendar, mode, size) {
  const phone = size === 'phone';
  const intro = readFileSync(new URL(`./intro-${size}.svg`, import.meta.url), 'utf8');
  const start = parseUtcDate(calendar.from);
  const end = start + (calendar.counts.length - 1) * DAY_MS;
  const caption = 'Each step is one week of contributions' +
    (phone ? '' : `, ${monthYear.format(start)} to ${monthYear.format(end)}`);

  const overlay = [
    `<g fill="${THEMES[mode].text}">${intro}</g>`,
    text(caption, phone ? 18 : 30, phone ? 446 : 367, 'M', phone ? 14 : 14.5, '#ffffff'),
  ].join('\n');
  return heroArt(weekTotals(calendar), mode, size, overlay);
}

function metrics(theme, phone, heading, xs, y, values, labels) {
  const size = phone ? 36 : 48;
  // Reserve a gap before each neighbor and scale the whole row together.
  const widths = values.map(value => textWidth(value, 'J', size));
  const scale = Math.min(1, ...widths.map((width, i) =>
    (xs[i + 1] - xs[i] - (i < values.length - 1 ? 12 : 0)) / width,
  ));
  return [
    text(heading, xs[0], y, 'M', phone ? 14 : 15, theme.muted),
    ...values.map((value, i) =>
      text(value, xs[i], y + (phone ? 15 : 17), 'J', size * scale, theme.text) +
      text(labels[i], xs[i], y + (phone ? 51 : 64), 'R', phone ? 13 : 14.5, theme.muted),
    ),
  ].join('\n');
}

export function renderSvg(stats, themeName, size = 'desktop') {
  const theme = THEMES[themeName];
  if (!theme) throw new Error(`Unknown theme: ${themeName}`);

  const { calendar, all, work } = stats;
  const grid = buildCalendarGrid(calendar.from, calendar.counts);
  const phone = size === 'phone';
  const [w, h, left, cell] = phone ? [308, 492, 20, 8] : [846, 346, 28, 12];
  const range = `${grid.fromDate} to ${grid.toDate}`;
  const total = `${formatNumber(all.contributionsLastYear)} contributions in the last year`;
  const x = col => phone ? 20 + (col % 27) * 10 : 36 + col * 14.6;
  const y = col => phone ? (col < 27 ? 92 : 192) : 82;
  const square = (cx, cy, color) =>
    `<rect x="${+cx.toFixed(1)}" y="${+cy.toFixed(1)}" width="${cell}" height="${cell}" ` +
    `fill="${color}"/>`;
  const small = phone ? 13 : 14;
  const monthItems = grid.monthLabels.map(({ col, label }) => {
    const width = textWidth(label, 'R', 13);
    return {
      label,
      start: phone ? Math.min(x(col), 292 - width) : x(col),
      top: y(col) - (phone ? 19 : 21),
      width,
    };
  });
  const visibleMonths = phone
    ? monthItems.filter((item, i) => {
        const next = monthItems[i + 1];
        return !next || next.top !== item.top || next.start - (item.start + item.width) >= 4;
      })
    : monthItems;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<title>${escapeXml(formatAltText(stats))}</title>`,
    '<g shape-rendering="crispEdges">',
    `<path fill="${theme.border}" d="M4 0H${w - 4}V4H${w}V${h - 4}H${w - 4}V${h}H4V${h - 4}H0V4H4Z"/>`,
    `<rect x="4" y="4" width="${w - 8}" height="${h - 8}" fill="${theme.bg}"/>`,
    ...grid.cells.map(({ col, row, level }) =>
      square(x(col), y(col) + row * (phone ? 10 : 14.6), theme.levels[level]),
    ),
    ...theme.levels.map((color, i) =>
      square(phone ? 202 + i * 11 : 692 + i * 15, phone ? 297 : 195, color),
    ),
    `<path fill="${theme.divider}" d="${phone
      ? 'M20 318h268v4H20ZM20 404h268v4H20Z'
      : 'M28 224h790v4H28ZM424 240h4v86h-4Z'}"/>`,
    '</g>',
    text(stats.label, left, phone ? 12 : 13, 'J', phone ? 28 : 36, theme.text),
    text(range, phone ? left : 816 - textWidth(range, 'R', small),
      phone ? 44 : 27, 'R', small, theme.muted),
    ...visibleMonths.map(({ label, start, top }) =>
      text(label, start, top, 'R', 13, theme.muted),
    ),
    text(total, left, phone ? 270 : 192, 'M', 14.5, theme.text),
    text('Less', (phone ? 196 : 682) - textWidth('Less', 'R', small),
      phone ? 293 : 192, 'R', small, theme.muted),
    text('More', phone ? 261 : 783, phone ? 293 : 192, 'R', small, theme.muted),
    metrics(theme, phone, `All time, since ${all.since}`,
      phone ? [20, 112, 232, 288] : [28, 162, 306, 412], phone ? 328 : 240,
      [all.commits, all.pullRequests, all.repos].map(formatNumber),
      ['Commits', 'Pull requests', 'Repos']),
    metrics(theme, phone, 'Work',
      phone ? [20, 104, 246, 288] : [448, 576, 766, 818], phone ? 414 : 240,
      [formatNumber(work.commits),
        `${formatNumber(work.pullRequestsMerged)} / ${formatNumber(work.pullRequests)}`,
        formatNumber(work.repos)],
      ['Commits', 'PRs merged / total', 'Repos']),
    '</svg>',
    '',
  ].join('\n');
}

export function generateAll(
  rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  saved = JSON.parse(readFileSync(resolve(rootDir, 'stats.json'), 'utf8')),
) {
  const assetsDir = resolve(rootDir, 'assets');
  const readmePath = resolve(rootDir, 'README.md');

  const stats = { ...saved, calendar: latestYear(saved.calendar) };
  const readme = readFileSync(readmePath, 'utf8');
  const countSum = stats.calendar.counts.reduce((sum, n) => sum + n, 0);
  if (stats.all.contributionsLastYear !== countSum) {
    throw new Error(
      `stats.all.contributionsLastYear (${stats.all.contributionsLastYear}) does not match ` +
        `sum of the latest year in calendar.counts (${countSum})`,
    );
  }
  const updatedReadme = updateReadmeAlt(readme, stats);
  const files = new Map();
  for (const mode of Object.keys(THEMES)) {
    for (const size of ['desktop', 'phone']) {
      const suffix = size === 'phone' ? `phone-${mode}` : mode;
      files.set(`stats-${suffix}.svg`, renderSvg(stats, mode, size));
      files.set(`hero-${suffix}.svg`, renderHero(stats.calendar, mode, size));
    }
  }

  mkdirSync(assetsDir, { recursive: true });
  for (const [name, svg] of files) writeFileSync(resolve(assetsDir, name), svg);
  if (updatedReadme !== readme) {
    writeFileSync(readmePath, updatedReadme, 'utf8');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  generateAll();
}
