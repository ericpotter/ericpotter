import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, resolve } from 'node:path';
import test from 'node:test';

const BRANCH = 'chore/card-data';
const TODAY = new Date().toISOString().slice(0, 10);
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const SAVED = {
  snapshot: YESTERDAY,
  label: 'Snapshot',
  all: { commits: 100, pullRequests: 30, repos: 42, since: 2017, contributionsLastYear: 5 },
  work: { commits: 60, pullRequestsMerged: 18, pullRequests: 20, repos: 8 },
  calendar: { from: YESTERDAY, counts: [5] },
};
const totals = (commits, pullRequests, pullRequestsMerged) =>
  ({ commits, pullRequests, pullRequestsMerged });
const COUNTS = {
  access: true,
  all: totals(130, 40, 35),
  work: totals(70, 25, 22),
  days: { [YESTERDAY]: 9, [TODAY]: 3 },
};

// Stands in for GitHub: answers the job's three kinds of request from github.json.
const GH = `#!/usr/bin/env node
const { readFileSync } = require('node:fs');
const github = JSON.parse(readFileSync(__dirname + '/github.json', 'utf8'));
const args = process.argv.slice(2).join(' ');
const print = value => console.log(JSON.stringify(value));
if (github.down && args.includes(github.down)) {
  console.error('gh: Server Error (HTTP 502)');
  process.exit(1);
}
if (args.includes('user/memberships/orgs')) print(github.access);
else if (args.includes('search/')) {
  const kind = args.includes('is:merged') ? 'pullRequestsMerged'
    : args.includes('type:pr') ? 'pullRequests' : 'commits';
  print({
    total_count: github[args.includes('org:') ? 'work' : 'all'][kind],
    incomplete_results: github.incomplete === kind,
  });
} else {
  const year = args.match(/from:"(\\d{4})/)[1];
  const days = [];
  for (let ms = Date.UTC(year, 0, 1); ms < Date.UTC(+year + 1, 0, 1); ms += 86400000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    if (date !== github.missingDay) days.push([date, github.days[date] ?? 0]);
  }
  print({ total: days.reduce((sum, day) => sum + day[1], 0) + (github.lostCounts ?? 0), days });
}
`;
const ORCA = `#!/usr/bin/env node
require('node:fs').appendFileSync(__dirname + '/reports', process.argv.slice(2).join(' ') + '\\n');
`;

