// Merges a counts file into the data folder's stats.json, then redraws its images.
// Usage: node scripts/update-stats.mjs <counts.json> <data folder>
// Saved numbers only go up, so work totals stay frozen once a file can no longer see them.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  DAY_MS, formatUtcDate, generateAll, latestYear, monthYear, parseUtcDate,
} from './stats.mjs';

// GitHub lowers some past days by a few (7 of 8,375 in one week), so only a real drop is an error.
const MAX_DAYS_DROP = 0.05;
const TOTAL_KEYS = ['commits', 'pullRequests', 'pullRequestsMerged'];

function readCounts(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${path}: ${error.message}`);
  }
}

function requireCount(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number, 0 or more`);
  }
}

function checkTotals(totals) {
  for (const group of ['all', 'work']) {
    for (const key of TOTAL_KEYS) {
      requireCount(totals?.[group]?.[key], `totals.${group}.${key}`);
    }
    if (totals[group].pullRequestsMerged > totals[group].pullRequests) {
      throw new Error(`totals.${group} has more merged pull requests than pull requests`);
    }
  }
  for (const key of TOTAL_KEYS) {
    if (totals.work[key] > totals.all[key]) {
      throw new Error(`totals.work.${key} is higher than totals.all.${key}`);
    }
  }
}

// Returns one count per day from `from`. Throws if any day is missing or invalid.
function readDays({ takenAt, days }, from, savedTo) {
  const dates = Object.keys(days ?? {}).sort();
  if (dates.length === 0) throw new Error('days is missing or empty');
  const start = parseUtcDate(from);
  dates.forEach((date, i) => {
    const expected = formatUtcDate(start + i * DAY_MS);
    if (date !== expected) throw new Error(`days: expected ${expected}, found ${date}`);
    requireCount(days[date], `days ${date}`);
  });

  const last = dates.at(-1);
  if (last < savedTo) throw new Error(`days end on ${last}, before the last saved day ${savedTo}`);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(takenAt) || Number.isNaN(Date.parse(takenAt))) {
    throw new Error('takenAt must be an ISO date and time');
  }
  // A saved day is never deleted, so a future one would move the card's year for good.
  if (last > takenAt.slice(0, 10)) throw new Error(`days end on ${last}, after takenAt ${takenAt}`);
  return dates.map(date => days[date]);
}

// Lower work counts are normal only when GitHub says the work membership is gone.
function checkNotLower(stats, { workAccess, totals: { all, work } }, savedDays, readDays) {
  if (typeof workAccess !== 'boolean') throw new Error('workAccess must be true or false');
  const requireNotLower = (name, read, saved) => {
    if (read < saved) throw new Error(`${name} fell from ${saved} to ${read}`);
  };
  for (const key of ['commits', 'pullRequests']) {
    requireNotLower(`Non-work ${key}`, all[key] - work[key], stats.all[key] - stats.work[key]);
  }
  if (!workAccess) return;
  for (const key of TOTAL_KEYS) requireNotLower(`Work ${key}`, work[key], stats.work[key]);
  const sum = days => days.reduce((total, n) => total + n, 0);
  if (sum(readDays) < sum(savedDays) * (1 - MAX_DAYS_DROP)) {
    throw new Error(`Saved days fell from ${sum(savedDays)} to ${sum(readDays)} contributions`);
  }
}

function merge(stats, file) {
  checkTotals(file?.totals);
  const from = `${stats.all.since}-01-01`;
  const counts = readDays(file, from, stats.snapshot);
  const savedStart = (parseUtcDate(stats.calendar.from) - parseUtcDate(from)) / DAY_MS;
  const saved = stats.calendar.counts;
  checkNotLower(stats, file, saved, counts.slice(savedStart, savedStart + saved.length));
  saved.forEach((count, i) => {
    counts[savedStart + i] = Math.max(count, counts[savedStart + i]);
  });

  const { all, work } = file.totals;
  const mergedWork = { ...stats.work };
  for (const key of TOTAL_KEYS) mergedWork[key] = Math.max(stats.work[key], work[key]);
  const allTime = key =>
    mergedWork[key] + Math.max(stats.all[key] - stats.work[key], all[key] - work[key]);

  const calendar = { from, counts };
  const lastDay = parseUtcDate(from) + (counts.length - 1) * DAY_MS;
  return {
    snapshot: formatUtcDate(lastDay),
    label: `Snapshot, ${monthYear.format(lastDay)}`,
    all: {
      ...stats.all,
      commits: allTime('commits'),
      pullRequests: allTime('pullRequests'),
      contributionsLastYear: latestYear(calendar).counts.reduce((sum, n) => sum + n, 0),
    },
    work: mergedWork,
    calendar,
  };
}

// Packs the daily counts 16 to a line instead of one per line.
function format(stats) {
  const { from, counts } = stats.calendar;
  const rows = Array.from({ length: Math.ceil(counts.length / 16) }, (_, i) =>
    `      ${counts.slice(i * 16, (i + 1) * 16).join(', ')}`);
  const json = JSON.stringify({ ...stats, calendar: { from, counts: [] } }, null, 2);
  return `${json.replace('"counts": []', `"counts": [\n${rows.join(',\n')}\n    ]`)}\n`;
}

try {
  const [countsPath, dataDir] = process.argv.slice(2);
  if (!dataDir) {
    throw new Error('Usage: node scripts/update-stats.mjs <counts.json> <data folder>');
  }
  const statsPath = resolve(dataDir, 'stats.json');
  const stats = merge(JSON.parse(readFileSync(statsPath, 'utf8')), readCounts(countsPath));
  // Draw first: if an image cannot be built, stats.json stays as it was.
  generateAll(dataDir, stats);
  writeFileSync(statsPath, format(stats));
} catch (error) {
  console.error(`stats.json not updated. ${error.message}`);
  process.exitCode = 1;
}
