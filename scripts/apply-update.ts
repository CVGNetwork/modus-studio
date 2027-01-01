// Applies a downloaded MODUS update before the server starts.
// Packaged as runtime/apply-update.ts and called by MODUS.exe / start scripts.
// Only app code and assets are replaced. data/, runtime/, .env and launchers stay.
import {
  appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const DEFAULT_ROOT = join(import.meta.dir, '..');
const UPDATABLE_DIRS = ['server', 'dist', 'node_modules', 'seed', 'plugins', 'src'];
const UPDATABLE_FILES = ['package.json', 'README.md', 'README.txt', 'VERSION', '.env.example', 'update-defaults.json'];

function readRootVersion(root: string): string {
  try {
    const fromVersion = readFileSync(join(root, 'VERSION'), 'utf8').trim();
    if (fromVersion) return fromVersion;
  } catch { /* fall through */ }
  try {
    return String(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version || '').trim();
  } catch {
    return '';
  }
}

function logLine(updatesDir: string, line: string) {
  try {
    mkdirSync(updatesDir, { recursive: true });
    appendFileSync(join(updatesDir, 'apply.log'), `${new Date().toISOString()} ${line}\n`);
  } catch { /* logging must never stop an update */ }
}

export type ApplyResult = { applied: boolean; fromVersion: string; toVersion: string | null; error: string };

export function applyPendingUpdate(rootDir: string = DEFAULT_ROOT): ApplyResult {
  const root = resolve(rootDir);
  const dataDir = process.env.MODUS_DATA_DIR ? resolve(process.env.MODUS_DATA_DIR) : join(root, 'data');
  const updatesDir = join(dataDir, 'updates');
  const pendingFile = join(updatesDir, 'pending.json');
  const restartFlag = join(updatesDir, 'restart.flag');
  const fromVersion = readRootVersion(root);
  if (!existsSync(pendingFile)) return { applied: false, fromVersion, toVersion: null, error: '' };

  let stage = '';
  let toVersion: string | null = null;
  let packagePath = '';
  try {
    const pending = JSON.parse(readFileSync(pendingFile, 'utf8'));
    toVersion = String(pending?.version || '').trim().replace(/^v/i, '') || null;
    const filename = String(pending?.filename || '');
    if (!toVersion || !/^[A-Za-z0-9._-]+$/.test(filename)) throw new Error('The pending update record is not valid.');
    const expectedSha = String(pending?.sha256 || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedSha)) throw new Error('The pending update has no valid SHA-256 hash.');
    const expectedSize = Number(pending?.size) || 0;
    packagePath = join(updatesDir, filename);
    if (!existsSync(packagePath)) throw new Error(`The downloaded package ${filename} is missing.`);
    const actualSize = statSync(packagePath).size;
    if (expectedSize > 0 && actualSize !== expectedSize) {
      throw new Error(`The update package size does not match (${actualSize} bytes instead of ${expectedSize}).`);
    }
    if (actualSize < 1024 * 1024) throw new Error('The update package is too small to be valid.');
    const actualSha = createHash('sha256').update(readFileSync(packagePath)).digest('hex').toLowerCase();
    if (actualSha !== expectedSha) throw new Error('The update package failed its SHA-256 check.');

    stage = join(updatesDir, `stage-${Date.now()}`);
    mkdirSync(stage, { recursive: true });
    const lower = filename.toLowerCase();
    let tarCmd: string;
    let tarArgs: string[];
    if (process.platform === 'win32') {
      tarCmd = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      tarArgs = ['-xf', packagePath, '-C', stage];
      if (!existsSync(tarCmd)) tarCmd = 'tar';
    } else {
      tarCmd = 'tar';
      tarArgs = lower.endsWith('.zip') ? ['-xf', packagePath, '-C', stage] : ['-xzf', packagePath, '-C', stage];
    }
    const extracted = spawnSync(tarCmd, tarArgs, { encoding: 'utf8', timeout: 10 * 60 * 1000 });
    if (extracted.error) throw new Error(`Could not extract the update: ${extracted.error.message}`);
    if (extracted.status !== 0) throw new Error(`Could not extract the update: ${(extracted.stderr || extracted.stdout || '').trim().slice(0, 240)}`);

    const sourceRoot = existsSync(join(stage, 'MODUS')) ? join(stage, 'MODUS') : stage;
    if (!existsSync(join(sourceRoot, 'server', 'index.ts')) || !existsSync(join(sourceRoot, 'dist'))) {
      throw new Error('The update package does not look like a MODUS build.');
    }

    // Replace only app code and assets. Never touch data, runtime, .env or launchers.
    for (const dir of UPDATABLE_DIRS) {
      const src = join(sourceRoot, dir);
      if (!existsSync(src)) continue;
      const dest = join(root, dir);
      rmSync(dest, { recursive: true, force: true });
      cpSync(src, dest, { recursive: true, force: true });
    }
    for (const file of UPDATABLE_FILES) {
      const src = join(sourceRoot, file);
      if (!existsSync(src)) continue;
      cpSync(src, join(root, file), { force: true });
    }

    try { rmSync(pendingFile, { force: true }); } catch { /* ignore */ }
    try { rmSync(packagePath, { force: true }); } catch { /* ignore */ }
    try { rmSync(restartFlag, { force: true }); } catch { /* ignore */ }
    try { rmSync(stage, { recursive: true, force: true }); } catch { /* ignore */ }
    logLine(updatesDir, `applied ${toVersion} (from ${fromVersion || 'unknown'}) OK`);
    return { applied: true, fromVersion, toVersion, error: '' };
  } catch (e: any) {
    const message = String(e?.message || e || 'Update failed.').slice(0, 400);
    try { if (stage) rmSync(stage, { recursive: true, force: true }); } catch { /* ignore */ }
    // Remove the restart flag so the launcher does not loop on a broken package.
    // The pending record and package stay so the user can retry or discard.
    try { rmSync(restartFlag, { force: true }); } catch { /* ignore */ }
    logLine(updatesDir, `FAILED ${toVersion || 'unknown'} (from ${fromVersion || 'unknown'}): ${message}`);
    return { applied: false, fromVersion, toVersion, error: message };
  }
}

if (import.meta.main) {
  const result = applyPendingUpdate();
  if (result.error) {
    console.error(`[MODUS] Update failed: ${result.error}`);
    process.exit(1);
  }
  if (result.applied) console.log(`[MODUS] Update ${result.toVersion} applied.`);
}
