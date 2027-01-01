import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { db, now, uid, logActivity, DATA_DIR, ROOT, IMPORTS_DIR } from './db';
import { createAssetFromPath } from './storage';
import { FFMPEG } from './media';

// Remote recording import. The official YouTube Data API and Twitch Helix API list recordings (see social.ts).
// Neither platform offers an official download endpoint for recordings, so the actual file is fetched by the
// optional open-source yt-dlp tool on this computer. Nothing is downloaded until the user presses Import.

const PLATFORM_LABELS: Record<string, string> = { youtube: 'YouTube', twitch: 'Twitch' };
const STALE_IMPORT_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ACTIVE_IMPORTS = 5;

export class ImportError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type ToolStatus = { available: boolean; path: string | null; version?: string | null; source?: string | null; exeName?: string; toolsDir?: string; installHint?: string };

type CachedTool = { at: number; key: string; value: ToolStatus };
let cachedTool: CachedTool | null = null;

function toolCandidates(): string[] {
  const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const list: string[] = [];
  const envPath = (process.env.YTDLP_PATH || '').trim();
  if (envPath) list.push(envPath);
  for (const name of ['yt-dlp', 'yt-dlp.exe']) {
    const found = Bun.which(name);
    if (found) list.push(found);
  }
  list.push(join(DATA_DIR, 'tools', exeName), join(ROOT, 'data', 'tools', exeName), join(ROOT, 'tools', exeName));
  return list.filter((p, i) => p && list.indexOf(p) === i);
}

export async function ytdlpStatus(force = false): Promise<ToolStatus> {
  const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const toolsDir = join(DATA_DIR, 'tools');
  let found: string | null = null;
  for (const p of toolCandidates()) {
    try {
      if (existsSync(p) && statSync(p).isFile()) { found = p; break; }
    } catch { /* ignore */ }
  }
  const key = found || 'missing';
  if (!force && cachedTool && cachedTool.key === key && Date.now() - cachedTool.at < 15000) return cachedTool.value;
  const installHint = `yt-dlp is not installed. Download the single-file build (${exeName}) from https://github.com/yt-dlp/yt-dlp/releases/latest and place it in the data/tools folder inside the MODUS project ((or set YTDLP_PATH in .env and restart MODUS). Press Refresh status after you add the file.`;
  let value: ToolStatus = { available: false, path: null, exeName, toolsDir, installHint };
  if (found) {
    let version: string | null = null;
    try {
      const proc = Bun.spawn([found, '--version'], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', env: { ...process.env } });
      const timer = setTimeout(() => { try { proc.kill(); } catch { /* ignore */ } }, 4000);
      const out = await new Response(proc.stdout).text().catch(() => '');
      clearTimeout(timer);
      await proc.exited.catch(() => 0);
      const v = out.trim().split(/\r?\n/)[0] || '';
      if (v) version = v.slice(0, 40);
    } catch { /* keep version null */ }
    const envPath = (process.env.YTDLP_PATH || '').trim();
    const source = envPath && found === envPath ? 'YTDLP_PATH' : found === join(DATA_DIR, 'tools', exeName) || found === join(ROOT, 'data', 'tools', exeName) ? 'data/tools' : 'PATH';
    value = { available: true, path: found, version, source, exeName, toolsDir };
  }
  cachedTool = { at: Date.now(), key, value };
  return value;
}

export function normalizeImportUrl(raw: string): { url: string; platform: 'youtube' | 'twitch'; sourceId: string } {
  const input = String(raw || '').trim();
  if (!input) throw new ImportError(400, 'Paste a YouTube video link or a Twitch past-broadcast link.');
  if (input.length > 500) throw new ImportError(400, 'That link is too long.');
  let u: URL;
  try { u = new URL(input); } catch { throw new ImportError(400, 'That is not a valid link. Paste a full https:// link.'); }
  if (!['https:', 'http:'].includes(u.protocol)) throw new ImportError(400, 'Only http:// and https:// links are supported.');
  if (u.username || u.password) throw new ImportError(400, 'Links with a user name or password are not supported.');
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host === 'youtu.be') {
    const id = u.pathname.split('/').filter(Boolean)[0] || '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new ImportError(400, 'That YouTube link does not contain a valid video id.');
    return { url: `https://www.youtube.com/watch?v=${id}`, platform: 'youtube', sourceId: id };
  }
  if (host === 'youtube.com' || host === 'music.youtube.com') {
    let id = '';
    if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
    else if (/^\/(live|shorts|embed)\//.test(u.pathname)) id = u.pathname.split('/')[2] || '';
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
      throw new ImportError(400, 'Paste a single YouTube video link (youtube.com/watch?v=…, youtu.be/… or youtube.com/live/…). Playlists, channel pages and live streams are not supported.');
    }
    return { url: `https://www.youtube.com/watch?v=${id}`, platform: 'youtube', sourceId: id };
  }
  if (host === 'twitch.tv') {
    const m = u.pathname.match(/^\/videos\/(\d{5,})$/);
    if (!m) {
      throw new ImportError(400, 'Paste a single Twitch past-broadcast link (twitch.tv/videos/…). Channel pages and live streams are not supported here. Use the Twitch clip import panel for clips.');
    }
    return { url: `https://www.twitch.tv/videos/${m[1]}`, platform: 'twitch', sourceId: m[1] };
  }
  throw new ImportError(400, 'Only YouTube and Twitch links are supported. Other sites stay blocked on purpose.');
}