// Runs the real job from a clone of a local bare remote. Only GitHub and Orca are stand-ins.
function setup(t) {
  const dir = mkdtempSync(resolve(tmpdir(), 'update-card-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    PATH: `${resolve(dir, 'bin')}${delimiter}${process.env.PATH}`,
    TMPDIR: resolve(dir, 'tmp'),
    CARD_ALERT_AUTOMATION: 'alert-id',
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  const checkout = resolve(dir, 'checkout');
  const remote = resolve(dir, 'remote.git');
  const git = (...args) => execFileSync('git', args, { cwd: checkout, env, encoding: 'utf8' });

  for (const name of ['bin', 'tmp', 'checkout']) mkdirSync(resolve(dir, name));
  writeFileSync(resolve(dir, 'bin/gh'), GH, { mode: 0o755 });
  writeFileSync(resolve(dir, 'bin/orca'), ORCA, { mode: 0o755 });
  cpSync(import.meta.dirname, resolve(checkout, 'scripts'), { recursive: true });
  writeFileSync(resolve(checkout, 'stats.json'), JSON.stringify(SAVED));
  git('init', '--quiet', '--initial-branch=main');
  git('add', '.');
  git('commit', '--quiet', '-m', 'main');
  // A bare clone brings main along without pushing to it, which the server's push guard refuses.
  execFileSync('git', ['clone', '--quiet', '--bare', checkout, remote], { env });
  git('remote', 'add', 'origin', remote);

  const inRemote = (...args) => execFileSync('git', args, { cwd: remote, env, encoding: 'utf8' });
  return {
    git,
    inRemote,
    run(github = {}, extraEnv = {}) {
      writeFileSync(resolve(dir, 'bin/github.json'), JSON.stringify({ ...COUNTS, ...github }));
      return spawnSync(process.execPath, ['scripts/update-card.mjs'],
        { cwd: checkout, env: { ...env, ...extraEnv }, encoding: 'utf8' });
    },
    stats: () => JSON.parse(inRemote('show', `${BRANCH}:stats.json`)),
    refs: () => inRemote('for-each-ref', '--format=%(refname) %(objectname)'),
    commits: () => Number(inRemote('rev-list', '--count', BRANCH)),
    reports: () => existsSync(resolve(dir, 'bin/reports'))
      ? readFileSync(resolve(dir, 'bin/reports'), 'utf8') : '',
  };
}

function succeeds(result) {
  assert.equal(result.status, 0, result.stderr);
}

test('the job seeds the branch from main, publishes nine files, and skips an equal run', t => {
  const repo = setup(t);
  const main = repo.inRemote('rev-parse', 'main');
  succeeds(repo.run());
  assert.deepEqual(repo.inRemote('ls-tree', '-r', '--name-only', BRANCH).trim().split('\n'), [
    ...['hero', 'stats'].flatMap(name => ['dark', 'light', 'phone-dark', 'phone-light']
      .map(suffix => `assets/${name}-${suffix}.svg`)),
    'stats.json',
  ]);
  const { all, work, calendar } = repo.stats();
  assert.deepEqual(all,
    { commits: 130, pullRequests: 40, repos: 42, since: 2017, contributionsLastYear: 12 });
  assert.deepEqual(work, { commits: 70, pullRequestsMerged: 22, pullRequests: 25, repos: 8 });
  assert.deepEqual(calendar.counts.slice(-2), [9, 3]);

  const refs = repo.refs();
  const second = repo.run();
  succeeds(second);
  assert.match(second.stdout, /No change/);
  assert.equal(repo.refs(), refs);

  succeeds(repo.run({ all: totals(131, 40, 35) }));
  assert.equal(repo.stats().all.commits, 131);
  assert.equal(repo.commits(), 2);
  assert.equal(repo.inRemote('rev-parse', 'main'), main);
  assert.equal(repo.git('status', '--porcelain'), '');
  assert.equal(repo.reports(), '');
});

test('a failed, partial or lower read publishes nothing and sends one report', t => {
  const cases = [
    ['request fails', { down: 'search/commits' }],
    ['calendar fails', { down: 'graphql' }],
    ['membership check fails', { access: false, work: totals(0, 0, 0), down: 'memberships' }],
    ['incomplete search', { incomplete: 'pullRequests' }],
    ['missing day', { missingDay: '2020-02-29' }],
    ['missing today', { missingDay: TODAY }],
    ['days below their total', { lostCounts: 4 }],
    ['lower non-work', { all: totals(129, 40, 35) }],
    ['lower work with access', { all: totals(60, 15, 13), work: totals(0, 0, 0) }],
  ];
  const repo = setup(t);
  succeeds(repo.run());
  const refs = repo.refs();
  for (const [i, [name, github]] of cases.entries()) {
    const result = repo.run(github);
    assert.equal(result.status, 1, name);
    assert.match(result.stderr, /Card not updated/, name);
    assert.doesNotMatch(result.stderr, /alert-id/, name);
    assert.equal(repo.refs(), refs, name);
    assert.equal(repo.reports(), 'automations run alert-id\n'.repeat(i + 1), name);
  }
});

test('losing work access keeps work totals and still counts personal and Edify work', t => {
  const repo = setup(t);
  succeeds(repo.run());
  // Non-work goes from 60 commits and 15 pull requests to 67 and 17.
  succeeds(repo.run({
    access: false, all: totals(67, 17, 15), work: totals(0, 0, 0), days: { [TODAY]: 4 },
  }));
  const { all, work, calendar } = repo.stats();
  assert.deepEqual(work, { commits: 70, pullRequestsMerged: 22, pullRequests: 25, repos: 8 });
  assert.equal(all.commits, 137);
  assert.equal(all.pullRequests, 42);
  assert.deepEqual(calendar.counts.slice(-2), [9, 4]);
  assert.equal(repo.reports(), '');
});

test('without a branch or a record on main the job fails instead of starting from zero', t => {
  const repo = setup(t);
  repo.git('rm', '--quiet', 'stats.json');
  repo.git('commit', '--quiet', '-m', 'move the data');
  repo.inRemote('fetch', '--quiet', resolve(repo.git('rev-parse', '--show-toplevel').trim()),
    'main:main');
  const refs = repo.refs();
  assert.equal(repo.run().status, 1);
  assert.equal(repo.refs(), refs);
  assert.equal(repo.reports(), 'automations run alert-id\n');
});

test('a missing alert setting stops the job before it publishes', t => {
  const repo = setup(t);
  const refs = repo.refs();
  const result = repo.run({}, { CARD_ALERT_AUTOMATION: '' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CARD_ALERT_AUTOMATION is not set/);
  assert.equal(repo.refs(), refs);
});
