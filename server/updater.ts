// MODUS standalone updater.
// Checks an HTTPS update feed, downloads the platform package, verifies its SHA-256,
// and arms it for the launcher (or the next start script) to apply. The running server
// never overwrites its own files; data/ is always preserved.
import {
  existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync, renameSync,
} from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DATA_DIR } from './db';
import { APP_VERSION } from '../src/lib/changelog';

const ROOT = join(import.meta.dir, '..');
export const UPDATES_DIR = join(DATA_DIR, 'updates');
const CONFIG_FILE = join(DATA_DIR, 'update-config.json');
const PENDING_FILE = join(UPDATES_DIR, 'pending.json');
const RESTART_FLAG = join(UPDATES_DIR, 'restart.flag');
const PACKAGED_DEFAULTS_FILE = join(ROOT, 'update-defaults.json');
const MAX_FEED_BYTES = 1_500_000;
const MAX_PACKAGE_BYTES = 600 * 1024 * 1024;
const AUTO_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const AUTO_START_DELAY_MS = 2500;
const AUTO_ATTEMPT_GUARD_MS = 30 * 60 * 1000;

export type UpdatePlatform = 'windows' | 'linux' | 'unsupported';

export type UpdateFileChoice = {
  platform: string;
  filename: string;
  url: string;
  size: number;
  sha256: string;
};

export type UpdateCheck = {
  checkedAt: string;
  latestVersion: string;
  available: boolean;
  upToDate: boolean;
  currentVersion: string;
  publishedAt: string;
  notes: string[];
  file: UpdateFileChoice | null;
  error: string;
  feedVersion: string;
};

export type PendingUpdate = {
  version: string;
  filename: string;
  size: number;
  sha256: string;
  downloadedAt: string;
  notes?: string[];
};

export type DownloadState = {
  busy: boolean;
  phase: 'idle' | 'checking' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'error';
  percent: number;
  bytes: number;
  total: number;
  error: string;
  version: string;
};

export type UpdateAutoState = {
  enabled: boolean;
  skippedVersion: string;
  nextCheckAt: string;
  lastRunAt: string;
  status: 'idle' | 'disabled' | 'no-feed' | 'checking' | 'downloading' | 'installing' | 'waiting' | 'error';
  message: string;
};

export type UpdateStatus = {
  currentVersion: string;
  platform: UpdatePlatform;
  standalone: boolean;
  launcherRunning: boolean;
  feedUrl: string;
  feedSource: 'config' | 'env' | 'package' | 'none';
  feedConfigured: boolean;
  publicBaseUrl: string;
  autoRestartSupported: boolean;
  check: UpdateCheck | null;
  pending: PendingUpdate | null;
  download: DownloadState;
  auto: UpdateAutoState;
};

function cleanErr(error: any): string {
  return String(error?.message || error || 'Unknown update error.').replace(/\s+/g, ' ').trim().slice(0, 400);
}

function platformForHost(): UpdatePlatform {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'linux') return 'linux';
  return 'unsupported';
}

function normalizeFeedUrl(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('The update feed URL is not valid. Enter a full https:// address.');
  }
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !localHttp) {
    throw new Error('The update feed URL must use https://. Plain http is accepted only for localhost testing.');
  }
  url.hash = '';
  return url.toString();
}

type AutoAttempt = { version: string; at: string };
type UpdateConfig = { feedUrl: string; autoUpdate: boolean; skippedVersion: string; autoAttempt: AutoAttempt | null };

function readConfig(): UpdateConfig {
  try {
    if (!existsSync(CONFIG_FILE)) return { feedUrl: '', autoUpdate: true, skippedVersion: '', autoAttempt: null };
    const data = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
    const rawAttempt = data?.autoAttempt;
    let autoAttempt: AutoAttempt | null = null;
    if (rawAttempt && typeof rawAttempt === 'object') {
      const version = String(rawAttempt.version || '').trim().replace(/^v/i, '');
      const at = String(rawAttempt.at || '').trim();
      if (version && at) autoAttempt = { version, at };
    }
    return {
      feedUrl: String(data?.feedUrl || '').trim(),
      autoUpdate: data?.autoUpdate !== false,
      skippedVersion: String(data?.skippedVersion || '').trim().replace(/^v/i, ''),
      autoAttempt,
    };
  } catch {
    return { feedUrl: '', autoUpdate: true, skippedVersion: '', autoAttempt: null };
  }
}