export function hydrateImport(row: any) {
  if (!row) return null;
  const { tmp_dir, ...rest } = row;
  return { ...rest, progress: Math.round(Number(rest.progress || 0) * 10) / 10, platformLabel: PLATFORM_LABELS[rest.platform] || rest.platform };
}

export function listImports(limit = 40) {
  const rows = db.query('SELECT * FROM remote_imports ORDER BY created_at DESC LIMIT ?').all(Math.max(1, Math.min(100, limit))) as any[];
  return rows.map(hydrateImport);
}

export async function createImport(opts: { url: string; title?: string | null; duration?: number | null; projectId?: string | null; userId: string | null }) {
  const target = normalizeImportUrl(opts.url);
  const tool = await ytdlpStatus();
  if (!tool.available) throw new ImportError(503, tool.installHint || 'yt-dlp is not installed.');
  const active = (db.query("SELECT COUNT(*) AS n FROM remote_imports WHERE status IN ('queued','downloading')").get() as any).n as number;
  if (active >= MAX_ACTIVE_IMPORTS) throw new ImportError(429, `MODUS already has ${MAX_ACTIVE_IMPORTS} imports in the queue. Wait for one to finish or cancel one first.`);
  const id = uid('imp_');
  const ts = now();
  const title = String(opts.title || '').replace(/\s+/g, ' ').trim().slice(0, 180) || `${PLATFORM_LABELS[target.platform]} video ${target.sourceId}`;
  const duration = Number.isFinite(Number(opts.duration)) && Number(opts.duration) > 0 ? Number(opts.duration) : null;
  db.query(`INSERT INTO remote_imports (id, platform, url, title, source_id, duration, project_id, user_id, status, progress, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?)`).run(
    id, target.platform, target.url, title, target.sourceId, duration, opts.projectId || null, opts.userId || null, ts, ts,
  );
  setTimeout(() => kickImportWorker(), 20);
  return hydrateImport(db.query('SELECT * FROM remote_imports WHERE id = ?').get(id));
}

function canManageImport(row: any, user: any): boolean {
  return row.user_id === user?.id || ['owner', 'admin'].includes(user?.role);
}

function cleanupDir(dir: string | null | undefined) {
  if (!dir) return;
  const base = join(IMPORTS_DIR);
  if (!dir.startsWith(base)) return;
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
}

const running = new Map<string, any>();
const cancelled = new Set<string>();

export function cancelImport(id: string, user: any) {
  const row = db.query('SELECT * FROM remote_imports WHERE id = ?').get(id) as any;
  if (!row) throw new ImportError(404, 'Import not found.');
  if (!canManageImport(row, user)) throw new ImportError(403, 'You cannot cancel this import.');
  if (!['queued', 'downloading'].includes(row.status)) throw new ImportError(409, 'This import already finished.');
  cancelled.add(id);
  const ts = now();
  db.query("UPDATE remote_imports SET status = 'cancelled', error = NULL, speed = '', eta = '', finished_at = ?, updated_at = ? WHERE id = ?").run(ts, ts, id);
  const proc = running.get(id);
  if (proc) { try { proc.kill(); } catch { /* ignore */ } }
  const dir = row.tmp_dir || join(IMPORTS_DIR, id);
  setTimeout(() => cleanupDir(dir), 400);
  return hydrateImport(db.query('SELECT * FROM remote_imports WHERE id = ?').get(id));
}

