import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const README = '<img src="assets/stats-light.svg" alt=""><img src="assets/stats-dark.svg" alt="">';
const SAVED = {
  snapshot: '2026-12-15',
  label: 'Snapshot, December 2026',
  all: { commits: 100, pullRequests: 30, repos: 42, since: 2017, contributionsLastYear: 14 },
  work: { commits: 60, pullRequestsMerged: 18, pullRequests: 20, repos: 8 },
  calendar: { from: '2026-12-14', counts: [5, 9] },
};

function countsFile(lastDay, all, work, days = {}) {
  const file = { takenAt: `${lastDay}T21:30:30+00:00`, totals: { all, work }, days: {} };
  for (let ms = Date.UTC(2017, 0, 1); ms <= Date.parse(lastDay); ms += 86_400_000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    file.days[date] = days[date] ?? 0;
  }
  return file;
}

const totals = (commits, pullRequests, pullRequestsMerged) =>
  ({ commits, pullRequests, pullRequestsMerged });
const FINAL = countsFile('2026-12-18', totals(130, 40, 35), totals(70, 25, 22), {
  '2017-01-01': 1, '2025-12-18': 1000, '2025-12-19': 2,
  '2026-12-14': 4, '2026-12-15': 12, '2026-12-18': 3,
});

// Runs the real command in a copy of the repo's scripts.
function setup(t) {
  const dir = mkdtempSync(resolve(tmpdir(), 'update-stats-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(SCRIPTS_DIR, resolve(dir, 'scripts'), { recursive: true });
  writeFileSync(resolve(dir, 'README.md'), README);
  writeFileSync(resolve(dir, 'stats.json'), JSON.stringify(SAVED));
  const command = (...args) => spawnSync(process.execPath, ['scripts/update-stats.mjs', ...args],
    { cwd: dir, encoding: 'utf8' });
  return {
    dir,
    command,
    update(input) {
      writeFileSync(resolve(dir, 'counts.json'),
        typeof input === 'string' ? input : JSON.stringify(input));
      return command('counts.json');
    },
    stats: () => JSON.parse(readFileSync(resolve(dir, 'stats.json'), 'utf8')),
    files: () => Object.fromEntries(readdirSync(dir, { recursive: true })
      .filter(path => /\.(svg|md)$|stats\.json$/.test(path))
      .map(path => [path, readFileSync(resolve(dir, path), 'utf8')])),
  };
}

function succeeds(result) {
  assert.equal(result.status, 0, result.stderr);
}

test('the command saves every day, redraws eight images, and is a no-op the second time', t => {
  const repo = setup(t);
  succeeds(repo.update(FINAL));
  const { calendar, ...rest } = repo.stats();
  assert.deepEqual(rest, {
    snapshot: '2026-12-18',
    label: 'Snapshot, December 2026',
    // December 18, 2025 is one day too old for the card.
    all: { commits: 130, pullRequests: 40, repos: 42, since: 2017, contributionsLastYear: 22 },
    work: { commits: 70, pullRequestsMerged: 22, pullRequests: 25, repos: 8 },
  });
  assert.equal(calendar.from, '2017-01-01');
  assert.equal(calendar.counts.length, 3639);
  assert.equal(calendar.counts[0], 1);
  // 5 on December 14 was already saved, so the file's 4 does not lower it.
  assert.deepEqual(calendar.counts.slice(-5), [5, 12, 0, 0, 3]);
  const first = repo.files();
  const images = Object.keys(first).filter(path => /^assets.(hero|stats)-/.test(path));
  assert.equal(images.length, 8);
  const alts = first['README.md'].match(/22 contributions in the last year; 130 commits/g);
  assert.equal(alts?.length, 2);

  succeeds(repo.update(FINAL));
  assert.deepEqual(repo.files(), first);
});

test('lower counts never reduce a saved day or total', t => {
  const repo = setup(t);
  succeeds(repo.update(FINAL));
  const saved = repo.files();
  succeeds(repo.update(countsFile('2026-12-18', totals(3, 2, 1), totals(2, 1, 1))));
  assert.deepEqual(repo.files(), saved);
});

test('losing Waterside access keeps work totals while new non-work still raises all-time', t => {
  for (const work of [totals(0, 0, 0), totals(10, 4, 2)]) {
    const repo = setup(t);
    succeeds(repo.update(FINAL));
    const saved = repo.stats();
    // Non-work was 60 commits and 15 pull requests. It is now 67 and 17.
    const all = totals(work.commits + 67, work.pullRequests + 17, work.pullRequestsMerged + 15);
    succeeds(repo.update(countsFile('2027-02-01', all, work, { '2027-02-01': 7 })));
    const stats = repo.stats();
    assert.deepEqual(stats.work, saved.work);
    assert.equal(stats.all.commits, 70 + 67);
    assert.equal(stats.all.pullRequests, 25 + 17);
    assert.equal(stats.label, 'Snapshot, February 2027');
    assert.deepEqual(stats.calendar.counts.slice(0, 3639), saved.calendar.counts);
    assert.equal(stats.calendar.counts.at(-1), 7);
  }
});

test('a later file raises the work totals', t => {
  const repo = setup(t);
  succeeds(repo.update(FINAL));
  succeeds(repo.update(countsFile('2026-12-20', totals(135, 42, 38), totals(74, 27, 25))));
  const stats = repo.stats();
  assert.deepEqual(stats.work, { commits: 74, pullRequestsMerged: 25, pullRequests: 27, repos: 8 });
  assert.equal(stats.all.commits, 135);
  assert.equal(stats.all.pullRequests, 42);
});

test('missing, partial or invalid input fails with a clear error and writes nothing', t => {
  const repo = setup(t);
  const before = repo.files();
  const edited = edit => {
    const file = structuredClone(FINAL);
    edit(file);
    return file;
  };
  const cases = [
    ['cut off', JSON.stringify(FINAL).slice(0, -20), /counts\.json/],
    ['null', 'null', /totals/],
    ['no totals', edited(f => delete f.totals), /totals/],
    ['no work', edited(f => delete f.totals.work), /totals\.work\.commits/],
    ['no merged', edited(f => delete f.totals.work.pullRequestsMerged), /pullRequestsMerged/],
    ['text total', edited(f => { f.totals.all.commits = '130'; }), /totals\.all\.commits/],
    ['work above all', edited(f => { f.totals.work.commits = 131; }), /work\.commits/],
    ['merged above total', edited(f => { f.totals.work.pullRequestsMerged = 26; }), /merged/],
    ['no days', edited(f => delete f.days), /days/],
    ['late start', edited(f => delete f.days['2017-01-01']), /2017-01-01/],
    ['gap', edited(f => delete f.days['2020-02-29']), /2020-02-29/],
    ['bad date', edited(f => { f.days['2026-12-32'] = 1; }), /2026-12-19/],
    ['negative day', edited(f => { f.days['2020-02-29'] = -1; }), /2020-02-29/],
    ['null day', edited(f => { f.days['2020-02-29'] = null; }), /2020-02-29/],
    ['no takenAt', edited(f => delete f.takenAt), /takenAt/],
    ['takenAt not ISO', edited(f => { f.takenAt = 'Dec 18, 2026'; }), /takenAt/],
    ['future day', edited(f => { f.days['2026-12-19'] = 0; }), /takenAt/],
    ['ends before saved days', countsFile('2026-12-13', FINAL.totals.all, FINAL.totals.work),
      /2026-12-15/],
  ];
  for (const [name, input, error] of cases) {
    const result = repo.update(input);
    assert.equal(result.status, 1, name);
    assert.match(result.stderr, error, name);
    assert.deepEqual(repo.files(), before, name);
  }
  for (const [args, error] of [[[], /Usage/], [['nope.json'], /nope\.json/]]) {
    const result = repo.command(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, error);
    assert.deepEqual(repo.files(), before);
  }
});

test('a README the images cannot be written to leaves stats.json untouched', t => {
  const repo = setup(t);
  writeFileSync(resolve(repo.dir, 'README.md'), 'no images');
  const before = repo.files();
  const result = repo.update(FINAL);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /found 0/);
  assert.deepEqual(repo.files(), before);
});