function writeConfig(next: UpdateConfig): void {
  if (!next.feedUrl && next.autoUpdate && !next.skippedVersion && !next.autoAttempt) {
    rmSync(CONFIG_FILE, { force: true });
    return;
  }
  mkdirSync(DATA_DIR, { recursive: true });
  const data: Record<string, unknown> = { autoUpdate: next.autoUpdate };
  if (next.feedUrl) data.feedUrl = next.feedUrl;
  if (next.skippedVersion) data.skippedVersion = next.skippedVersion;
  if (next.autoAttempt) data.autoAttempt = next.autoAttempt;
  writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2) + '\n');
}

function updateConfig(patch: Partial<UpdateConfig>): UpdateConfig {
  const next = { ...readConfig(), ...patch };
  writeConfig(next);
  return next;
}

/** Build-time defaults written by the package builder when a release host is known. */
function readPackagedDefaults(): { feedUrl: string; publicBaseUrl: string } {
  try {
    if (!existsSync(PACKAGED_DEFAULTS_FILE)) return { feedUrl: '', publicBaseUrl: '' };
    const data = JSON.parse(readFileSync(PACKAGED_DEFAULTS_FILE, 'utf8'));
    const base = String(data?.publicBaseUrl || '').trim().replace(/\/+$/, '');
    let feed = String(data?.feedUrl || '').trim();
    if (!feed && base) feed = `${base}/latest.json`;
    return { feedUrl: feed, publicBaseUrl: base };
  } catch {
    return { feedUrl: '', publicBaseUrl: '' };
  }
}

/** Effective feed URL: saved studio setting, then MODUS_UPDATE_URL, then the packaged default. */
export function getConfiguredFeedUrl(): string {
  const saved = readConfig().feedUrl;
  if (saved) return saved;
  const env = String(process.env.MODUS_UPDATE_URL || '').trim();
  if (env) return env;
  return readPackagedDefaults().feedUrl;
}

function feedSource(): 'config' | 'env' | 'package' | 'none' {
  if (readConfig().feedUrl) return 'config';
  if (String(process.env.MODUS_UPDATE_URL || '').trim()) return 'env';
  if (readPackagedDefaults().feedUrl) return 'package';
  return 'none';
}