export function removeImport(id: string, user: any) {
  const row = db.query('SELECT * FROM remote_imports WHERE id = ?').get(id) as any;
  if (!row) throw new ImportError(404, 'Import not found.');
  if (!canManageImport(row, user)) throw new ImportError(403, 'You cannot remove this import.');
  if (['queued', 'downloading'].includes(row.status)) throw new ImportError(409, 'Cancel the import before you remove it.');
  cleanupDir(row.tmp_dir || join(IMPORTS_DIR, id));
  db.query('DELETE FROM remote_imports WHERE id = ?').run(id);
  return { ok: true };
}

function failImport(id: string, message: string) {
  const ts = now();
  db.query("UPDATE remote_imports SET status = 'failed', error = ?, speed = '', eta = '', finished_at = ?, updated_at = ? WHERE id = ? AND status = 'downloading'").run(String(message).slice(0, 800), ts, ts, id);
}

export function recoverImports() {
  const ts = now();
  db.query("UPDATE remote_imports SET status = 'failed', error = 'MODUS restarted during the download. Start the import again.', speed = '', eta = '', finished_at = ?, updated_at = ? WHERE status = 'downloading'").run(ts, ts);
  // Remove temporary download folders from failed, cancelled or deleted imports.
  try {
    for (const name of readdirSync(IMPORTS_DIR)) {
      const row = db.query('SELECT id FROM remote_imports WHERE id = ?').get(name) as any;
      if (!row || !existsSync(join(IMPORTS_DIR, name))) cleanupDir(join(IMPORTS_DIR, name));
    }
    // Remove finished import rows older than the retention window.
    const cutoff = new Date(Date.now() - STALE_IMPORT_MS).toISOString();
    db.query("DELETE FROM remote_imports WHERE status IN ('done','failed','cancelled') AND finished_at IS NOT NULL AND finished_at < ?").run(cutoff);
  } catch { /* ignore */ }
}

let importWorking = false;

export async function kickImportWorker() {
  if (importWorking) return;
  importWorking = true;
  try {
    while (true) {
      const next = db.query("SELECT * FROM remote_imports WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1").get() as any | null;
      if (!next) break;
      await runImport(next);
    }
  } finally {
    importWorking = false;
  }
}

