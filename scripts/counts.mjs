// Reads the contribution counts from GitHub through the `gh` sign-in. Saves only numbers and dates.
// Usage: node scripts/counts.mjs <counts.json>
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const LOGIN = 'ericpotter';
const WORK_ORG = 'Waterside-Group';
const FIRST_YEAR = 2017;

// `jq` runs inside gh, so repo names and titles in a response never reach this process.
function gh(jq, ...args) {
  return JSON.parse(execFileSync('gh', ['api', ...args, '--jq', jq],
    { encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'inherit'] }));
}

function search(kind, query) {
  const { total_count: count, incomplete_results: incomplete } =
    gh('{total_count, incomplete_results}', '-X', 'GET', `search/${kind}`,
      '-f', `q=author:${LOGIN} ${query}`, '-f', 'per_page=1');
  if (incomplete !== false) throw new Error(`Incomplete ${kind} search: ${query}`);
  return count;
}

const readTotals = scope => ({
  commits: search('commits', scope),
  pullRequests: search('issues', `type:pr ${scope}`),
  pullRequestsMerged: search('issues', `type:pr is:merged ${scope}`),
});

function readYear(year) {
  const query = `{user(login:"${LOGIN}"){contributionsCollection(` +
    `from:"${year}-01-01T00:00:00Z",to:"${year}-12-31T23:59:59Z")` +
    '{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}';
  const { total, days } = gh(
    '.data.user.contributionsCollection.contributionCalendar | {total: .totalContributions, ' +
      'days: [.weeks[].contributionDays[] | [.date, .contributionCount]]}',
    'graphql', '-f', `query=${query}`);
  if (days.reduce((sum, [, count]) => sum + count, 0) !== total) {
    throw new Error(`The days of ${year} do not add up to its total`);
  }
  return days;
}

try {
  if (!process.argv[2]) throw new Error('Usage: node scripts/counts.mjs <counts.json>');
  const takenAt = new Date().toISOString();
  const today = takenAt.slice(0, 10);
  const days = {};
  for (let year = FIRST_YEAR; year <= Number(today.slice(0, 4)); year += 1) {
    for (const [date, count] of readYear(year)) if (date <= today) days[date] = count;
  }
  if (!(today in days)) throw new Error(`days: ${today} is missing`);
  const totals = { all: readTotals(''), work: readTotals(`org:${WORK_ORG}`) };
  // A failed request throws, so false always means GitHub answered and the membership is gone.
  const workAccess = gh(`any(.[]; .organization.login == "${WORK_ORG}")`,
    'user/memberships/orgs?state=active&per_page=100');
  writeFileSync(process.argv[2], JSON.stringify({ takenAt, workAccess, totals, days }));
} catch (error) {
  console.error(`No counts saved. ${error.message}`);
  process.exitCode = 1;
}