export function getPublicBaseUrl(): string {
  const env = String(process.env.MODUS_DOWNLOAD_BASE_URL || process.env.MODUS_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (env) return env;
  return readPackagedDefaults().publicBaseUrl;
}

export function versionParts(version: string): number[] {
  const core = String(version || '').trim().replace(/^v/i, '').split(/[-+\s]/)[0];
  const parts = core.split('.').map((p) => {
    const n = Number.parseInt(p.replace(/[^\d].*$/, ''), 10);
    return Number.isFinite(n) ? n : 0;
  });
  while (parts.length < 3) parts.push(0);
  return parts;
}

/** Returns 1 when a is newer than b, -1 when older, 0 when equal. */
export function compareVersions(a: string, b: string): number {
  const av = versionParts(a);
  const bv = versionParts(b);
  const len = Math.max(av.length, bv.length);
  for (let i = 0; i < len; i++) {
    const x = av[i] || 0;
    const y = bv[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function parseNotes(input: unknown): string[] {
  const list = Array.isArray(input)
    ? input.map((x) => String(x ?? ''))
    : typeof input === 'string'
      ? input.split(/\r?\n/)
      : [];
  return list
    .map((line) => line.replace(/^[-*•]\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => line.slice(0, 300))
    .slice(0, 40);
}

let cachedCheck: UpdateCheck | null = null;
let cachedPending: PendingUpdate | null = null;
let checkInFlight: Promise<void> | null = null;
let downloadInFlight: Promise<void> | null = null;
let downloadState: DownloadState = { busy: false, phase: 'idle', percent: 0, bytes: 0, total: 0, error: '', version: '' };
let autoTimer: ReturnType<typeof setTimeout> | null = null;
let autoStarted = false;
let autoRunning = false;
let autoKickPending = false;
let nextAutoCheckAt = '';
let lastAutoRunAt = '';
let autoCycleStatus: UpdateAutoState['status'] = 'idle';
let autoCycleMessage = '';
let restartGuard: (() => string[]) | null = null;

function safeFilename(name: unknown): string {
  const value = String(name ?? '');
  return /^[A-Za-z0-9._-]+$/.test(value) ? value : '';
}

function normalizePending(raw: any): PendingUpdate | null {
  if (!raw || typeof raw !== 'object') return null;
  const version = String(raw.version || '').trim().replace(/^v/i, '');
  const filename = safeFilename(raw.filename);
  const sha256 = String(raw.sha256 || '').trim().toLowerCase();
  if (!version || !filename || !/^[a-f0-9]{64}$/.test(sha256)) return null;
  const size = Number(raw.size);
  return {
    version,
    filename,
    size: Number.isFinite(size) && size > 0 ? Math.round(size) : 0,
    sha256,
    downloadedAt: String(raw.downloadedAt || new Date().toISOString()),
    notes: parseNotes(raw.notes),
  };
}

function loadPending(): PendingUpdate | null {
  try {
    if (!existsSync(PENDING_FILE)) return null;
    const pending = normalizePending(JSON.parse(readFileSync(PENDING_FILE, 'utf8')));
    if (!pending) return null;
    const pkg = join(UPDATES_DIR, pending.filename);
    if (!existsSync(pkg)) return null;
    if (pending.size > 0 && statSync(pkg).size !== pending.size) return null;
    return pending;
  } catch {
    return null;
  }
}

cachedPending = loadPending();
if (cachedPending) {
  downloadState = { busy: false, phase: 'ready', percent: 100, bytes: cachedPending.size, total: cachedPending.size, error: '', version: cachedPending.version };
}

export function getUpdateStatus(): UpdateStatus {
  const cfg = readConfig();
  const feedUrl = getConfiguredFeedUrl();
  const standalone = process.platform === 'win32' && existsSync(join(ROOT, 'MODUS.exe'));
  const launcherRunning = String(process.env.MODUS_LAUNCHED_BY || '') === 'MODUS.exe';
  let autoStatus = autoCycleStatus;
  let autoMessage = autoCycleMessage;
  if (!cfg.autoUpdate) {
    autoStatus = 'disabled';
    autoMessage = 'Automatic updates are off.';
  } else if (!feedUrl) {
    autoStatus = 'no-feed';
    autoMessage = 'No update feed is configured.';
  }
  return {
    currentVersion: APP_VERSION,
    platform: platformForHost(),
    standalone,
    launcherRunning,
    feedUrl,
    feedSource: feedSource(),
    feedConfigured: Boolean(feedUrl),
    publicBaseUrl: getPublicBaseUrl(),
    autoRestartSupported: standalone && launcherRunning,
    check: cachedCheck ? { ...cachedCheck, notes: [...cachedCheck.notes], file: cachedCheck.file ? { ...cachedCheck.file } : null } : null,
    pending: cachedPending ? { ...cachedPending, notes: cachedPending.notes ? [...cachedPending.notes] : [] } : null,
    download: { ...downloadState },
    auto: {
      enabled: cfg.autoUpdate,
      skippedVersion: cfg.skippedVersion,
      nextCheckAt: cfg.autoUpdate && feedUrl ? nextAutoCheckAt : '',
      lastRunAt: lastAutoRunAt,
      status: autoStatus,
      message: autoMessage,
    },
  };
}

export async function setUpdateFeed(url: string): Promise<UpdateStatus> {
  const normalized = normalizeFeedUrl(url);
  updateConfig({ feedUrl: normalized, skippedVersion: '', autoAttempt: null });
  cachedCheck = null;
  autoCycleStatus = 'idle';
  autoCycleMessage = '';
  if (normalized && readConfig().autoUpdate) kickAutoUpdateSoon(800);
  return getUpdateStatus();
}

export function setAutoUpdate(enabled: boolean): UpdateStatus {
  const on = Boolean(enabled);
  updateConfig({ autoUpdate: on, ...(on ? { skippedVersion: '', autoAttempt: null } : {}) });
  if (on) {
    if (!autoRunning) {
      autoCycleStatus = 'idle';
      autoCycleMessage = '';
    }
    kickAutoUpdateSoon(500);
  } else {
    autoCycleStatus = 'disabled';
    autoCycleMessage = 'Automatic updates are off.';
    nextAutoCheckAt = '';
  }
  return getUpdateStatus();
}

function parseFeed(data: any, feedUrl: string, platform: UpdatePlatform): Omit<UpdateCheck, 'checkedAt' | 'available' | 'upToDate' | 'currentVersion'> {
  const feedVersion = String(data?.version || '').trim();
  const latestVersion = feedVersion.replace(/^v/i, '');
  if (!/^\d+(\.\d+)+/.test(latestVersion)) {
    throw new Error('The update feed does not contain a valid version.');
  }
  const publishedAt = String(data?.publishedAt || data?.builtAt || '').trim();
  const notes = parseNotes(data?.notes ?? data?.items ?? []);
  const files = Array.isArray(data?.files) ? data.files : [];
  let file: UpdateFileChoice | null = null;
  if (platform !== 'unsupported') {
    const match = files.find((f: any) => {
      if (!f || typeof f !== 'object') return false;
      const ids = [f.platform, f.platformId, f.id].map((x) => String(x || '').toLowerCase());
      return ids.includes(platform);
    });
    if (match) {
      const filename = safeFilename(match.filename);
      if (!filename) throw new Error(`The update feed has an invalid package filename for ${platform}.`);
      const sha256 = String(match.sha256 || '').trim().toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`The update feed is missing a valid SHA-256 hash for the ${platform} package.`);
      const url = normalizeFeedUrl(new URL(String(match.url || filename), feedUrl).toString());
      const sizeNum = Number(match.size);
      file = { platform, filename, url, size: Number.isFinite(sizeNum) && sizeNum > 0 ? Math.round(sizeNum) : 0, sha256 };
    }
  }
  return { latestVersion, publishedAt, notes, file, error: '', feedVersion };
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  const feedUrl = getConfiguredFeedUrl();
  if (!feedUrl) {
    cachedCheck = null;
    return getUpdateStatus();
  }
  if (checkInFlight) {
    await checkInFlight;
    return getUpdateStatus();
  }
  const platform = platformForHost();
  const currentVersion = APP_VERSION;
  checkInFlight = (async () => {
    try {
      const res = await fetch(feedUrl, {
        headers: { 'Cache-Control': 'no-cache', Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`The update feed returned HTTP ${res.status}.`);
      const text = await res.text();
      if (text.length > MAX_FEED_BYTES) throw new Error('The update feed file is too large.');
      let data: any;
      try { data = JSON.parse(text); } catch { throw new Error('The update feed is not valid JSON.'); }
      const parsed = parseFeed(data, feedUrl, platform);
      const cmp = compareVersions(parsed.latestVersion, currentVersion);
      const available = cmp > 0 && Boolean(parsed.file);
      let error = '';
      if (cmp > 0 && !parsed.file) {
        error = platform === 'unsupported'
          ? 'Automatic updates are available for Windows and Linux packages only.'
          : `Version ${parsed.latestVersion} is available, but the feed has no package for ${platform}.`;
      }
      cachedCheck = {
        checkedAt: new Date().toISOString(),
        latestVersion: parsed.latestVersion,
        available,
        upToDate: cmp <= 0,
        currentVersion,
        publishedAt: parsed.publishedAt,
        notes: parsed.notes,
        file: parsed.file,
        error,
        feedVersion: parsed.feedVersion,
      };
    } catch (e: any) {
      cachedCheck = {
        checkedAt: new Date().toISOString(),
        latestVersion: '',
        available: false,
        upToDate: false,
        currentVersion,
        publishedAt: '',
        notes: [],
        file: null,
        error: cleanErr(e),
        feedVersion: '',
      };
    } finally {
      checkInFlight = null;
    }
  })();
  await checkInFlight;
  return getUpdateStatus();
}

export async function startUpdateDownload(opts: { auto?: boolean } = {}): Promise<UpdateStatus> {
  if (downloadInFlight) return getUpdateStatus();
  if (!opts?.auto) {
    updateConfig({ skippedVersion: '', autoAttempt: null });
    autoCycleStatus = 'idle';
    autoCycleMessage = '';
  }
  if (!cachedPending) cachedPending = loadPending();
  if (cachedPending && cachedCheck && compareVersions(cachedPending.version, cachedCheck.latestVersion) >= 0) {
    downloadState = { busy: false, phase: 'ready', percent: 100, bytes: cachedPending.size, total: cachedPending.size, error: '', version: cachedPending.version };
    return getUpdateStatus();
  }
  if (!getConfiguredFeedUrl()) throw new Error('No update feed URL is configured.');
  if (!cachedCheck || cachedCheck.checkedAt === '') await checkForUpdates();
  const chk = cachedCheck as UpdateCheck | null;
  if (!chk) throw new Error('No update information is available. Check for updates first.');
  if (chk.error) throw new Error(chk.error);
  if (!chk.available || !chk.file) throw new Error('No newer update is available to download.');
  const file = { ...chk.file };
  const version = chk.latestVersion;
  const notes = [...chk.notes];
  downloadState = { busy: true, phase: 'downloading', percent: 0, bytes: 0, total: file.size || 0, error: '', version };
  downloadInFlight = (async () => {
    mkdirSync(UPDATES_DIR, { recursive: true });
    const tmp = join(UPDATES_DIR, `download-${Date.now()}.part`);
    let writer: ReturnType<ReturnType<typeof Bun.file>['writer']> | null = null;
    try {
      const res = await fetch(file.url, {
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(10 * 60 * 1000),
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`The update download returned HTTP ${res.status}.`);
      const headerLen = Number(res.headers.get('content-length') || 0);
      const total = file.size > 0 ? file.size : (Number.isFinite(headerLen) && headerLen > 0 ? headerLen : 0);
      downloadState = { busy: true, phase: 'downloading', percent: 0, bytes: 0, total, error: '', version };
      if (total > MAX_PACKAGE_BYTES) throw new Error('The update package is larger than the 600 MB limit.');
      const hash = createHash('sha256');
      writer = Bun.file(tmp).writer();
      let bytes = 0;
      const writeChunk = async (chunk: Uint8Array) => {
        bytes += chunk.byteLength;
        if (bytes > MAX_PACKAGE_BYTES) throw new Error('The update package is larger than the 600 MB limit.');
        hash.update(chunk);
        await writer!.write(chunk);
        await writer!.flush();
        downloadState.bytes = bytes;
        downloadState.percent = total > 0 ? Math.min(99, Math.round((bytes / total) * 100)) : 0;
      };
      if (res.body) {
        const reader = res.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.byteLength) await writeChunk(value);
        }
      } else {
        const buf = new Uint8Array(await res.arrayBuffer());
        await writeChunk(buf);
      }
      await writer.end();
      writer = null;
      downloadState.phase = 'verifying';
      const actualSize = statSync(tmp).size;
      if (file.size > 0 && actualSize !== file.size) {
        throw new Error(`The update file size does not match the feed (${actualSize} bytes instead of ${file.size}).`);
      }
      const actualSha = hash.digest('hex').toLowerCase();
      if (actualSha !== file.sha256.toLowerCase()) {
        throw new Error('The update file failed its SHA-256 check and was not installed. Try again or check the release feed.');
      }
      const dest = join(UPDATES_DIR, file.filename);
      rmSync(dest, { force: true });
      renameSync(tmp, dest);
      const pending: PendingUpdate = {
        version,
        filename: file.filename,
        size: actualSize,
        sha256: actualSha,
        downloadedAt: new Date().toISOString(),
        notes,
      };
      writeFileSync(PENDING_FILE, JSON.stringify(pending, null, 2) + '\n');
      rmSync(RESTART_FLAG, { force: true });
      cachedPending = pending;
      downloadState = { busy: false, phase: 'ready', percent: 100, bytes: actualSize, total: actualSize, error: '', version };
    } catch (e: any) {
      try { if (writer) await writer.end(); } catch { /* ignore */ }
      try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
      downloadState = { busy: false, phase: 'error', percent: 0, bytes: 0, total: file.size || 0, error: cleanErr(e), version };
    } finally {
      downloadInFlight = null;
    }
  })();
  // Give the download a moment to start or fail synchronously, then return the live status.
  await Promise.race([downloadInFlight, new Promise((resolve) => setTimeout(resolve, 60))]);
  return getUpdateStatus();
}

export function discardPendingUpdate(): UpdateStatus {
  if (downloadInFlight) throw new Error('The update is downloading. Wait for it to finish before discarding it.');
  if (!cachedPending) cachedPending = loadPending();
  const skippedVersion = cachedPending?.version || '';
  if (cachedPending) {
    try { rmSync(join(UPDATES_DIR, cachedPending.filename), { force: true }); } catch { /* ignore */ }
  }
  try { rmSync(PENDING_FILE, { force: true }); } catch { /* ignore */ }
  try { rmSync(RESTART_FLAG, { force: true }); } catch { /* ignore */ }
  cachedPending = null;
  downloadState = { busy: false, phase: 'idle', percent: 0, bytes: 0, total: 0, error: '', version: '' };
  if (skippedVersion) updateConfig({ skippedVersion, autoAttempt: null });
  if (autoCycleStatus === 'installing') {
    autoCycleStatus = 'waiting';
    autoCycleMessage = `Automatic updates are skipped for v${skippedVersion || 'this version'}. Press Download update to get it.`;
  }
  return getUpdateStatus();
}

export function armUpdateInstall(auto = false): { armed: boolean; autoRestart: boolean; restartRequired: boolean; version: string; message: string } {
  if (!cachedPending) cachedPending = loadPending();
  if (!cachedPending) throw new Error('No downloaded update is ready. Download the update first.');
  const pkg = join(UPDATES_DIR, cachedPending.filename);
  if (!existsSync(pkg)) throw new Error('The downloaded update package is missing. Download the update again.');
  if (compareVersions(cachedPending.version, APP_VERSION) <= 0) {
    throw new Error(`Update ${cachedPending.version} is already installed. Discard it and check for updates again.`);
  }
  if (auto) updateConfig({ autoAttempt: { version: cachedPending.version, at: new Date().toISOString() } });
  mkdirSync(UPDATES_DIR, { recursive: true });
  writeFileSync(RESTART_FLAG, new Date().toISOString() + '\n');
  downloadState = { ...downloadState, busy: false, phase: 'installing', percent: 100, bytes: cachedPending.size, total: cachedPending.size, error: '', version: cachedPending.version };
  const launcherRunning = String(process.env.MODUS_LAUNCHED_BY || '') === 'MODUS.exe';
  if (launcherRunning) {
    setTimeout(() => {
      try { process.exit(0); } catch { /* ignore */ }
    }, 1200);
  }
  return {
    armed: true,
    autoRestart: launcherRunning,
    restartRequired: !launcherRunning,
    version: cachedPending.version,
    message: launcherRunning
      ? `Update ${cachedPending.version} will install now and MODUS will restart.`
      : `Update ${cachedPending.version} is ready. Close MODUS and open MODUS again to finish.`,
  };
}

/** The server reports active work (render jobs, imports, workflows, live streams) that should delay an automatic restart. */
export function setUpdateRestartGuard(fn: () => string[]): void {
  restartGuard = fn;
}

function restartBlockers(): string[] {
  try {
    const list = restartGuard ? restartGuard() : [];
    return Array.isArray(list) ? list.map((x) => String(x || '').trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function scheduleAutoTick(delayMs: number): void {
  if (autoTimer) clearTimeout(autoTimer);
  const wait = Math.max(0, delayMs);
  nextAutoCheckAt = new Date(Date.now() + wait).toISOString();
  autoTimer = setTimeout(() => {
    autoTimer = null;
    void (async () => {
      await runAutoUpdateCycle().catch(() => { /* stored in auto state */ });
      if (autoKickPending) {
        autoKickPending = false;
        scheduleAutoTick(300);
      } else if (autoStarted) {
        scheduleAutoTick(AUTO_CHECK_INTERVAL_MS);
      }
    })();
  }, wait);
  try { (autoTimer as any).unref?.(); } catch { /* ignore */ }
}

/** Run a background update cycle soon (after a feed change, on/off toggle or manual check). */
export function kickAutoUpdateSoon(delayMs = 500): void {
  if (!autoStarted) return;
  if (autoRunning) {
    autoKickPending = true;
    return;
  }
  scheduleAutoTick(delayMs);
}

async function runAutoUpdateCycle(): Promise<void> {
  if (autoRunning) return;
  autoRunning = true;
  try {
    const cfg = readConfig();
    if (!cfg.autoUpdate) {
      autoCycleStatus = 'disabled';
      autoCycleMessage = 'Automatic updates are off.';
      return;
    }
    if (!getConfiguredFeedUrl()) {
      autoCycleStatus = 'no-feed';
      autoCycleMessage = 'No update feed is configured.';
      return;
    }
    if (downloadInFlight) {
      try { await downloadInFlight; } catch { /* stored in download status */ }
    }
    lastAutoRunAt = new Date().toISOString();
    autoCycleStatus = 'checking';
    autoCycleMessage = 'Checking for updates...';
    await checkForUpdates();
    const chk = cachedCheck;
    if (!chk) {
      autoCycleStatus = 'idle';
      autoCycleMessage = '';
      return;
    }
    if (chk.error) {
      autoCycleStatus = 'error';
      autoCycleMessage = `Update check failed: ${chk.error} MODUS will try again at the next check.`;
      return;
    }
    if (!chk.available || !chk.file) {
      autoCycleStatus = 'idle';
      autoCycleMessage = chk.upToDate ? `MODUS v${APP_VERSION} is up to date.` : '';
      return;
    }
    const latest = chk.latestVersion;
    const fresh = readConfig();
    if (fresh.skippedVersion && fresh.skippedVersion === latest) {
      autoCycleStatus = 'waiting';
      autoCycleMessage = `Automatic updates are skipped for v${latest}. Press Download update to get it.`;
      return;
    }
    if (fresh.autoAttempt && fresh.autoAttempt.version === latest) {
      const at = Date.parse(fresh.autoAttempt.at);
      if (Number.isFinite(at) && Date.now() - at < AUTO_ATTEMPT_GUARD_MS) {
        autoCycleStatus = 'error';
        autoCycleMessage = `Automatic update to v${latest} did not change the running version (still v${APP_VERSION}). Use Download update and Install manually, or wait for a newer release.`;
        return;
      }
    }
    let pending = cachedPending || loadPending();
    if (!pending || compareVersions(pending.version, latest) < 0) {
      autoCycleStatus = 'downloading';
      autoCycleMessage = `Downloading v${latest}...`;
      try {
        await startUpdateDownload({ auto: true });
      } catch (e: any) {
        autoCycleStatus = 'error';
        autoCycleMessage = `Automatic update download failed: ${cleanErr(e)}`;
        return;
      }
      if (downloadInFlight) {
        try { await downloadInFlight; } catch { /* stored in download status */ }
      }
      pending = cachedPending || loadPending();
      if (downloadState.phase === 'error') {
        autoCycleStatus = 'error';
        autoCycleMessage = `Automatic update download failed: ${downloadState.error || 'Unknown error.'}`;
        return;
      }
      if (!pending || pending.version !== latest) {
        autoCycleStatus = 'error';
        autoCycleMessage = 'The automatic update download did not finish. MODUS will try again at the next check.';
        return;
      }
    }
    if (existsSync(RESTART_FLAG)) {
      autoCycleStatus = 'installing';
      autoCycleMessage = `Update v${pending.version} is ready and installs the next time MODUS starts.`;
      return;
    }
    const blockers = restartBlockers();
    if (blockers.length > 0) {
      autoCycleStatus = 'waiting';
      autoCycleMessage = `Update v${pending.version} is downloaded and verified. It will install after this work finishes: ${blockers.join(', ')}.`;
      return;
    }
    try {
      const result = armUpdateInstall(true);
      autoCycleStatus = 'installing';
      autoCycleMessage = result.autoRestart
        ? `Installing v${pending.version} and restarting MODUS...`
        : `Update v${pending.version} is ready. It installs the next time MODUS starts.`;
    } catch (e: any) {
      autoCycleStatus = 'error';
      autoCycleMessage = `Automatic update install failed: ${cleanErr(e)}`;
    }
  } finally {
    autoRunning = false;
  }
}

/** Starts the automatic update loop: first check shortly after startup, then every 10 minutes while MODUS runs. */
export function startAutoUpdater(): void {
  if (autoStarted) return;
  autoStarted = true;
  scheduleAutoTick(AUTO_START_DELAY_MS);
}
