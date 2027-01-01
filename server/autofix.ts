// Automatic bug fixing for the MODUS source checkout.
// A bug report is saved in SQLite. When an AI coding agent command is configured,
// the agent works in a separate Git worktree of HEAD, never in the running app.
// MODUS then runs typecheck and build, commits a fix branch, saves a patch and
// optionally pushes the branch and opens a pull request. It never deploys or
// merges by itself.
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { db, now, uid, ROOT, DATA_DIR } from './db';
import { APP_VERSION } from '../src/lib/changelog';

export type BugStatus = 'queued' | 'working' | 'verifying' | 'fixed' | 'failed' | 'needs_setup';

export type BugReport = {
  id: string;
  title: string;
  description: string;
  status: BugStatus;
  message: string;
  branch: string;
  commit: string;
  prUrl: string;
  hasPatch: boolean;
  checks: string;
  appVersion: string;
  platform: string;
  createdAt: string;
  updatedAt: string;
  startedAt: string;
  finishedAt: string;
};

export type AutofixInfo = {
  ready: boolean;
  sourceCheckout: boolean;
  agentConfigured: boolean;
  agentName: string;
  prConfigured: boolean;
  githubRepo: string;
  timeoutMinutes: number;
  message: string;
};

const AUTOFIX_DIR = join(DATA_DIR, 'autofix');

function sourceDir(): string {
  return resolve(String(process.env.MODUS_AUTOFIX_SOURCE_DIR || ROOT));
}

function agentCommandTemplate(): string {
  return String(process.env.MODUS_AUTOFIX_CMD || '').trim();
}

function githubRepo(): string {
  return String(process.env.MODUS_AUTOFIX_GITHUB_REPO || '').trim();
}

function githubToken(): string {
  return String(process.env.MODUS_AUTOFIX_GITHUB_TOKEN || '').trim();
}

function baseBranch(): string {
  return String(process.env.MODUS_AUTOFIX_BASE_BRANCH || 'main').trim() || 'main';
}

function timeoutMs(): number {
  const raw = Number(process.env.MODUS_AUTOFIX_TIMEOUT_MIN || 15);
  const minutes = Number.isFinite(raw) && raw > 0 ? raw : 15;
  return Math.round(Math.max(1, Math.min(120, minutes)) * 60_000);
}

function cleanText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function tail(value: unknown, max: number): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length <= max ? text : text.slice(-max);
}

function cleanErr(error: any, max = 1200): string {
  return tail(error?.message || error || 'Unknown auto-fix error.', max);
}

function scrubSecret(text: string, secret: string): string {
  return secret ? text.split(secret).join('***') : text;
}

function isSourceCheckout(source: string): boolean {
  try {
    if (!existsSync(join(source, '.git')) || !existsSync(join(source, 'package.json')) || !existsSync(join(source, 'node_modules'))) return false;
    if (!existsSync(join(source, 'server', 'index.ts'))) return false;
    const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
    return Boolean(pkg?.scripts?.typecheck && pkg?.scripts?.build);
  } catch {
    return false;
  }
}

/** Split a command template like: codex exec --full-auto "{prompt}" */
function splitCommandTemplate(template: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote = '';
  let started = false;
  for (let i = 0; i < template.length; i++) {
    const ch = template[i];
    if (quote) {
      if (ch === quote) { quote = ''; continue; }
      if (ch === '\\' && quote === '"' && i + 1 < template.length) { cur += template[++i]; continue; }
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; started = true; continue; }
    if (/\s/.test(ch)) {
      if (started) { out.push(cur); cur = ''; started = false; }
      continue;
    }
    cur += ch;
    started = true;
  }
  if (started) out.push(cur);
  return out;
}

function parseAgentCommand(template: string, prompt: string): string[] {
  const tokens = splitCommandTemplate(template);
  let used = false;
  const mapped = tokens.map((token) => {
    if (!token.includes('{prompt}')) return token;
    used = true;
    return token.split('{prompt}').join(prompt);
  });
  if (!used) mapped.push(prompt);
  return mapped;
}

