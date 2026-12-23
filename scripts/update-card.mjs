// The daily job: reads the counts, redraws the card and pushes it to the data branch if it changed.
// Usage: CARD_ALERT_AUTOMATION=<Orca automation id> node scripts/update-card.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, resolve } from 'node:path';

const BRANCH = 'chore/card-data';
const REPO_DIR = resolve(import.meta.dirname, '..');
const alertAutomation = process.env.CARD_ALERT_AUTOMATION;

function run(command, args, cwd = REPO_DIR) {
  try {
    return execFileSync(command, args,
      { cwd, encoding: 'utf8', timeout: 300_000, stdio: ['ignore', 'pipe', 'inherit'] });
  } catch (error) {
    // Node's own message holds full paths and arguments, which stay out of the log.
    const reason = error.code ?? error.signal ?? `exit ${error.status}`;
    throw new Error(`${basename(command)} ${basename(args[0])} failed (${reason})`);
  }
}

const script = (name, ...args) =>
  run(process.execPath, [resolve(import.meta.dirname, name), ...args]);

function updateCard(workDir) {
  const dataDir = resolve(workDir, 'data');
  const counts = resolve(workDir, 'counts.json');
  const git = (...args) => run('git', args, dataDir);

  const remote = run('git', ['remote', 'get-url', 'origin']).trim();
  run('git', ['clone', '--quiet', '--no-checkout', remote, dataDir]);
  if (git('branch', '--remotes', '--list', `origin/${BRANCH}`)) {
    git('switch', '--quiet', BRANCH);
  } else {
    // First run: start from the record saved on main. Once that has left main, this fails.
    const saved = git('show', 'origin/main:stats.json');
    git('switch', '--quiet', '--orphan', BRANCH);
    writeFileSync(resolve(dataDir, 'stats.json'), saved);
  }

  script('counts.mjs', counts);
  script('update-stats.mjs', counts, dataDir);
  git('add', 'stats.json', 'assets');
  if (!git('status', '--porcelain')) return 'No change, nothing pushed.';
  git('commit', '--quiet', '-m', 'chore(stats): update the daily card');
  git('push', '--quiet', 'origin', BRANCH);
  return `Pushed ${BRANCH}.`;
}

const workDir = mkdtempSync(resolve(tmpdir(), 'profile-card-'));
try {
  // Checked first, so a missing setting shows on the first run and not on the first failure.
  if (!alertAutomation) throw new Error('CARD_ALERT_AUTOMATION is not set');
  console.log(updateCard(workDir));
} catch (error) {
  process.exitCode = 1;
  console.error(`Card not updated. ${error.message}`);
  if (alertAutomation) {
    try {
      // `orca slack` works only inside a bot's run, so this starts the one that posts the message.
      run('orca', ['automations', 'run', alertAutomation]);
    } catch {
      console.error('The failure report could not be sent.');
    }
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