function num(v: any): number {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatSpeed(bytesPerSec: number): string {
  if (!bytesPerSec) return '';
  const mb = bytesPerSec / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

function formatEta(raw: string): string {
  const s = String(raw || '').trim();
  if (!s || s === 'NA' || s === 'Unknown') return '';
  if (s.includes(':')) return s;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return '';
  const total = Math.round(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

function cleanFileName(title: string): string {
  return String(title || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
}

function friendlyYtDlpError(stderr: string, platform: string, code: number): string {
  const lines = String(stderr || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const errorLine = [...lines].reverse().find((l) => /^ERROR:/i.test(l)) || lines[lines.length - 1] || '';
  const text = `${errorLine}\n${lines.slice(-4).join(' ')}`;
  if (/Sign in to confirm|not a bot|use --cookies/i.test(text)) {
    return 'YouTube asked for a sign-in check. Set YTDLP_COOKIES_FROM_BROWSER=chrome (or edge/firefox) in .env, restart MODUS, then import again. Only download videos you own or that you have permission to save. You can also download the file from YouTube Studio and upload it in Asset Library.';
  }
  if (/Private video|members-only|Join this channel|age.?restricted/i.test(text)) {
    return 'This video is private, age-restricted or members-only. Set YTDLP_COOKIES_FROM_BROWSER to a browser where you are signed in (then restart MODUS), or download the file from YouTube Studio and upload it here.';
  }
  if (/subscriber|sub-only|subscription|subbed/i.test(text) && platform === 'twitch') {
    return 'This past broadcast is subscriber-only. Twitch does not allow download tools to fetch it. Download it from the Twitch Video Producer dashboard and upload the file in Asset Library.';
  }
  if (/does not exist|not found|404|no video|unavailable/i.test(text)) {
    return 'The platform did not find this recording. Check the link. Twitch past broadcasts expire after their retention period, and YouTube videos can be removed by their owner.';
  }
  if (/ffmpeg|ffprobe/i.test(text) && /not installed|not found|ffmpeg-location/i.test(text)) {
    return 'yt-dlp needs FFmpeg to merge this recording. Set FFMPEG_PATH in .env (or install FFmpeg on PATH), restart MODUS, then try again.';
  }
  if (/No space left|disk full/i.test(text)) return 'The disk is full. Free space on the data drive, then import again.';
  return `yt-dlp failed (exit ${code})${errorLine ? `: ${errorLine.replace(/^ERROR:\s*/i, '')}` : ''}`.slice(0, 700);
}

async function runCapture(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([cmd, ...args], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', env: { ...process.env } });
  const timer = setTimeout(() => { try { proc.kill(); } catch { /* ignore */ } }, timeoutMs);
  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text().catch(() => ''),
      new Response(proc.stderr).text().catch(() => ''),
      proc.exited.catch(() => -1),
    ]);
    clearTimeout(timer);
    return { code: Number(code) || 0, stdout, stderr };
  } catch {
    clearTimeout(timer);
    return { code: -1, stdout: '', stderr: '' };
  }
}

async function runImport(row: any) {
  const id = row.id;
  const ts = now();
  if (cancelled.has(id)) { cancelled.delete(id); return; }
  const tool = await ytdlpStatus();
  if (!tool.available || !tool.path) { failImport(id, tool.installHint || 'yt-dlp is not installed.'); return; }
  const dir = join(IMPORTS_DIR, id);
  try { mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  db.query("UPDATE remote_imports SET status = 'downloading', progress = 0, error = NULL, tmp_dir = ?, started_at = ?, updated_at = ? WHERE id = ?").run(dir, ts, ts, id);
  const cookieArgs: string[] = [];
  const browser = (process.env.YTDLP_COOKIES_FROM_BROWSER || '').trim();
  const cookieFile = (process.env.YTDLP_COOKIES_FILE || '').trim();
  if (browser) cookieArgs.push('--cookies-from-browser', browser);
  else if (cookieFile) cookieArgs.push('--cookies', cookieFile);
  const ffDir = dirname(FFMPEG);
  const platformLabel = PLATFORM_LABELS[row.platform] || row.platform;
  let title = String(row.title || '');
  const placeholder = /^(YouTube|Twitch) (video|recording) [A-Za-z0-9_-]+$/.test(title);
  let total = Number(row.total_bytes || 0) || 0;
  try {
    // Metadata pass gives the real title, duration and an estimated size for the progress bar.
    const meta = await runCapture(tool.path, ['--no-playlist', '--dump-single-json', '--skip-download', ...cookieArgs, row.url], 60000);
    if (meta.code === 0) {
      try {
        const j = JSON.parse(meta.stdout);
        if ((placeholder || !title) && j?.title) title = String(j.title).replace(/\s+/g, ' ').trim().slice(0, 180);
        const dur = Number(j?.duration || 0) || Number(row.duration || 0) || null;
        const est = Number(j?.filesize_approx || j?.filesize || 0) || 0;
        if (est > 0) total = est;
        if (!cancelled.has(id)) db.query("UPDATE remote_imports SET title = ?, duration = ?, total_bytes = ?, updated_at = ? WHERE id = ? AND status = 'downloading'").run(title || row.title, dur, total, now(), id);
      } catch { /* keep queued values */ }
    }
    if (cancelled.has(id)) { cleanupDir(dir); return; }
    const args = [
      '--no-playlist', '--newline', '--no-colors', '--progress',
      '--progress-template', 'download:MODUSP %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s',
      '-o', join(dir, 'media.%(ext)s'),
      '--merge-output-format', 'mp4',
      '-f', 'bv*[height<=1080]+ba/b[height<=1080]/b',
      ...(ffDir ? ['--ffmpeg-location', ffDir] : []),
      ...cookieArgs,
      row.url,
    ];
    const proc = Bun.spawn([tool.path, ...args], { cwd: dir, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', env: { ...process.env } });
    running.set(id, proc);
    let stderrText = '';
    const stderrPromise = new Response(proc.stderr).text().then((t) => { stderrText = t; }).catch(() => { /* ignore */ });
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let bytes = 0;
    let speed = '';
    let eta = '';
    let lastDb = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        if (!line.startsWith('MODUSP ')) continue;
        const parts = line.slice(7).trim().split(/\s+/);
        const dl = num(parts[0]);
        const tot = num(parts[1]) || num(parts[2]) || 0;
        const sp = num(parts[3]);
        const et = parts[4] || '';
        if (dl > 0) bytes = dl;
        if (tot > 0) total = tot;
        if (sp > 0) speed = formatSpeed(sp);
        if (et) eta = formatEta(et);
        if (cancelled.has(id)) { try { proc.kill(); } catch { /* ignore */ } break; }
        const t = Date.now();
        if (t - lastDb >= 900) {
          lastDb = t;
          const pct = total > 0 ? Math.min(99, (bytes / total) * 100) : 0;
          db.query("UPDATE remote_imports SET progress = ?, bytes = ?, total_bytes = ?, speed = ?, eta = ?, updated_at = ? WHERE id = ? AND status = 'downloading'").run(pct, bytes, total, speed, eta, now(), id);
        }
      }
      if (cancelled.has(id)) { try { proc.kill(); } catch { /* ignore */ } break; }
    }
    const code = Number(await proc.exited.catch(() => -1)) || 0;
    await stderrPromise;
    running.delete(id);
    const current = db.query('SELECT status FROM remote_imports WHERE id = ?').get(id) as any;
    if (cancelled.has(id) || current?.status === 'cancelled') { cleanupDir(dir); return; }
    if (code !== 0) {
      failImport(id, friendlyYtDlpError(stderrText, row.platform, code));
      cleanupDir(dir);
      return;
    }
    const files = readdirSync(dir)
      .filter((f) => !f.startsWith('.') && !/\.(part|ytdl|temp|json|description|vtt|srt|jpg|jpeg|png|webp)$/i.test(f))
      .map((f) => ({ f, size: statSync(join(dir, f)).size }))
      .filter((x) => x.size > 1000)
      .sort((a, b) => b.size - a.size);
    if (!files.length) {
      failImport(id, 'yt-dlp finished but did not leave a media file. Check free disk space, then try again.');
      cleanupDir(dir);
      return;
    }
    const outPath = join(dir, files[0].f);
    const ext = extname(files[0].f).slice(1).toLowerCase() || 'mp4';
    const isAudio = ['mp3', 'm4a', 'aac', 'opus', 'ogg', 'flac', 'wav'].includes(ext);
    const finalTitle = cleanFileName(title) || `${platformLabel} recording`;
    db.query("UPDATE remote_imports SET progress = 99, bytes = ?, total_bytes = ?, updated_at = ? WHERE id = ? AND status = 'downloading'").run(files[0].size, Math.max(total, files[0].size), now(), id);
    const asset = await createAssetFromPath(outPath, {
      name: `${platformLabel} — ${finalTitle}.${ext}`.slice(0, 200),
      kind: isAudio ? 'audio' : 'video', ext,
      projectId: row.project_id || null, ownerId: row.user_id || null,
      tags: [row.platform, 'recording', 'stream', 'imported'],
      source: `${row.platform}-import`,
      meta: { remoteUrl: row.url, platform: row.platform, sourceId: row.source_id, importedAt: now(), engine: 'yt-dlp' },
      move: true,
    });
    const doneTs = now();
    db.query("UPDATE remote_imports SET status = 'done', progress = 100, asset_id = ?, title = ?, bytes = ?, total_bytes = ?, error = NULL, speed = '', eta = '', finished_at = ?, updated_at = ? WHERE id = ?").run(asset.id, finalTitle, files[0].size, Math.max(total, files[0].size), doneTs, doneTs, id);
    cleanupDir(dir);
    logActivity(row.user_id || null, 'import.done', `Imported ${platformLabel} recording "${finalTitle}" (${Math.round(files[0].size / (1024 * 1024))} MB).`);
  } catch (e: any) {
    running.delete(id);
    const current = db.query('SELECT status FROM remote_imports WHERE id = ?').get(id) as any;
    if (!cancelled.has(id) && current?.status !== 'cancelled') failImport(id, String(e?.message || e || 'Import failed.').slice(0, 700));
    cleanupDir(dir);
  } finally {
    running.delete(id);
    cancelled.delete(id);
  }
}