function git(cwd: string, args: string[]): { code: number; stdout: string; stderr: string } {
  try {
    const res = Bun.spawnSync(['git', '-C', cwd, ...args], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
    const stdout = res.stdout ? new TextDecoder().decode(res.stdout) : '';
    const stderr = res.stderr ? new TextDecoder().decode(res.stderr) : '';
    return { code: res.exitCode ?? -1, stdout, stderr };
  } catch (e: any) {
    return { code: -1, stdout: '', stderr: String(e?.message || e || 'git failed') };
  }
}

async function runWithTimeout(cmd: string[], opts: { cwd: string; env?: Record<string, string | undefined>; timeoutMs: number }): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }> {
  const proc = Bun.spawn(cmd, {
    cwd: opts.cwd,
    env: { ...process.env, ...(opts.env || {}) },
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { proc.kill(); } catch { /* ignore */ }
  }, Math.max(1000, opts.timeoutMs));
  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout as ReadableStream).text(),
      new Response(proc.stderr as ReadableStream).text(),
      proc.exited,
    ]);
    return { code: timedOut ? 124 : Number(code), stdout, stderr, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

function changedFiles(workDir: string): string[] {
  const tracked = git(workDir, ['diff', '--name-only', '-z', 'HEAD']);
  const untracked = git(workDir, ['ls-files', '--others', '--exclude-standard', '-z']);
  const files = new Set<string>();
  for (const chunk of [tracked.stdout, untracked.stdout]) {
    for (const path of chunk.split('\0')) {
      if (path.trim()) files.add(path);
    }
  }
  return [...files];
}

function buildFixPrompt(report: BugReport): string {
  return [
    'You are fixing a bug in MODUS Studio, a local web app built with Bun, React, TypeScript and Vite.',
    '',
    `Bug title: ${report.title}`,
    `App version: ${report.appVersion || 'unknown'}`,
    `Platform: ${report.platform || 'unknown'}`,
    '',
    'What the user reported:',
    report.description,
    '',
    'Rules:',
    '- Work only inside the current working directory. It is a separate Git checkout of the project.',
    '- Find the root cause and make the smallest useful fix. Follow the existing code style.',
    '- Do not change version numbers or the update log.',
    '- Do not touch node_modules, data, .env, or files outside this checkout.',
    '- Do not run git commit, git push, or any command that publishes or deploys.',
    '- Do not ask questions; make your best careful fix.',
    '- MODUS will run "bun run typecheck" and "bun run build" after you finish. Make sure both pass.',
    '- Finish with a short summary of what you changed.',
    '',
  ].join('\n');
}

function hydrate(row: any): BugReport {
  const patchPath = String(row?.patch_path || '');
  return {
    id: String(row?.id || ''),
    title: String(row?.title || ''),
    description: String(row?.description || ''),
    status: String(row?.status || 'queued') as BugStatus,
    message: String(row?.message || ''),
    branch: String(row?.branch || ''),
    commit: String(row?.commit_sha || ''),
    prUrl: String(row?.pr_url || ''),
    hasPatch: Boolean(patchPath && existsSync(patchPath)),
    checks: String(row?.checks || ''),
    appVersion: String(row?.app_version || ''),
    platform: String(row?.platform || ''),
    createdAt: String(row?.created_at || ''),
    updatedAt: String(row?.updated_at || ''),
    startedAt: String(row?.started_at || ''),
    finishedAt: String(row?.finished_at || ''),
  };
}

function updateBug(id: string, fields: Partial<Record<'status' | 'message' | 'branch' | 'commit_sha' | 'pr_url' | 'patch_path' | 'checks' | 'started_at' | 'finished_at', string>>): void {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((key) => `${key} = ?`).join(', ');
  db.query(`UPDATE bug_reports SET ${sets}, updated_at = ? WHERE id = ?`).run(...keys.map((key) => (fields as any)[key]), now(), id);
}

export function getAutofixInfo(): AutofixInfo {
  const source = sourceDir();
  const sourceCheckout = isSourceCheckout(source);
  const template = agentCommandTemplate();
  const parts = template ? splitCommandTemplate(template) : [];
  const agentName = parts[0] ? basename(parts[0]) : '';
  const agentConfigured = parts.length > 0;
  const repo = githubRepo();
  const prConfigured = Boolean(repo && githubToken());
  let message = '';
  if (!sourceCheckout) {
    message = 'Automatic fixing runs only in the MODUS source copy with Git, node_modules, TypeScript and Vite. This installed copy saves the report only.';
  } else if (!agentConfigured) {
    message = 'Bug reports are saved here. To let MODUS try a fix automatically, set MODUS_AUTOFIX_CMD in .env to an AI coding agent command and restart MODUS.';
  } else {
    message = 'Ready. New bug reports go to the AI coding agent in a separate copy of the code. Typecheck and build must pass before a fix is kept.';
  }
  return {
    ready: sourceCheckout && agentConfigured,
    sourceCheckout,
    agentConfigured,
    agentName,
    prConfigured,
    githubRepo: repo,
    timeoutMinutes: Math.round(timeoutMs() / 60000),
    message,
  };
}

export function listBugReports(limit = 25): BugReport[] {
  const rows = db.query('SELECT * FROM bug_reports ORDER BY created_at DESC LIMIT ?').all(Math.max(1, Math.min(100, limit))) as any[];
  return rows.map(hydrate);
}

export function getBugReport(id: string): BugReport | null {
  const row = db.query('SELECT * FROM bug_reports WHERE id = ?').get(id) as any | null;
  return row ? hydrate(row) : null;
}

export function getBugPatch(id: string): { filename: string; content: string } | null {
  const row = db.query('SELECT patch_path FROM bug_reports WHERE id = ?').get(id) as any | null;
  const patchPath = String(row?.patch_path || '');
  if (!patchPath || !existsSync(patchPath)) return null;
  try {
    return { filename: `modus-${id}.patch`, content: readFileSync(patchPath, 'utf8') };
  } catch {
    return null;
  }
}

export function createBugReport(input: { title?: unknown; description?: unknown }, actor?: any): BugReport {
  const title = cleanText(input?.title).slice(0, 140);
  const description = String(input?.description ?? '').trim().slice(0, 6000);
  if (title.length < 3) throw new Error('Enter a short bug title (at least 3 characters).');
  if (description.length < 10) throw new Error('Describe what went wrong (at least 10 characters).');
  const id = uid('bug_');
  const ts = now();
  db.query(
    `INSERT INTO bug_reports (id, title, description, status, message, user_id, app_version, platform, created_at, updated_at)
     VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
  ).run(id, title, description, 'Bug report saved. Waiting for the automatic fixer...', actor?.id || null, APP_VERSION, process.platform, ts, ts);
  setTimeout(() => kickAutofixWorker(), 20);
  return getBugReport(id)!;
}

export function recoverBugReports(): void {
  db.query("UPDATE bug_reports SET status = 'queued', message = 'MODUS restarted. The report is back in the queue.', started_at = NULL, finished_at = NULL, updated_at = ? WHERE status IN ('working', 'verifying')").run(now());
}

async function pushAndOpenPr(workDir: string, branch: string, report: BugReport, checks: string): Promise<string> {
  const token = githubToken();
  const repo = githubRepo();
  if (!token || !repo) return '';
  const remote = `https://x-access-token:${token}@github.com/${repo}.git`;
  const push = git(workDir, ['push', remote, `HEAD:refs/heads/${branch}`]);
  if (push.code !== 0) {
    throw new Error(`Could not push the fix branch: ${tail(scrubSecret(push.stderr || push.stdout, token), 300)}`);
  }
  const body = [
    `Fixes bug report: **${report.title}**`,
    '',
    '### Reported problem',
    report.description,
    '',
    '### Automatic fix',
    `- Agent: ${getAutofixInfo().agentName || 'configured command'}`,
    `- Checks: ${checks}`,
    `- App version when reported: ${report.appVersion || 'unknown'}`,
    '',
    'This pull request was opened automatically from a MODUS bug report. Review the change before merge.',
  ].join('\n');
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'MODUS-AutoFix',
    },
    body: JSON.stringify({ title: `Auto-fix: ${report.title}`, head: branch, base: baseBranch(), body }),
    signal: AbortSignal.timeout(20_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`GitHub did not open a pull request (HTTP ${res.status}): ${tail(scrubSecret(String(data?.message || ''), token), 200)}`);
  }
  if (!data?.html_url) throw new Error('GitHub did not return a pull request link.');
  return String(data.html_url);
}

async function processBug(id: string): Promise<void> {
  const report = getBugReport(id);
  if (!report) return;
  const info = getAutofixInfo();
  if (!info.ready) {
    updateBug(id, { status: 'needs_setup', message: info.message, finished_at: now() });
    return;
  }
  const source = sourceDir();
  const workDir = join(source, 'data', 'autofix', 'work', id);
  const branch = `autofix/${id}`;
  let worktreeAdded = false;
  try {
    updateBug(id, { status: 'working', started_at: now(), message: 'AI agent is working on a fix in a separate copy...' });
    mkdirSync(join(source, 'data', 'autofix', 'work'), { recursive: true });
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* ignore */ }
    const head = git(source, ['rev-parse', '--verify', 'HEAD']);
    if (head.code !== 0) throw new Error('The source copy has no Git commit yet. Make one commit, then report the bug again.');
    const added = git(source, ['worktree', 'add', '--detach', workDir, 'HEAD']);
    if (added.code !== 0) throw new Error(`Could not create a separate copy of the code: ${tail(added.stderr || added.stdout, 300)}`);
    worktreeAdded = true;

    const prompt = buildFixPrompt(report);
    const promptDir = join(AUTOFIX_DIR, 'prompts');
    mkdirSync(promptDir, { recursive: true });
    const promptFile = join(promptDir, `${id}.txt`);
    writeFileSync(promptFile, prompt, 'utf8');

    const template = agentCommandTemplate();
    const cmd = parseAgentCommand(template, prompt);
    if (!cmd.length) throw new Error('The auto-fix agent command is empty.');
    const agent = await runWithTimeout(cmd, {
      cwd: workDir,
      timeoutMs: timeoutMs(),
      env: {
        MODUS_BUG_ID: id,
        MODUS_BUG_TITLE: report.title,
        MODUS_BUG_PROMPT_FILE: promptFile,
        MODUS_AUTOFIX_SOURCE_DIR: source,
      },
    });
    if (agent.timedOut) throw new Error(`The AI agent timed out after ${info.timeoutMinutes} minutes.`);
    if (agent.code !== 0) {
      throw new Error(`The AI agent exited with code ${agent.code}: ${tail(agent.stderr || agent.stdout, 500)}`);
    }

    const files = changedFiles(workDir);
    if (!files.length) throw new Error('The AI agent finished but did not change any files.');

    updateBug(id, { status: 'verifying', message: 'Running typecheck and build on the fix...' });
    const typecheck = await runWithTimeout([process.execPath, 'run', 'typecheck'], { cwd: workDir, timeoutMs: 5 * 60_000 });
    if (typecheck.timedOut || typecheck.code !== 0) {
      throw new Error(`Typecheck failed after the fix: ${tail(typecheck.stderr || typecheck.stdout, 600)}`);
    }
    const build = await runWithTimeout([process.execPath, 'run', 'build'], { cwd: workDir, timeoutMs: 8 * 60_000 });
    if (build.timedOut || build.code !== 0) {
      throw new Error(`Build failed after the fix: ${tail(build.stderr || build.stdout, 600)}`);
    }

    const checkedOut = git(workDir, ['checkout', '-b', branch]);
    if (checkedOut.code !== 0) throw new Error(`Could not create the fix branch: ${tail(checkedOut.stderr || checkedOut.stdout, 300)}`);
    const staged = git(workDir, ['add', '-A', '--', ...files]);
    if (staged.code !== 0) throw new Error(`Could not stage the fix: ${tail(staged.stderr || staged.stdout, 300)}`);
    const commit = git(workDir, ['-c', 'user.name=MODUS Auto-Fix', '-c', 'user.email=autofix@localhost', 'commit', '--no-verify', '-m', `Auto-fix: ${report.title}`]);
    if (commit.code !== 0) throw new Error(`Could not commit the fix: ${tail(commit.stderr || commit.stdout, 300)}`);
    const sha = git(workDir, ['rev-parse', 'HEAD']).stdout.trim();

    const patchesDir = join(AUTOFIX_DIR, 'patches');
    mkdirSync(patchesDir, { recursive: true });
    const patchPath = join(patchesDir, `${id}.patch`);
    const patch = git(workDir, ['format-patch', '-1', '--stdout', '--binary', 'HEAD']);
    if (patch.code !== 0 || !patch.stdout.trim()) throw new Error(`Could not save the fix patch: ${tail(patch.stderr || patch.stdout, 300)}`);
    writeFileSync(patchPath, patch.stdout, 'utf8');

    const notes: string[] = [];
    const localPush = git(workDir, ['push', source, `HEAD:refs/heads/${branch}`]);
    if (localPush.code !== 0) notes.push(`Local branch was not created: ${tail(localPush.stderr || localPush.stdout, 200)}`);

    let prUrl = '';
    if (githubRepo() && githubToken()) {
      try {
        prUrl = await pushAndOpenPr(workDir, branch, report, 'typecheck passed; build passed');
        notes.push(`Pull request opened: ${prUrl}`);
      } catch (e: any) {
        notes.push(`Fix saved, but the pull request failed: ${cleanErr(e, 300)}`);
      }
    }

    const where = prUrl
      ? `Fix committed to branch ${branch} and a pull request was opened.`
      : `Fix committed to branch ${branch} and saved to data/autofix/patches/${id}.patch.`;
    updateBug(id, {
      status: 'fixed',
      message: `${where}${notes.length ? ` ${notes.join(' ')}` : ''}`.slice(0, 1500),
      branch,
      commit_sha: sha,
      pr_url: prUrl,
      patch_path: patchPath,
      checks: 'typecheck passed; build passed',
      finished_at: now(),
    });
  } catch (e: any) {
    updateBug(id, { status: 'failed', message: cleanErr(e, 1500), finished_at: now() });
  } finally {
    if (worktreeAdded) {
      try { git(source, ['worktree', 'remove', '--force', workDir]); } catch { /* ignore */ }
      try { git(source, ['worktree', 'prune']); } catch { /* ignore */ }
    }
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

let workerRunning = false;

/** Processes queued bug reports one at a time. */
export function kickAutofixWorker(): void {
  if (workerRunning) return;
  workerRunning = true;
  void (async () => {
    try {
      while (true) {
        const next = db.query("SELECT id FROM bug_reports WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1").get() as { id: string } | null;
        if (!next) break;
        await processBug(next.id);
      }
    } catch (e: any) {
      console.error('[MODUS] Auto-fix worker error:', e?.message || e);
    } finally {
      workerRunning = false;
    }
  })();
}
