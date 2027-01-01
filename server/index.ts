import { existsSync, statSync, unlinkSync, mkdirSync, accessSync, constants as fsConstants } from 'node:fs';
import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { join, resolve, extname, basename, isAbsolute } from 'node:path';
import {
  db, now, uid, json, parseJson, getSetting, setSetting, allSettings, logActivity, assetRow, hydrateAsset, projectRow,
  canSeeProject, canEditProject, ROOT, DATA_DIR, UPLOAD_DIR, OUTPUT_DIR, SEED_DIR,
} from './db';
import { createAssetFromBuffer, createAssetFromPath, addAssetVersion, restoreAssetVersion, deleteAsset, duplicateAsset, mimeFromExt } from './storage';
import {
  scanStreamElements, scanMusicClips, transcribeWithWhisper, kindFromMime, probeMedia, parseSubtitle, buildSrt, buildVtt, mediaClass, imageOp,
} from './media';
import { detectElementsWithVision } from './vision';
import {
  CONTENT_PROFILES, DIMENSION_KEYS, DIMENSION_LABELS, BUILTIN_GAME_PROFILES, listGameProfiles, saveGameProfile,
  deleteGameProfile, importGameProfilePack, getClipperSettings, setClipperSettings,
} from './clipperPro';
import { runClipperAnalysis } from './clipperEngine';
import { getPreferenceProfile, recordFeedback, savePerformance, resetPreferences } from './clipperLearning';
import { interpretAssistantQuery, searchAssistantClips, type AssistantClip } from './clipperAssist';
import { collectSystemInfo, aiStatus, clearAiCache, MODEL_CATALOG, modelCompatibility, getComfyStatus, chatLLM, llmConfigured, getLlmStatus } from './ai';
import { enqueueJob, hydrateJob, cancelJob, recoverJobs, kickWorker } from './jobs';
import { executeWorkflowRun } from './workflows';
import { planCreativeRequest, executeCorePlan, hydrateCoreMessage } from './core';
import {
  socialStatus, publishPost, hydratePost, processScheduledPosts, createOAuthStart, handleOAuthCallback, disconnectPlatform, testPlatform, listTwitchClips, importTwitchClip,
  listYouTubeRecordings, listTwitchVideos,
} from './social';
import { getMediaAnalysis, planEdit, transcribeAsset } from './ai-edit';
import { initUpload, appendChunk, completeUpload, cancelUpload, getUpload, cleanupStaleUploads, UploadError } from './uploads';
import { ytdlpStatus, createImport, listImports, cancelImport, removeImport, kickImportWorker, recoverImports, ImportError } from './recording-import';
import { seedWorkspace } from './seed';
import { listBackups, createBackup, restoreBackup, deleteBackup } from './backups';
import { APP_VERSION } from '../src/lib/changelog';
import { startSystemMediaWatch, getDeviceMediaStatus, getDeviceNowPlaying } from './system-media';
import { StreamError, streamWebSocket, handleStreamUpgrade, getStreamStatus, startStreamSession, stopStreamSession } from './stream';
import { getStreamPluginCatalog, clearStreamPluginCache } from './streamPlugins';
import { getUpdateStatus, checkForUpdates, setAutoUpdate, startUpdateDownload, armUpdateInstall, discardPendingUpdate, setUpdateRestartGuard, kickAutoUpdateSoon, startAutoUpdater } from './updater';
import { getAutofixInfo, listBugReports, getBugReport, createBugReport, getBugPatch, recoverBugReports, kickAutofixWorker } from './autofix';
import { pluginCatalog, installPlugin, uninstallPlugin, togglePlugin, savePluginSettings, setPluginDirs, checkPluginUpdates, pluginSdkBundle, validateManifest as validatePluginManifest } from './videoPlugins';
import { listMusicProviders, listMusicHistory, updateMusicProvider, testMusicProvider, validateMusicAiInput, assertProviderCanGenerate, resolveStemProvider } from './musicAi';
import { scanMusicPlugins, getMusicPluginPaths, setMusicPluginPaths, getMusicPluginSdk } from './musicPlugins';

const PORT = Number(process.env.MODUS_PORT || 8787);
// Named loopback address for this studio. Browsers resolve *.localhost to this computer without a hosts file entry.
const LOCAL_HOST = process.env.MODUS_LOCAL_HOST || 'modus-studio.localhost';
const LOCAL_URL = `http://${LOCAL_HOST}:${PORT}`;
const DIST_DIR = join(ROOT, 'dist');
// Remote access settings. Default stays loopback-only. MODUS_HOST=0.0.0.0 shares
// the app with other devices on the network; MODUS_ACCESS_KEY protects them.
const HOST = (process.env.MODUS_HOST || '127.0.0.1').trim();
const ACCESS_KEY = (process.env.MODUS_ACCESS_KEY || '').trim();
const REMOTE_COOKIE = 'modus_remote';
const REMOTE_COOKIE_VALUE = ACCESS_KEY ? createHmac('sha256', ACCESS_KEY).update('modus-remote-access-v1').digest('hex') : '';
// Large uploads stream to disk in resumable chunks. The size ceiling is configurable (default 25 GB); duration is never capped.
const MAX_UPLOAD_GB = Math.max(1, Math.min(512, Number(process.env.MODUS_MAX_UPLOAD_GB || 25) || 25));
const MAX_UPLOAD_BYTES = Math.floor(MAX_UPLOAD_GB * 1024 * 1024 * 1024);

// Local Now Playing API: in-memory state reported by the studio players. Never written to the database.
type NowPlayingTrack = { playing: true; title: string; source: string; kind: string; detail: string; startedAt: number; updatedAt: number };
let nowPlayingState: NowPlayingTrack | null = null;
const npClean = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const ok = (data: any, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const fail = (message: string, status = 400) => {
  const res = ok({ error: message }, status);
  return res;
};

function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local';
}

function sanitizeUser(row: any) {
  if (!row) return null;
  const { password_hash, ...rest } = row;
  return rest;
}

// MODUS runs as one local studio with no sign-in. Every request uses the local
// studio profile on this computer (the first active owner, or any active profile).
function localOwner(): any | null {
  return (db.query("SELECT * FROM users WHERE role = 'owner' AND active = 1 ORDER BY created_at ASC LIMIT 1").get() as any)
    || (db.query('SELECT * FROM users WHERE active = 1 ORDER BY created_at ASC LIMIT 1').get() as any)
    || null;
}

function authUser(_req: Request): any | null {
  return localOwner();
}

function requireUser(req: Request): any {
  const u = authUser(req);
  if (!u) throw new HttpError(500, 'No local studio profile exists. Restore a backup, or reset the data folder to create one.');
  return u;
}

function requireWriter(user: any) {
  if (!['owner', 'admin', 'editor'].includes(user.role)) throw new HttpError(403, 'Your role has read-only access.');
}

function requireOwner(user: any) {
  if (user.role !== 'owner') throw new HttpError(403, 'Only the studio owner can do this.');
}

function requireAdmin(user: any) {
  if (!['owner', 'admin'].includes(user.role)) throw new HttpError(403, 'Owner or admin access is required.');
}

async function readJson(req: Request): Promise<any> {
  try {
    const data = await req.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function accessLog(user: any, action: string, detail: string, req: Request) {
  logActivity(user?.id || null, action, detail, clientIp(req));
}

// Loopback hosts accepted as "this computer": 127.0.0.1, localhost and any *.localhost name
// (for example modus-studio.localhost). Other origins stay blocked for write requests.
function isLoopbackHost(hostname: string): boolean {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1';
}

function isLoopbackBind(host: string): boolean {
  const h = String(host || '').toLowerCase();
  return !h || h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

// Same-origin writes are allowed for the host the browser used (localhost, LAN IP
// or a tunnel domain), plus MODUS_PUBLIC_URL. Other websites stay blocked.
function guardOrigin(req: Request) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
  const origin = req.headers.get('origin');
  if (!origin) return;
  try {
    const o = new URL(origin);
    if (isLoopbackHost(o.hostname)) return;
    const allowed: string[] = [];
    for (const h of [req.headers.get('host'), req.headers.get('x-forwarded-host')]) {
      if (h) allowed.push(h.split(',')[0].trim().toLowerCase());
    }
    const pub = process.env.MODUS_PUBLIC_URL;
    if (pub) {
      try { const p = new URL(pub); allowed.push(p.host.toLowerCase(), p.hostname.toLowerCase()); } catch { /* ignore bad value */ }
    }
    const originHost = o.hostname.toLowerCase();
    const originHostPort = o.host.toLowerCase();
    for (const cand of allowed) {
      if (!cand) continue;
      const name = cand.startsWith('[') ? cand.slice(1, cand.indexOf(']')) : cand.split(':')[0];
      if (name === originHost || cand === originHostPort) return;
    }
    throw new HttpError(403, 'Cross-origin write requests are blocked.');
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(403, 'Invalid origin.');
  }
}

// ---------- Remote access gate & downloads ----------

function isLoopbackAddress(address?: string | null): boolean {
  const a = String(address || '').toLowerCase();
  return !a || a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function hasProxyForwarding(req: Request): boolean {
  return Boolean(
    req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') ||
    req.headers.get('cf-connecting-ip') || req.headers.get('forwarded'),
  );
}

function remoteKeyNeeded(req: Request, srv: any): boolean {
  if (!ACCESS_KEY) return false;
  if (hasProxyForwarding(req)) return true;
  let ip = '';
  try { ip = srv?.requestIP?.(req)?.address || ''; } catch { ip = ''; }
  return !isLoopbackAddress(ip);
}

function constantTimeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

function readCookie(req: Request, name: string): string {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return part.slice(i + 1).trim(); }
    }
  }
  return '';
}

function remoteAuthorized(req: Request): boolean {
  return Boolean(REMOTE_COOKIE_VALUE) && constantTimeEqual(readCookie(req, REMOTE_COOKIE), REMOTE_COOKIE_VALUE);
}

function safeNext(value: string | null | undefined): string {
  const s = String(value || '/');
  return s.startsWith('/') && !s.startsWith('//') ? s : '/';
}

function escapeAttr(value: string): string {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

function remoteLoginPage(url: URL): Response {
  const err = url.searchParams.get('error') === '1';
  const next = safeNext(url.searchParams.get('next'));
  const keyConfigured = Boolean(ACCESS_KEY);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MODUS — Remote access</title><link rel="icon" type="image/png" href="/favicon.png"><style>
  :root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(900px 500px at 50% 0%,rgba(255,35,51,.16),transparent 60%),#070707;color:#f2f2f2;font-family:system-ui,'Segoe UI',sans-serif;padding:24px}
  .card{width:min(420px,100%);background:linear-gradient(180deg,#161616,#101010);border:1px solid #2a2a2a;border-radius:18px;padding:28px;box-shadow:0 24px 70px rgba(0,0,0,.6)}
  .brand{display:flex;align-items:center;gap:11px;font-weight:900;letter-spacing:.04em;font-size:25px;font-style:italic;line-height:1}.brand .face{width:48px;height:48px;flex-shrink:0;border-radius:11px;object-fit:cover;background:#080000;border:1px solid rgba(255,255,255,.1);box-shadow:0 0 18px rgba(255,35,51,.3)}.brand span{color:#ff2333}.brand small{display:block;font-style:normal;font-size:9.5px;letter-spacing:.2em;color:#888;margin-top:4px;font-weight:600}
  h1{font-size:21px;margin:22px 0 6px}p{color:#9a9a9a;font-size:13.5px;line-height:1.55;margin:0 0 18px}
  label{display:block;font-size:10px;letter-spacing:.14em;color:#9a9a9a;font-weight:700;margin-bottom:6px}input[type=password]{width:100%;height:42px;border-radius:10px;border:1px solid #333;background:#0b0b0b;color:#fff;padding:0 12px;font-size:14px;outline:none}input[type=password]:focus{border-color:#ff2333;box-shadow:0 0 0 3px rgba(255,35,51,.18)}
  button{width:100%;height:42px;margin-top:14px;border-radius:10px;border:0;background:linear-gradient(180deg,#ff4652,#e01b27);color:#fff;font-weight:800;font-size:13px;letter-spacing:.06em;cursor:pointer}
  .err{background:rgba(255,35,51,.1);border:1px solid rgba(255,35,51,.35);color:#ff9aa2;border-radius:9px;padding:9px 11px;font-size:12.5px;margin-bottom:14px}
  .note{font-size:11.5px;color:#777;line-height:1.5;margin:16px 0 0}.note b{color:#aaa}
  </style></head><body><main class="card"><div class="brand"><img class="face" src="/modus-face.png" alt=""><div>MOD<span>U</span>S<small>CVG NETWORK STUDIOS</small></div></div><h1>Remote access is protected</h1><p>This MODUS studio is open to other devices, but it needs the access key from the host computer.</p>${err ? '<div class="err">Wrong access key. Try again.</div>' : ''}${keyConfigured ? `<form method="post" action="/api/remote-login"><input type="hidden" name="next" value="${escapeAttr(next)}"><label for="key">ACCESS KEY</label><input id="key" name="key" type="password" autocomplete="current-password" autofocus required placeholder="Enter MODUS_ACCESS_KEY"><button type="submit">UNLOCK MODUS</button></form><p class="note">The key is in the <b>.env</b> file on the host computer as <b>MODUS_ACCESS_KEY</b>. Use HTTPS when you connect through the internet.</p>` : '<p class="note">No <b>MODUS_ACCESS_KEY</b> is configured on the host computer, so remote access is not available in a safe way. Set MODUS_ACCESS_KEY in .env and restart MODUS.</p>'}</main></body></html>`;
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function handleRemoteLogin(req: Request): Promise<Response> {
  let key = '';
  let next = '/';
  try {
    const form = new URLSearchParams(await req.text());
    key = form.get('key') || '';
    next = safeNext(form.get('next'));
  } catch { /* empty form */ }
  if (!ACCESS_KEY) {
    return new Response(null, { status: 303, headers: { Location: `/remote-login?error=1&next=${encodeURIComponent(next)}`, 'Cache-Control': 'no-store' } });
  }
  if (constantTimeEqual(key, ACCESS_KEY)) {
    return new Response(null, {
      status: 303,
      headers: {
        Location: next,
        'Set-Cookie': `${REMOTE_COOKIE}=${REMOTE_COOKIE_VALUE}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
        'Cache-Control': 'no-store',
      },
    });
  }
  return new Response(null, { status: 303, headers: { Location: `/remote-login?error=1&next=${encodeURIComponent(next)}`, 'Cache-Control': 'no-store' } });
}

// Requests from other devices (or through a tunnel) must show the access key
// when MODUS_ACCESS_KEY is set. Loopback requests on this computer stay keyless.
function remoteAccessGate(req: Request, url: URL, srv: any): Response | null {
  if (!remoteKeyNeeded(req, srv)) return null;
  const pathname = url.pathname;
  if (pathname === '/remote-login' && (req.method === 'GET' || req.method === 'HEAD')) return null;
  if (pathname === '/api/remote-login' && req.method === 'POST') return null;
  // Public brand images shown on the remote login page and browser tab.
  if ((req.method === 'GET' || req.method === 'HEAD') && ['/modus-face.png', '/favicon.png', '/apple-touch-icon.png'].includes(pathname)) return null;
  if (remoteAuthorized(req)) return null;
  if (pathname === '/remote-logout') {
    return new Response(null, { status: 302, headers: { Location: '/remote-login', 'Set-Cookie': `${REMOTE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`, 'Cache-Control': 'no-store' } });
  }
  if (pathname.startsWith('/api/') || pathname === '/api/stream/ingest') {
    return fail('Remote access key required. Open the app in a browser and enter the access key from the host .env file.', 401);
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    const next = pathname + (url.search || '');
    return new Response(null, { status: 302, headers: { Location: `/remote-login?next=${encodeURIComponent(next)}`, 'Cache-Control': 'no-store' } });
  }
  return fail('Remote access key required.', 401);
}

function lanUrls(): string[] {
  const out: string[] = [];
  try {
    const nets = networkInterfaces();
    for (const list of Object.values(nets)) {
      for (const n of list || []) {
        if (n && n.family === 'IPv4' && !n.internal) out.push(`http://${n.address}:${PORT}`);
      }
    }
  } catch { /* ignore interface errors */ }
  return [...new Set(out)];
}

// ---------- Hydration helpers ----------

function hydrateProject(row: any) {
  if (!row) return null;
  const meta = parseJson(row.meta, {});
  const cover = row.cover_asset_id ? assetRow(row.cover_asset_id) : null;
  const owner = row.owner_id ? (db.query('SELECT name, email FROM users WHERE id = ?').get(row.owner_id) as any) : null;
  const assetCount = (db.query('SELECT COUNT(*) AS n FROM assets WHERE project_id = ?').get(row.id) as any)?.n || 0;
  const memberCount = (db.query('SELECT COUNT(*) AS n FROM project_members WHERE project_id = ?').get(row.id) as any)?.n || 0;
  return {
    ...row,
    meta,
    coverUrl: cover ? `/api/assets/${cover.id}/thumb?v=${cover.updated_at || cover.version}` : null,
    ownerName: owner?.name || 'Unassigned',
    ownerEmail: owner?.email || '',
    assetCount,
    memberCount,
  };
}

function hydrateClip(row: any) {
  if (!row) return null;
  const exported = row.exported_asset_id ? assetRow(String(row.exported_asset_id)) : null;
  return {
    ...row,
    exportedAssetId: exported?.id || null,
    exportedFileUrl: exported ? `/api/assets/${exported.id}/file` : '',
    exportedDownloadUrl: exported ? `/api/assets/${exported.id}/download` : '',
    exportedThumbUrl: exported ? `/api/assets/${exported.id}/thumb` : '',
    tags: parseJson(row.tags, []),
    dimensions: parseJson(row.dimensions, {}),
    reasons: parseJson(row.reasons, []),
    evidence: parseJson(row.evidence, []),
    suggestions: parseJson(row.suggestions, {}),
    favorite: Boolean(row.favorite),
    classification: row.classification || '',
    category: row.category || '',
    summary: row.summary || '',
    quote: row.quote || '',
    source: row.source || '',
    thumbUrl: `/api/assets/${row.asset_id}/thumb`,
    assetFileUrl: `/api/assets/${row.asset_id}/file`,
    assetThumbUrl: `/api/assets/${row.asset_id}/thumb`,
    ...(row.asset_name ? { assetName: row.asset_name } : {}),
  };
}

function visibleProjects(user: any, extraWhere = '', params: any[] = []) {
  const where: string[] = ['1=1'];
  const args: any[] = [];
  if (!['owner', 'admin'].includes(user.role)) {
    where.push('(p.owner_id = ? OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ?))');
    args.push(user.id, user.id);
  }
  if (extraWhere) where.push(extraWhere);
  args.push(...params);
  const rows = db.query(`SELECT p.* FROM projects p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC`).all(...args);
  return rows.map(hydrateProject);
}

function visibleAssets(user: any, opts: { kind?: string; projectId?: string; folderId?: string; q?: string; tag?: string; limit?: number; sort?: string; ids?: string[] } = {}) {
  const where: string[] = ['1=1'];
  const args: any[] = [];
  if (!['owner', 'admin'].includes(user.role)) {
    where.push('(a.project_id IS NULL OR a.project_id IN (SELECT id FROM projects WHERE owner_id = ? UNION SELECT project_id FROM project_members WHERE user_id = ?))');
    args.push(user.id, user.id);
  }
  if (opts.kind) { where.push('a.kind = ?'); args.push(opts.kind); }
  if (opts.projectId === 'none') where.push('a.project_id IS NULL');
  else if (opts.projectId) { where.push('a.project_id = ?'); args.push(opts.projectId); }
  if (opts.folderId) { where.push('a.folder_id = ?'); args.push(opts.folderId); }
  if (opts.q) { where.push('(a.name LIKE ? OR a.tags LIKE ? OR a.source LIKE ?)'); const like = `%${opts.q}%`; args.push(like, like, like); }
  if (opts.tag) { where.push('a.tags LIKE ?'); args.push(`%"${opts.tag}"%`); }
  const order = opts.sort === 'name' ? 'a.name ASC' : opts.sort === 'size' ? 'a.size DESC' : 'a.created_at DESC';
  const limit = Math.max(1, Math.min(500, Number(opts.limit || 200)));
  const rows = db.query(`SELECT a.* FROM assets a WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${limit}`).all(...args);
  let assets = rows.map(hydrateAsset);
  if (opts.ids?.length) {
    const map = new Map(assets.map((a: any) => [a.id, a]));
    assets = opts.ids.map((id) => map.get(id)).filter(Boolean);
  }
  return assets;
}

function canAccessAsset(user: any, row: any): boolean {
  if (!row) return false;
  if (!row.project_id) return true;
  return canSeeProject(user, row.project_id);
}

function serveStoredFile(req: Request, path: string, mime: string, downloadName?: string): Response {
  if (!existsSync(path)) throw new HttpError(404, 'File is missing from storage.');
  const size = statSync(path).size;
  const headers: Record<string, string> = {
    'Content-Type': mime || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=300',
  };
  if (downloadName) headers['Content-Disposition'] = `attachment; filename="${downloadName.replace(/["\r\n]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`;
  const range = req.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      let start = m[1] ? Number(m[1]) : 0;
      let end = m[2] ? Number(m[2]) : size - 1;
      if (!m[1] && m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
      end = Math.min(end, size - 1);
      return new Response(Bun.file(path).slice(start, end + 1), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
    }
  }
  return new Response(Bun.file(path), { headers: { ...headers, 'Content-Length': String(size) } });
}

function formatBytesShort(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${b} B`;
}

// ---------- Job helpers ----------

const ALLOWED_JOB_TYPES = new Set(['image_generate', 'image_op', 'motion_video', 'music_video_render', 'timeline_render', 'videopro_render', 'audio_fx', 'audio_sfx', 'gif', 'convert', 'caption_burn', 'clip_export', 'music_ai_generate', 'music_ai_stems']);

function visibleJobs(user: any, limit = 50) {
  let rows: any[];
  if (['owner', 'admin'].includes(user.role)) rows = db.query('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?').all(limit);
  else rows = db.query('SELECT * FROM jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(user.id, limit);
  return rows.map((j) => {
    const h = hydrateJob(j);
    const assetId = h.output?.asset?.id || h.output?.assets?.[0]?.id;
    if (assetId) {
      const row = assetRow(assetId);
      if (row) h.asset = hydrateAsset(row);
    }
    return h;
  });
}

// ---------- Route handler ----------

async function handleApi(req: Request, url: URL): Promise<Response> {
  const method = req.method.toUpperCase();
  const pathname = url.pathname;
  const seg = pathname.split('/').filter(Boolean); // e.g. ['api','assets','id']
  guardOrigin(req);

  // ----- Standalone app updates (feed check, verified download, launcher-applied install) -----
  if (pathname === '/api/update/status' && method === 'GET') return ok(getUpdateStatus());
  if (pathname === '/api/update/check' && method === 'POST') {
    const actor = requireUser(req);
    requireWriter(actor);
    const status = await checkForUpdates();
    const detail = status.check?.error
      ? `Checked for updates: ${status.check.error}`
      : `Checked for updates: current ${status.currentVersion}, latest ${status.check?.latestVersion || 'unknown'}${status.check?.available ? ' (update available)' : ''}.`;
    accessLog(actor, 'update.check', detail, req);
    if (status.auto.enabled && status.feedConfigured) kickAutoUpdateSoon(300);
    return ok(status);
  }
  if (pathname === '/api/update/auto' && method === 'PUT') {
    const actor = requireUser(req);
    requireWriter(actor);
    const body = await readJson(req);
    const status = setAutoUpdate(body?.enabled === true);
    accessLog(actor, 'update.auto', status.auto.enabled ? 'Turned automatic updates on.' : 'Turned automatic updates off.', req);
    return ok(status);
  }
  if (pathname === '/api/update/download' && method === 'POST') {
    const actor = requireUser(req);
    requireWriter(actor);
    try {
      const status = await startUpdateDownload();
      accessLog(actor, 'update.download', `Started update download${status.download.version ? ` ${status.download.version}` : ''}.`, req);
      return ok(status);
    } catch (e: any) {
      throw new HttpError(400, String(e?.message || e || 'Could not start the update download.'));
    }
  }
  if (pathname === '/api/update/install' && method === 'POST') {
    const actor = requireUser(req);
    requireWriter(actor);
    try {
      const result = armUpdateInstall();
      accessLog(actor, 'update.install', result.message, req);
      return ok({ ...result, status: getUpdateStatus() });
    } catch (e: any) {
      throw new HttpError(400, String(e?.message || e || 'Could not install the update.'));
    }
  }
  if (pathname === '/api/update/pending' && method === 'DELETE') {
    const actor = requireUser(req);
    requireWriter(actor);
    try {
      const status = discardPendingUpdate();
      accessLog(actor, 'update.pending.discard', 'Discarded the downloaded update.', req);
      return ok(status);
    } catch (e: any) {
      throw new HttpError(400, String(e?.message || e || 'Could not discard the downloaded update.'));
    }
  }

  // ----- Bug reports and automatic fixes (source checkout only) -----
  if (pathname === '/api/bugs' && method === 'GET') {
    requireUser(req);
    return ok({ autofix: getAutofixInfo(), reports: listBugReports(25) });
  }
  if (pathname === '/api/bugs' && method === 'POST') {
    const actor = requireUser(req);
    requireWriter(actor);
    const body = await readJson(req);
    try {
      const report = createBugReport({ title: body.title, description: body.description }, actor);
      accessLog(actor, 'bug.report', `Reported bug: ${report.title}`, req);
      return ok({ report, autofix: getAutofixInfo() });
    } catch (e: any) {
      throw new HttpError(400, String(e?.message || e || 'Could not save the bug report.'));
    }
  }
  if (seg[1] === 'bugs' && seg[2] && seg.length === 3 && method === 'GET') {
    requireUser(req);
    const report = getBugReport(seg[2]);
    if (!report) return fail('Bug report not found.', 404);
    return ok({ report, autofix: getAutofixInfo() });
  }
  if (seg[1] === 'bugs' && seg[2] && seg[3] === 'patch' && seg.length === 4 && method === 'GET') {
    requireUser(req);
    const patch = getBugPatch(seg[2]);
    if (!patch) return fail('No patch is available for this bug report yet.', 404);
    return new Response(patch.content, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${patch.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  if (pathname === '/api/health' && method === 'GET') return ok({ ok: true, name: 'MODUS', time: now() });

  // ----- Local Now Playing API -----
  // The studio reports what it plays, and the server watches Windows media sessions
  // (Spotify, browsers, media players) for device music. Other local tools read GET /api/now-playing.
  if (pathname === '/api/now-playing' && method === 'GET') {
    const device = getDeviceNowPlaying();
    const media = getDeviceMediaStatus();
    return ok({
      nowPlaying: nowPlayingState || device,
      studio: nowPlayingState,
      device,
      deviceSupported: media.supported,
      deviceError: media.error || undefined,
      serverTime: now(),
    });
  }
  if (pathname === '/api/now-playing' && method === 'POST') {
    const body = await readJson(req);
    const stampIn = Number(body.updatedAt);
    const stamp = Number.isFinite(stampIn) && stampIn > 0 ? stampIn : Date.now();
    const current = nowPlayingState ? Number(nowPlayingState.updatedAt || 0) : 0;
    if (stamp >= current) {
      if (body.playing === true) {
        const startedIn = Number(body.startedAt);
        nowPlayingState = {
          playing: true,
          title: npClean(body.title, 160) || 'Untitled',
          source: npClean(body.source, 120) || 'Local studio',
          kind: npClean(body.kind, 80) || 'Music',
          detail: npClean(body.detail, 200),
          startedAt: Number.isFinite(startedIn) && startedIn > 0 ? startedIn : stamp,
          updatedAt: stamp,
        };
      } else {
        nowPlayingState = null;
      }
    }
    return ok({ nowPlaying: nowPlayingState, serverTime: now() });
  }
  if (pathname === '/api/now-playing' && method === 'DELETE') {
    nowPlayingState = null;
    return ok({ nowPlaying: null, serverTime: now() });
  }

  // ----- Auth -----
  // ----- Studio profile -----
  // Local studio mode: there is no sign-in, setup or logout. The client always receives the local profile.
  if (pathname === '/api/auth/status' && method === 'GET') {
    const owner = localOwner();
    const safe = owner ? sanitizeUser(owner) : null;
    const ownerName = getSetting('owner_name', '').trim();
    const userOut = safe ? { ...safe, name: ownerName || 'Creator' } : null;
    return ok({
      setupRequired: false,
      user: userOut,
      studioName: getSetting('studio_name', '').trim() || 'My Studio',
      personalized: Boolean(getSetting('personalized_at', '').trim()),
    });
  }

  // Every route below uses the local studio profile.
  const user = requireUser(req);

  // ----- Dashboard & system -----
  if (pathname === '/api/dashboard' && method === 'GET') {
    const isAdmin = ['owner', 'admin'].includes(user.role);
    const projects = visibleProjects(user);
    const assets = visibleAssets(user, { limit: 12 });
    const allAssetsCount = isAdmin
      ? (db.query('SELECT COUNT(*) AS n FROM assets').get() as any).n
      : (db.query(`SELECT COUNT(*) AS n FROM assets a WHERE a.project_id IS NULL OR a.project_id IN (SELECT id FROM projects WHERE owner_id = ? UNION SELECT project_id FROM project_members WHERE user_id = ?)`).get(user.id, user.id) as any).n;
    const doneJobs = isAdmin ? (db.query("SELECT COUNT(*) AS n FROM jobs WHERE status = 'done'").get() as any).n : (db.query("SELECT COUNT(*) AS n FROM jobs WHERE status = 'done' AND user_id = ?").get(user.id) as any).n;
    const pendingClipsAll = isAdmin ? (db.query("SELECT COUNT(*) AS n FROM clips WHERE status = 'pending'").get() as any).n : 0;
    const storageBytes = (db.query('SELECT COALESCE(SUM(size), 0) AS n FROM assets').get() as any).n;
    // Old auth.* entries come from the removed sign-in system; they are kept in the table but not shown.
    const recentActivity = isAdmin
      ? db.query("SELECT a.*, u.name AS user_name FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.action NOT LIKE 'auth.%' ORDER BY a.created_at DESC LIMIT 8").all()
      : db.query("SELECT a.*, u.name AS user_name FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.action NOT LIKE 'auth.%' AND a.user_id = ? ORDER BY a.created_at DESC LIMIT 8").all(user.id);
    const [system, ai] = await Promise.all([collectSystemInfo(), aiStatus()]);
    return ok({
      counts: { projects: projects.length, assets: allAssetsCount, renders: doneJobs, pendingClips: pendingClipsAll, workflows: (db.query('SELECT COUNT(*) AS n FROM workflows').get() as any).n },
      storageBytes,
      projects: projects.slice(0, 5),
      assets,
      jobs: visibleJobs(user, 8),
      activity: recentActivity,
      system,
      ai,
    });
  }
  if (pathname === '/api/system' && method === 'GET') {
    const force = url.searchParams.get('force') === '1';
    const [system, ai] = await Promise.all([collectSystemInfo(), aiStatus(force)]);
    const storageBytes = (db.query('SELECT COALESCE(SUM(size), 0) AS n FROM assets').get() as any).n;
    return ok({ system, ai, storageBytes, version: APP_VERSION, studioName: getSetting('studio_name', '').trim() || 'My Studio' });
  }
  if (pathname === '/api/ai/status' && method === 'GET') {
    return ok(await aiStatus(url.searchParams.get('force') === '1'));
  }

  // Account and team management were removed: MODUS runs as a local studio with no sign-in.

  // ----- Folders -----
  if (pathname === '/api/folders' && method === 'GET') {
    const rows = db.query('SELECT f.*, (SELECT COUNT(*) FROM assets a WHERE a.folder_id = f.id) AS asset_count FROM folders f ORDER BY f.name ASC').all();
    return ok({ folders: rows });
  }
  if (pathname === '/api/folders' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'Folder name is required.');
    const id = uid('fld_');
    db.query('INSERT INTO folders (id, name, parent_id, created_at) VALUES (?, ?, NULL, ?)').run(id, name, now());
    return ok({ folder: db.query('SELECT * FROM folders WHERE id = ?').get(id) }, 201);
  }
  if (seg[1] === 'folders' && seg[2] && method === 'DELETE') {
    requireWriter(user);
    db.query('DELETE FROM folders WHERE id = ?').run(seg[2]);
    return ok({ ok: true });
  }

  // ----- Projects -----
  if (pathname === '/api/projects' && method === 'GET') {
    const type = url.searchParams.get('type') || '';
    const status = url.searchParams.get('status') || '';
    const q = url.searchParams.get('q') || '';
    const conds: string[] = [];
    const params: any[] = [];
    if (type) { conds.push('p.type = ?'); params.push(type); }
    if (status) { conds.push('p.status = ?'); params.push(status); }
    if (q) { conds.push('(p.name LIKE ? OR p.description LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    return ok({ projects: visibleProjects(user, conds.join(' AND '), params) });
  }
  if (pathname === '/api/projects' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 100);
    if (!name) throw new HttpError(400, 'Project name is required.');
    const id = uid('prj_');
    const ts = now();
    const type = ['production', 'music-video', 'design', 'image', 'video', 'music', 'clips', 'captions', 'workflow', 'animation'].includes(body.type) ? body.type : 'production';
    const status = ['draft', 'in_progress', 'review', 'complete', 'archived'].includes(body.status) ? body.status : 'draft';
    const cover = body.coverAssetId && assetRow(body.coverAssetId) ? body.coverAssetId : null;
    db.query('INSERT INTO projects (id, name, description, type, status, accent, owner_id, cover_asset_id, meta, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, name, String(body.description || '').slice(0, 2000), type, status, String(body.accent || '#ff2333').slice(0, 20), user.id, cover, json(body.meta || {}), ts, ts,
    );
    accessLog(user, 'project.create', `Created project "${name}".`, req);
    return ok({ project: hydrateProject(projectRow(id)) }, 201);
  }
  if (seg[1] === 'projects' && seg[2]) {
    const projectId = seg[2];
    const prj = projectRow(projectId);
    if (!prj) throw new HttpError(404, 'Project not found.');
    if (!canSeeProject(user, projectId)) throw new HttpError(403, 'You do not have access to this project.');
    if (seg.length === 3 && method === 'GET') {
      const members = db.query('SELECT u.id, u.name, u.email, u.role AS account_role, u.color, pm.permission FROM project_members pm JOIN users u ON u.id = pm.user_id WHERE pm.project_id = ?').all(projectId);
      const assets = visibleAssets(user, { projectId, limit: 300 });
      const versions = db.query('SELECT id, project_id, user_id, note, created_at FROM project_versions WHERE project_id = ? ORDER BY created_at DESC LIMIT 30').all(projectId);
      return ok({ project: hydrateProject(prj), members, assets, versions });
    }
    if (seg.length === 3 && method === 'PATCH') {
      if (!canEditProject(user, projectId)) throw new HttpError(403, 'You cannot edit this project.');
      const body = await readJson(req);
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 100) : prj.name;
      if (!name) throw new HttpError(400, 'Project name is required.');
      const description = body.description !== undefined ? String(body.description).slice(0, 4000) : prj.description;
      const status = body.status !== undefined && ['draft', 'in_progress', 'review', 'complete', 'archived'].includes(body.status) ? body.status : prj.status;
      const type = body.type !== undefined && ['production', 'music-video', 'design', 'image', 'video', 'music', 'clips', 'captions', 'workflow', 'animation'].includes(body.type) ? body.type : prj.type;
      const accent = body.accent !== undefined ? String(body.accent).slice(0, 20) : prj.accent;
      const cover = body.coverAssetId !== undefined ? (body.coverAssetId && assetRow(body.coverAssetId) ? body.coverAssetId : null) : prj.cover_asset_id;
      let meta = parseJson(prj.meta, {});
      if (body.meta && typeof body.meta === 'object') meta = { ...meta, ...body.meta };
      db.query('UPDATE projects SET name = ?, description = ?, type = ?, status = ?, accent = ?, cover_asset_id = ?, meta = ?, updated_at = ? WHERE id = ?').run(name, description, type, status, accent, cover, json(meta), now(), projectId);
      // Lightweight activity entry only on meaningful updates (not every autosave tick).
      if (body.name !== undefined || body.status !== undefined || body.description !== undefined) accessLog(user, 'project.update', `Updated project "${name}".`, req);
      return ok({ project: hydrateProject(projectRow(projectId)) });
    }
    if (seg.length === 3 && method === 'DELETE') {
      if (!(user.role === 'owner' || user.role === 'admin' || prj.owner_id === user.id)) throw new HttpError(403, 'Only the project owner or studio owner can delete a project.');
      db.query('DELETE FROM projects WHERE id = ?').run(projectId);
      accessLog(user, 'project.delete', `Deleted project "${prj.name}".`, req);
      return ok({ ok: true });
    }
    if (seg[3] === 'members' && seg.length === 4 && method === 'POST') {
      if (!(user.role === 'owner' || user.role === 'admin' || prj.owner_id === user.id)) throw new HttpError(403, 'Only the project owner, admin or studio owner can share a project.');
      const body = await readJson(req);
      const target = db.query('SELECT id, name FROM users WHERE id = ?').get(String(body.userId || '')) as any;
      if (!target) throw new HttpError(404, 'Team member not found.');
      const permission = ['view', 'edit', 'manage'].includes(body.permission) ? body.permission : 'edit';
      db.query('INSERT INTO project_members (project_id, user_id, permission) VALUES (?, ?, ?) ON CONFLICT(project_id, user_id) DO UPDATE SET permission = excluded.permission').run(projectId, target.id, permission);
      accessLog(user, 'project.share', `Shared "${prj.name}" with ${target.name} (${permission}).`, req);
      return ok({ ok: true });
    }
    if (seg[3] === 'members' && seg.length === 5 && method === 'DELETE') {
      if (!(user.role === 'owner' || user.role === 'admin' || prj.owner_id === user.id)) throw new HttpError(403, 'Only the project owner, admin or studio owner can change sharing.');
      db.query('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(projectId, seg[4]);
      return ok({ ok: true });
    }
    if (seg[3] === 'versions' && seg.length === 4 && method === 'GET') {
      return ok({ versions: db.query('SELECT id, project_id, user_id, note, created_at FROM project_versions WHERE project_id = ? ORDER BY created_at DESC LIMIT 50').all(projectId) });
    }
    if (seg[3] === 'versions' && seg.length === 4 && method === 'POST') {
      if (!canEditProject(user, projectId)) throw new HttpError(403, 'You cannot edit this project.');
      const body = await readJson(req);
      const data = { name: prj.name, description: prj.description, status: prj.status, type: prj.type, accent: prj.accent, coverAssetId: prj.cover_asset_id, meta: parseJson(prj.meta, {}) };
      const id = uid('pver_');
      db.query('INSERT INTO project_versions (id, project_id, user_id, note, data, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, projectId, user.id, String(body.note || 'Manual version').slice(0, 160), json(data), now());
      accessLog(user, 'project.version', `Saved version of "${prj.name}".`, req);
      return ok({ version: { id, project_id: projectId, note: body.note || 'Manual version', created_at: now() } }, 201);
    }
    if (seg[3] === 'versions' && seg[4] && seg[5] === 'restore' && method === 'POST') {
      if (!canEditProject(user, projectId)) throw new HttpError(403, 'You cannot edit this project.');
      const v = db.query('SELECT * FROM project_versions WHERE id = ? AND project_id = ?').get(seg[4], projectId) as any;
      if (!v) throw new HttpError(404, 'Version not found.');
      const data = parseJson<any>(v.data, {});
      // Save the current state as a recovery version before overwriting.
      const current = { name: prj.name, description: prj.description, status: prj.status, type: prj.type, accent: prj.accent, coverAssetId: prj.cover_asset_id, meta: parseJson(prj.meta, {}) };
      db.query('INSERT INTO project_versions (id, project_id, user_id, note, data, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(uid('pver_'), projectId, user.id, 'Autosaved state before restore', json(current), now());
      db.query('UPDATE projects SET name = ?, description = ?, status = ?, type = ?, accent = ?, cover_asset_id = ?, meta = ?, updated_at = ? WHERE id = ?').run(
        data.name || prj.name, data.description || '', data.status || prj.status, data.type || prj.type, data.accent || prj.accent, data.coverAssetId || null, json(data.meta || {}), now(), projectId,
      );
      accessLog(user, 'project.restore', `Restored "${prj.name}" to version from ${v.created_at}.`, req);
      return ok({ project: hydrateProject(projectRow(projectId)) });
    }
  }

  // ----- Assets -----
  if (pathname === '/api/assets' && method === 'GET') {
    const kind = url.searchParams.get('kind') || '';
    const projectId = url.searchParams.get('projectId') || '';
    const folderId = url.searchParams.get('folderId') || '';
    const q = url.searchParams.get('q') || '';
    const tag = url.searchParams.get('tag') || '';
    const sort = url.searchParams.get('sort') || '';
    const limit = Number(url.searchParams.get('limit') || 200);
    const assets = visibleAssets(user, { kind, projectId, folderId, q, tag, sort, limit });
    return ok({ assets });
  }
  // ----- Resumable chunked uploads (1-3 hour recordings, up to MODUS_MAX_UPLOAD_GB) -----
  const uploadFail = (e: any): Response | null => (e instanceof UploadError ? ok({ error: e.message, ...(e.extra || {}) }, e.status) : null);
  if (pathname === '/api/uploads/init' && method === 'POST') {
    requireWriter(user);
    try { return ok(initUpload(user, await readJson(req), MAX_UPLOAD_BYTES, MAX_UPLOAD_GB)); } catch (e) { const r = uploadFail(e); if (r) return r; throw e; }
  }
  if (seg[1] === 'uploads' && seg[2] && seg.length === 3 && method === 'GET') {
    requireWriter(user);
    try { return ok(getUpload(user, seg[2])); } catch (e) { const r = uploadFail(e); if (r) return r; throw e; }
  }
  if (seg[1] === 'uploads' && seg[2] && seg[3] === 'chunk' && seg.length === 4 && method === 'PUT') {
    requireWriter(user);
    try { return ok(await appendChunk(user, seg[2], url.searchParams.get('offset'), req, MAX_UPLOAD_BYTES)); } catch (e) { const r = uploadFail(e); if (r) return r; throw e; }
  }
  if (seg[1] === 'uploads' && seg[2] && seg[3] === 'complete' && seg.length === 4 && method === 'POST') {
    requireWriter(user);
    try {
      const res = await completeUpload(user, seg[2], MAX_UPLOAD_BYTES);
      accessLog(user, 'asset.upload', `Uploaded "${res.asset.name}" (${formatBytesShort(res.bytes)}).`, req);
      return ok({ asset: res.asset }, 201);
    } catch (e) { const r = uploadFail(e); if (r) return r; throw e; }
  }
  if (seg[1] === 'uploads' && seg[2] && seg.length === 3 && method === 'DELETE') {
    requireWriter(user);
    try { return ok(cancelUpload(user, seg[2])); } catch (e) { const r = uploadFail(e); if (r) return r; throw e; }
  }
  // Streaming upload: raw body is written straight to disk in chunks, so long or multi-GB recordings
  // never sit in server RAM. Duration is not limited; only MODUS_MAX_UPLOAD_GB caps size.
  if (pathname === '/api/assets/stream' && method === 'POST') {
    requireWriter(user);
    const qName = String(url.searchParams.get('name') || 'upload.bin').replace(/[\\/\r\n]/g, '_').slice(0, 200) || 'upload.bin';
    const ext = (extname(qName).slice(1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin');
    const mimeHeader = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const mime = mimeHeader && mimeHeader !== 'application/octet-stream' && mimeHeader !== 'application/x-www-form-urlencoded' ? mimeHeader : mimeFromExt(ext);
    let kind = kindFromMime(mime, qName);
    if (['glb', 'gltf', 'obj', 'blend', 'fbx', 'usdz'].includes(ext)) kind = 'model';
    if (['json', 'md', 'txt', 'pdf', 'csv'].includes(ext)) kind = 'other';
    const kindParam = String(url.searchParams.get('kind') || '');
    if (['video', 'audio', 'image', 'gif', 'subtitle', 'model', 'other'].includes(kindParam)) kind = kindParam;
    const projectId = String(url.searchParams.get('projectId') || '') || null;
    const folderId = String(url.searchParams.get('folderId') || '') || null;
    if (projectId && !canEditProject(user, projectId)) throw new HttpError(403, 'You cannot add assets to that project.');
    if (folderId && !db.query('SELECT 1 AS ok FROM folders WHERE id = ?').get(folderId)) throw new HttpError(404, 'The selected folder was not found.');
    let tags: string[] = [];
    try {
      const raw = parseJson<any>(url.searchParams.get('tags') || '[]', []);
      if (Array.isArray(raw)) tags = raw.map((t) => String(t).slice(0, 40)).filter(Boolean).slice(0, 30);
    } catch { tags = []; }
    let meta: Record<string, any> = {};
    try {
      const raw = parseJson<any>(url.searchParams.get('meta') || '{}', {});
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) meta = raw;
    } catch { meta = {}; }
    const source = String(url.searchParams.get('source') || 'upload').slice(0, 60) || 'upload';
    const declared = Number(req.headers.get('content-length') || 0);
    const tooBigMsg = `This file is larger than the upload limit (${MAX_UPLOAD_GB} GB). Raise MODUS_MAX_UPLOAD_GB in .env, or place the file directly in data/uploads, then restart MODUS.`;
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) throw new HttpError(413, tooBigMsg);
    const tmp = join(UPLOAD_DIR, `stream_${uid()}.${ext}`);
    const writer = Bun.file(tmp).writer();
    let total = 0;
    try {
      const body = req.body;
      if (body) {
        const reader = body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value || !value.byteLength) continue;
          total += value.byteLength;
          if (total > MAX_UPLOAD_BYTES) {
            try { await reader.cancel(); } catch {}
            throw new HttpError(413, tooBigMsg);
          }
          const w: any = writer.write(value);
          if (w && typeof w.then === 'function') await w;
        }
      }
      await writer.end();
      if (!total) throw new HttpError(400, 'The uploaded file is empty.');
      const asset = await createAssetFromPath(tmp, {
        name: qName, kind, mime, ext, folderId, projectId, ownerId: user.id, tags, source, meta, move: true,
      });
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch {}
      accessLog(user, 'asset.upload', `Uploaded "${asset.name}" (${formatBytesShort(total)}).`, req);
      return ok({ asset }, 201);
    } catch (e) {
      try { await writer.end(); } catch {}
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch {}
      throw e;
    }
  }
  if (pathname === '/api/assets' && method === 'POST') {
    requireWriter(user);
    let form: FormData;
    try { form = await req.formData(); } catch { throw new HttpError(400, 'Expected multipart form data with a file.'); }
    const file = form.get('file');
    if (!file || typeof file === 'string') throw new HttpError(400, 'No file was uploaded.');
    const blob = file as File;
    const buf = Buffer.from(await blob.arrayBuffer());
    if (!buf.length) throw new HttpError(400, 'The uploaded file is empty.');
    if (buf.length > 750 * 1024 * 1024) throw new HttpError(413, 'Files larger than 750 MB are not supported by the web uploader. Place large footage directly in data/uploads and register it via CLI or split it first.');
    const originalName = blob.name || String(form.get('name') || 'upload.bin');
    const ext = extname(originalName).slice(1).toLowerCase() || 'bin';
    const mime = blob.type && blob.type !== 'application/octet-stream' ? blob.type : mimeFromExt(ext);
    let kind = kindFromMime(mime, originalName);
    if (['glb', 'gltf', 'obj', 'blend', 'fbx', 'usdz'].includes(ext)) kind = 'model';
    if (['json', 'md', 'txt', 'pdf', 'csv'].includes(ext)) kind = 'other';
    const projectId = String(form.get('projectId') || '') || null;
    const folderId = String(form.get('folderId') || '') || null;
    if (projectId && !canEditProject(user, projectId)) throw new HttpError(403, 'You cannot add assets to this project.');
    const tagsRaw = form.get('tags');
    const tags = typeof tagsRaw === 'string' && tagsRaw ? parseJson(tagsRaw, []) : [];
    const metaRaw = form.get('meta');
    const meta = typeof metaRaw === 'string' && metaRaw ? parseJson(metaRaw, {}) : {};
    const asset = await createAssetFromBuffer(buf, originalName, {
      name: String(form.get('name') || originalName).slice(0, 200), kind, folderId, projectId, ownerId: user.id, tags: Array.isArray(tags) ? tags.map(String) : [], source: String(form.get('source') || 'upload'), meta, ext,
    });
    accessLog(user, 'asset.upload', `Uploaded "${asset.name}" (${asset.kind}).`, req);
    return ok({ asset }, 201);
  }
  if (seg[1] === 'assets' && seg[2]) {
    const row = assetRow(seg[2]);
    if (!row) throw new HttpError(404, 'Asset not found.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You do not have access to this asset.');
    if (seg.length === 3 && method === 'GET') {
      const versions = db.query('SELECT id, asset_id, version, note, user_id, created_at FROM asset_versions WHERE asset_id = ? ORDER BY version DESC').all(row.id);
      return ok({ asset: hydrateAsset(row), versions });
    }
    if (seg[3] === 'file' && method === 'GET') {
      return serveStoredFile(req, row.path, row.mime);
    }
    if (seg[3] === 'download' && method === 'GET') {
      return serveStoredFile(req, row.path, row.mime, row.name);
    }
    if (seg[3] === 'thumb' && method === 'GET') {
      if (row.thumb_path && existsSync(row.thumb_path)) return serveStoredFile(req, row.thumb_path, row.thumb_path.endsWith('.png') ? 'image/png' : 'image/webp');
      if (row.kind === 'image' || row.kind === 'gif') return serveStoredFile(req, row.path, row.mime);
      throw new HttpError(404, 'No thumbnail for this asset.');
    }
    if (seg.length === 3 && method === 'PATCH') {
      requireWriter(user);
      const body = await readJson(req);
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 200) : row.name;
      if (!name) throw new HttpError(400, 'Asset name is required.');
      let tags = row.tags;
      if (body.tags !== undefined) tags = json(Array.isArray(body.tags) ? body.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 30) : []);
      let folderId = row.folder_id;
      if (body.folderId !== undefined) folderId = body.folderId || null;
      let projectId = row.project_id;
      if (body.projectId !== undefined) {
        projectId = body.projectId || null;
        if (projectId && !canEditProject(user, projectId)) throw new HttpError(403, 'You cannot move assets into that project.');
      }
      db.query('UPDATE assets SET name = ?, tags = ?, folder_id = ?, project_id = ?, updated_at = ? WHERE id = ?').run(name, tags, folderId, projectId, now(), row.id);
      return ok({ asset: hydrateAsset(assetRow(row.id)) });
    }
    if (seg.length === 3 && method === 'DELETE') {
      requireWriter(user);
      if (!(user.role === 'owner' || user.role === 'admin' || row.owner_id === user.id)) throw new HttpError(403, 'Only the uploader, admin or studio owner can delete this asset.');
      deleteAsset(row.id);
      accessLog(user, 'asset.delete', `Deleted "${row.name}".`, req);
      return ok({ ok: true });
    }
    if (seg[3] === 'duplicate' && seg.length === 4 && method === 'POST') {
      requireWriter(user);
      const copy = duplicateAsset(row.id, user.id);
      return ok({ asset: copy }, 201);
    }
    if (seg[3] === 'versions' && seg.length === 4 && method === 'POST') {
      requireWriter(user);
      let form: FormData;
      try { form = await req.formData(); } catch { throw new HttpError(400, 'Expected multipart form data with a new version file.'); }
      const file = form.get('file');
      if (!file || typeof file === 'string') throw new HttpError(400, 'No version file was uploaded.');
      const buf = Buffer.from(await (file as File).arrayBuffer());
      const ext = extname((file as File).name || '').slice(1).toLowerCase() || row.ext;
      const tmp = join(UPLOAD_DIR, `ver_in_${uid()}.${ext}`);
      await Bun.write(tmp, buf);
      try {
        const note = String(form.get('note') || 'New version').slice(0, 200);
        const asset = await addAssetVersion(row.id, tmp, note, user.id);
        accessLog(user, 'asset.version', `Uploaded v${asset.version} of "${asset.name}".`, req);
        return ok({ asset }, 201);
      } finally {
        try { const { unlinkSync } = await import('node:fs'); unlinkSync(tmp); } catch {}
      }
    }
    if (seg[3] === 'versions' && seg[4] && seg[5] === 'restore' && method === 'POST') {
      requireWriter(user);
      const asset = await restoreAssetVersion(row.id, seg[4], user.id);
      accessLog(user, 'asset.restore', `Restored "${asset.name}" to an earlier version.`, req);
      return ok({ asset });
    }
  }

  // ----- MODUS Broadcast Studio (live RTMP + recording) -----
  if (pathname === '/api/stream/status' && method === 'GET') {
    return ok(getStreamStatus());
  }
  if (pathname === '/api/stream/plugins' && method === 'GET') {
    return ok(await getStreamPluginCatalog());
  }
  if (pathname === '/api/stream/plugins/scan' && method === 'POST') {
    requireWriter(user);
    clearStreamPluginCache();
    const catalog = await getStreamPluginCatalog();
    accessLog(user, 'stream.plugins.scan', `Scanned streaming plugins: ${catalog.builtinFilters.video.length} native video filters, ${catalog.builtinFilters.audio.length} native audio filters, ${catalog.obs.pluginCount} OBS plugin files detected (report only).`, req);
    return ok({ catalog, scanned: true });
  }
  if (pathname === '/api/stream/start' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    if (body.projectId && !canEditProject(user, String(body.projectId))) throw new HttpError(403, 'You cannot add recordings to that project.');
    if (body.folderId && !db.query('SELECT 1 AS ok FROM folders WHERE id = ?').get(String(body.folderId))) throw new HttpError(404, 'The selected folder was not found.');
    try {
      const started = startStreamSession(user, body);
      const s = started.session;
      const destCount = s.destinations?.length || 1;
      const destLabel = destCount > 1 ? `${destCount} destinations (${s.destinationHost} + ${destCount - 1} more)` : s.destinationHost;
      const detail = s.live && s.record
        ? `Started live stream to ${destLabel} and recording "${s.recordingName}".`
        : s.live
          ? `Started live stream to ${destLabel}.`
          : `Started recording "${s.recordingName}".`;
      accessLog(user, 'stream.start', detail, req);
      return ok(started, 201);
    } catch (e) {
      if (e instanceof StreamError) throw new HttpError(e.status, e.message);
      throw e;
    }
  }
  if (pathname === '/api/stream/stop' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const result = await stopStreamSession(body.id ? String(body.id) : undefined);
    if (result.session) {
      const s = result.session;
      const parts = [s.live ? `Stopped the live stream to ${s.destinationHost}.` : '', s.record ? (s.recordingAsset ? `Saved recording "${s.recordingName}" to the library.` : s.recordingError || 'Recording ended without a file.') : ''].filter(Boolean);
      accessLog(user, 'stream.stop', parts.join(' ') || 'Stopped streaming session.', req);
    }
    return ok(result);
  }

  // ----- Video Studio Pro: Plugin Manager + SDK -----
  if (seg[1] === 'videopro') {
    if (method === 'GET' && seg[2] === 'plugins' && seg.length === 3) return ok(await pluginCatalog());
    if (method === 'GET' && seg[2] === 'sdk') return ok(pluginSdkBundle());
    if (seg[2] === 'plugins' && method === 'POST') {
      requireWriter(user);
      const body = await readJson(req);
      if (seg[3] === 'scan') { const catalog = await pluginCatalog(); accessLog(user, 'videopro.plugins.scan', `Scanned plugin directories (${catalog.installed.length} native, ${catalog.external.length} external detected).`, req); return ok({ catalog, scanned: true }); }
      if (seg[3] === 'validate') { const v = validatePluginManifest(body.manifest ?? body); return ok(v); }
      if (seg[3] === 'install') {
        const r = installPlugin({ id: body.id ? String(body.id) : undefined, manifest: body.manifest, source: body.source ? String(body.source).slice(0, 80) : undefined });
        if (r.error) throw new HttpError(400, r.error);
        accessLog(user, 'videopro.plugins.install', `Installed plugin ${r.plugin?.name} ${r.plugin?.version} ${r.plugin?.id}.`, req);
        return ok({ plugin: r.plugin, warnings: r.warnings || [], catalog: await pluginCatalog() }, 201);
      }
      if (seg[3] === 'uninstall') { const r = uninstallPlugin(String(body.id || '')); if (!r.ok) throw new HttpError(400, r.error || 'Could not uninstall the plugin.'); return ok({ catalog: await pluginCatalog() }); }
      if (seg[3] === 'toggle') { const r = togglePlugin(String(body.id || ''), Boolean(body.enabled)); if (!r.ok) throw new HttpError(400, r.error || 'Could not change the plugin state.'); return ok({ catalog: await pluginCatalog() }); }
      if (seg[3] === 'settings') { const r = savePluginSettings(String(body.id || ''), body.settings || {}); if (!r.ok) throw new HttpError(400, r.error || 'Could not save plugin settings.'); return ok({ catalog: await pluginCatalog() }); }
      if (seg[3] === 'dirs') { setPluginDirs(Array.isArray(body.dirs) ? body.dirs : []); return ok({ catalog: await pluginCatalog() }); }
      if (seg[3] === 'update') { const results = checkPluginUpdates(); const catalog = await pluginCatalog(); return ok({ results, catalog }); }
      throw new HttpError(404, 'Unknown plugin action.');
    }
  }

  // ----- Music Studio Pro: AI music providers, generation, stems, plugin scanning and SDK -----
  if (seg[1] === 'music') {
    if (seg[2] === 'ai') {
      if (seg[3] === 'providers' && seg.length === 4 && method === 'GET') {
        return ok({ providers: await listMusicProviders(), history: listMusicHistory() });
      }
      if (seg[3] === 'providers' && seg[4] && seg.length === 5 && method === 'PUT') {
        requireWriter(user);
        const body = await readJson(req);
        try { updateMusicProvider(seg[4], body); } catch (e: any) { throw new HttpError(400, String(e?.message || e || 'Could not save the provider.')); }
        const providers = await listMusicProviders();
        accessLog(user, 'music.ai.provider.update', `Updated AI music provider ${seg[4]}.`, req);
        return ok({ provider: providers.find((p) => p.id === seg[4]) || null, providers });
      }
      if (seg[3] === 'providers' && seg[4] && seg[5] === 'test' && seg.length === 6 && method === 'POST') {
        requireWriter(user);
        try {
          const result = await testMusicProvider(seg[4]);
          accessLog(user, 'music.ai.provider.test', `Tested AI music provider ${seg[4]}: ${result.ok ? 'ok' : 'failed'}.`, req);
          return ok(result);
        } catch (e: any) { throw new HttpError(400, String(e?.message || e || 'Could not test the provider.')); }
      }
      if (seg[3] === 'generate' && seg.length === 4 && method === 'POST') {
        requireWriter(user);
        const body = await readJson(req);
        let input: any;
        try { input = validateMusicAiInput(body); } catch (e: any) { throw new HttpError(400, String(e?.message || e || 'Invalid generation request.')); }
        if (input.projectId && !canEditProject(user, input.projectId)) throw new HttpError(403, 'You cannot run AI music jobs for that project.');
        if (input.sourceAssetId) {
          const a = assetRow(input.sourceAssetId);
          if (!a) throw new HttpError(404, 'The source audio asset was not found.');
          if (!canAccessAsset(user, a)) throw new HttpError(403, 'You do not have access to that audio asset.');
          if (a.kind !== 'audio') throw new HttpError(400, 'The source for extend or remake must be an audio asset.');
        }
        try { await assertProviderCanGenerate(input); } catch (e: any) { throw new HttpError(400, String(e?.message || e || 'This provider cannot run that request.')); }
        const job = enqueueJob({
          type: 'music_ai_generate',
          label: `AI music: ${(input.title || input.prompt || input.mode).slice(0, 52)}`,
          input, userId: user.id, projectId: input.projectId || null,
        });
        accessLog(user, 'music.ai.generate', `Queued AI music generation (${input.providerId}, ${input.mode}).`, req);
        return ok({ job: hydrateJob(job) }, 202);
      }
      if (seg[3] === 'stems' && seg.length === 4 && method === 'POST') {
        requireWriter(user);
        const body = await readJson(req);
        const row = assetRow(String(body.assetId || ''));
        if (!row) throw new HttpError(404, 'The audio asset was not found.');
        if (!canAccessAsset(user, row)) throw new HttpError(403, 'You do not have access to that audio asset.');
        if (row.kind !== 'audio') throw new HttpError(400, 'Stem separation needs an audio asset.');
        let provider: string;
        try { provider = await resolveStemProvider(String(body.providerId || 'auto')); } catch (e: any) { throw new HttpError(400, String(e?.message || e || 'No stem separation provider is ready.')); }
        const projectId = body.projectId ? String(body.projectId) : (row.project_id || null);
        if (body.projectId && !canEditProject(user, projectId)) throw new HttpError(403, 'You cannot run stem jobs for that project.');
        const input = { assetId: row.id, providerId: provider, model: String(body.model || '').slice(0, 40), projectId, sourceName: row.name };
        const job = enqueueJob({ type: 'music_ai_stems', label: `Stem separation: ${String(row.name).slice(0, 48)}`, input, userId: user.id, projectId });
        accessLog(user, 'music.ai.stems', `Queued stem separation with ${provider} for ${row.name}.`, req);
        return ok({ job: hydrateJob(job), provider }, 202);
      }
      throw new HttpError(404, 'Unknown music AI action.');
    }
    if (seg[2] === 'plugins') {
      if (seg[3] === 'scan' && seg.length === 4 && method === 'GET') return ok(await scanMusicPlugins());
      if (seg[3] === 'paths' && seg.length === 4 && method === 'GET') return ok(getMusicPluginPaths());
      if (seg[3] === 'paths' && seg.length === 4 && method === 'PUT') {
        requireWriter(user);
        const body = await readJson(req);
        try {
          const paths = setMusicPluginPaths(body.paths);
          const scan = await scanMusicPlugins();
          accessLog(user, 'music.plugins.paths', `Updated music plugin folders (${paths.custom.length} custom).`, req);
          return ok({ ...paths, scan });
        } catch (e: any) { throw new HttpError(400, String(e?.message || e || 'Could not save plugin folders.')); }
      }
      if (seg[3] === 'sdk' && seg.length === 4 && method === 'GET') return ok(getMusicPluginSdk());
      throw new HttpError(404, 'Unknown music plugin action.');
    }
  }

  // ----- Jobs -----
  if (pathname === '/api/jobs' && method === 'GET') {
    return ok({ jobs: visibleJobs(user, Math.min(200, Number(url.searchParams.get('limit') || 60))) });
  }
  if (pathname === '/api/jobs' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const type = String(body.type || '');
    if (!ALLOWED_JOB_TYPES.has(type)) throw new HttpError(400, 'Unknown job type.');
    const input = body.input && typeof body.input === 'object' ? body.input : {};
    if (input.projectId && !canEditProject(user, input.projectId)) throw new HttpError(403, 'You cannot run jobs for that project.');
    for (const key of ['assetId', 'videoAssetId', 'audioAssetId', 'referenceAssetId', 'sourceAssetId']) {
      if (input[key]) {
        const a = assetRow(String(input[key]));
        if (!a) throw new HttpError(404, `Asset ${input[key]} not found.`);
        if (!canAccessAsset(user, a)) throw new HttpError(403, 'You do not have access to one of the input assets.');
      }
    }
    if (type === 'music_video_render' && Array.isArray(input.scenes)) {
      if (input.scenes.length > 160) throw new HttpError(400, 'A music video edit can have at most 160 scenes.');
      for (const sc of input.scenes) {
        if (sc && sc.videoAssetId) {
          const a = assetRow(String(sc.videoAssetId));
          if (!a) throw new HttpError(404, 'A source clip for this music video was not found.');
          if (!canAccessAsset(user, a)) throw new HttpError(403, 'You do not have access to one of the source clips.');
        }
      }
    }
    if (input.engine === 'comfyui') {
      const c = await getComfyStatus();
      if (!c.reachable) throw new HttpError(503, `ComfyUI is not reachable at ${c.url || '(not configured)'}. Set the URL in Settings and start ComfyUI first. The local procedural engine is available now.`);
    }
    const labels: Record<string, string> = { image_generate: 'Image generation', image_op: 'Image tool', motion_video: 'Motion scene render', music_video_render: 'Music video render', timeline_render: 'Timeline export', videopro_render: 'Video Studio export', audio_fx: 'Audio effect', audio_sfx: 'SFX synthesis', gif: 'GIF creation', convert: 'Format conversion', caption_burn: 'Caption burn-in', clip_export: 'Clip export', music_ai_generate: 'AI music generation', music_ai_stems: 'Stem separation' };
    const job = enqueueJob({ type, label: String(body.label || labels[type] || type), input, userId: user.id, projectId: input.projectId || null });
    accessLog(user, 'job.enqueue', `${labels[type] || type}: ${job.label}`, req);
    return ok({ job: hydrateJob(job) }, 202);
  }
  if (seg[1] === 'jobs' && seg[2]) {
    const row = db.query('SELECT * FROM jobs WHERE id = ?').get(seg[2]) as any;
    if (!row) throw new HttpError(404, 'Job not found.');
    if (!['owner', 'admin'].includes(user.role) && row.user_id !== user.id) throw new HttpError(403, 'You cannot view this job.');
    if (method === 'GET') {
      const h = hydrateJob(row);
      const assetId = h.output?.asset?.id || h.output?.assets?.[0]?.id;
      if (assetId) { const a = assetRow(assetId); if (a) h.asset = hydrateAsset(a); }
      return ok({ job: h });
    }
    if (method === 'DELETE') {
      requireWriter(user);
      if (row.status === 'queued') {
        cancelJob(row.id);
        const inp = parseJson<any>(row.input, {});
        if (row.type === 'workflow' && inp.runId) db.query("UPDATE workflow_runs SET status = 'cancelled', finished_at = ? WHERE id = ?").run(now(), inp.runId);
        return ok({ ok: true, cancelled: true });
      }
      if (row.status === 'running') throw new HttpError(409, 'This job is running and cannot be cancelled safely. Wait for it to finish.');
      db.query('DELETE FROM jobs WHERE id = ?').run(row.id);
      return ok({ ok: true });
    }
  }

  // ----- Creative Core -----
  if (pathname === '/api/core/messages' && method === 'GET') {
    const rows = db.query('SELECT * FROM core_messages ORDER BY created_at ASC LIMIT 100').all();
    return ok({ messages: rows.map(hydrateCoreMessage) });
  }
  if (pathname === '/api/core/messages' && method === 'DELETE') {
    requireWriter(user);
    db.query('DELETE FROM core_messages').run();
    return ok({ ok: true });
  }
  if (pathname === '/api/core/chat' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const message = String(body.message || '').trim().slice(0, 4000);
    if (!message) throw new HttpError(400, 'Type a request for MODUS Creative Core.');
    const assetIds: string[] = Array.isArray(body.assetIds) ? body.assetIds.map(String).slice(0, 12) : [];
    for (const id of assetIds) {
      const a = assetRow(id);
      if (!a) throw new HttpError(404, 'One of the attached assets was not found.');
      if (!canAccessAsset(user, a)) throw new HttpError(403, 'You cannot attach that asset.');
    }
    const history = (db.query('SELECT role, content FROM core_messages ORDER BY created_at DESC LIMIT 8').all() as any[]).reverse();
    const ts = now();
    const userMsgId = uid('msg_');
    db.query('INSERT INTO core_messages (id, user_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(userMsgId, user.id, 'user', message, json({ assetIds }), ts);
    const plan = await planCreativeRequest(message, assetIds, history.map((h) => ({ role: h.role, content: h.content })));
    const assistantId = uid('msg_');
    const assistant = { id: assistantId, user_id: user.id, role: 'assistant', content: plan.summary, meta: { plan }, created_at: now() };
    db.query('INSERT INTO core_messages (id, user_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(assistantId, user.id, 'assistant', plan.summary, json({ plan }), assistant.created_at);
    return ok({ userMessage: { id: userMsgId, role: 'user', content: message, meta: { assetIds }, created_at: ts }, assistantMessage: assistant });
  }
  if (pathname === '/api/core/execute' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const plan = await executeCorePlan(String(body.messageId || ''), user.id);
    accessLog(user, 'core.execute', `Executed Creative Core plan "${plan.title}".`, req);
    return ok({ plan });
  }

  // ----- AI Edit (planner, analysis, captions) -----
  if (pathname === '/api/ai-edit/analyze' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const row = assetRow(String(body.assetId || ''));
    if (!row) throw new HttpError(404, 'Choose a video or audio asset to analyze.');
    if (!['video', 'audio'].includes(row.kind)) throw new HttpError(400, 'AI Edit analysis needs a video or audio asset.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You cannot analyze that asset.');
    try {
      const analysis = await getMediaAnalysis(row, { force: Boolean(body.force) });
      return ok({ analysis });
    } catch (e: any) {
      throw new HttpError(422, String(e?.message || e || 'Could not analyze this file.'));
    }
  }
  if (pathname === '/api/ai-edit/plan' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const row = assetRow(String(body.assetId || ''));
    if (!row) throw new HttpError(404, 'Choose a source video asset first.');
    if (row.kind !== 'video') throw new HttpError(400, 'AI Edit needs a video source. Choose a video asset from the library.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You cannot edit that asset.');
    let audioRow: any = null;
    if (body.audioAssetId) {
      audioRow = assetRow(String(body.audioAssetId));
      if (!audioRow) throw new HttpError(404, 'The selected music asset was not found.');
      if (!canAccessAsset(user, audioRow)) throw new HttpError(403, 'You cannot use that music asset.');
      if (audioRow.kind !== 'audio') throw new HttpError(400, 'Beat sync and music mixing need an audio asset as the music track.');
    }
    try {
      const plan = await planEdit({
        asset: row, goal: body.goal, message: body.message, audioAsset: audioRow,
        targetDuration: body.targetDuration !== undefined && body.targetDuration !== null ? Number(body.targetDuration) : undefined,
        aspect: body.aspect, grade: body.grade, force: Boolean(body.force),
      });
      accessLog(user, 'ai_edit.plan', `${String(body.goal || 'custom')} plan for "${row.name}": ${plan.ops.length} op(s), engine: ${plan.engine}.`, req);
      return ok(plan);
    } catch (e: any) {
      throw new HttpError(422, String(e?.message || e || 'Could not plan the edit.'));
    }
  }
  if (pathname === '/api/ai-edit/transcribe' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const row = assetRow(String(body.assetId || ''));
    if (!row) throw new HttpError(404, 'Choose a video or audio asset to transcribe.');
    if (!['video', 'audio'].includes(row.kind)) throw new HttpError(400, 'Transcription needs a video or audio asset.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You cannot transcribe that asset.');
    const wurl = getSetting('whisper_url');
    if (!wurl) throw new HttpError(400, 'Auto captions need a Whisper-compatible server. Add the URL in Settings -> Connectors (for example faster-whisper-server or whisper.cpp server), then try again. You can still add titles by hand.');
    try {
      const res = await transcribeAsset(row, wurl, getSetting('whisper_model', 'whisper-1'));
      accessLog(user, 'ai_edit.transcribe', `Transcribed "${row.name}" for AI Edit captions (${res.cues.length} cues).`, req);
      return ok(res);
    } catch (e: any) {
      throw new HttpError(502, String(e?.message || e || 'Transcription failed.'));
    }
  }

  // ----- Auto Clipper -----
  if (pathname === '/api/clipper/analyze' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const row = assetRow(String(body.assetId || ''));
    if (!row) throw new HttpError(404, 'Choose a video to analyze.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You cannot analyze that asset.');
    if (row.kind !== 'video') throw new HttpError(400, 'Auto Clipper needs a video asset (MP4, WebM, MOV or similar).');
    const gameProfile = String(body.gameProfile || body.profile || 'universal');
    const contentProfile = String(body.contentProfile || body.contentType || 'universal');
    const projectId = body.projectId && canEditProject(user, body.projectId) ? String(body.projectId) : row.project_id;
    const result = await runClipperAnalysis(row, {
      ...body, gameProfile, contentProfile, profile: gameProfile,
      assetId: undefined, projectId: undefined,
    } as any, user.id);

    // Stream element candidates: layout scan of real pixels; vision model when configured.
    let elements: Awaited<ReturnType<typeof scanStreamElements>>['elements'] = [];
    let scanFrames = 0;
    try {
      const scan = await scanStreamElements(row.path, { duration: result.duration });
      elements = scan.elements;
      scanFrames = scan.frames;
    } catch { /* element scan is optional; clip analysis already succeeded */ }
    let layoutEngine = scanFrames
      ? `layout scan of ${scanFrames} sampled frames (candidate panels; names are guesses from shape and position)`
      : 'layout scan found no clear panels';
    const cfg = llmConfigured();
    if (body.vision !== false && cfg.ready && (result.vision.tagged > 0 || result.vision.failed === 0)) {
      try {
        const ve = await detectElementsWithVision(row.path, result.duration);
        if (ve.elements.length) {
          elements = ve.elements;
          layoutEngine = `vision model (${cfg.model}) named ${ve.elements.length} stream elements in ${ve.frames} sampled frames`;
        } else if (ve.error) layoutEngine += `; vision element pass failed: ${ve.error}`;
      } catch (e: any) {
        layoutEngine += `; vision element pass failed: ${String(e?.message || e).slice(0, 160)}`;
      }
    }

    const engine = `${result.engine} Stream elements: ${layoutEngine}.`;
    const ts = now();
    // Keep pending clips the user created or imported by hand; only auto-generated candidates are replaced.
    db.query("DELETE FROM clips WHERE asset_id = ? AND status = 'pending' AND COALESCE(source, '') NOT IN ('manual', 'marker') AND COALESCE(project_id, '') = COALESCE(?, '')").run(row.id, projectId || null);
    const created: any[] = [];
    result.moments.forEach((m, i) => {
      const id = uid('clip_');
      db.query(`INSERT INTO clips (id, project_id, asset_id, title, start, end, score, tags, status, profile, classification, category, summary, quote, dimensions, reasons, evidence, suggestions, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, projectId || null, row.id, m.title, m.start, m.end, m.score, json(m.tags), 'pending', gameProfile,
        m.classification, m.category, m.summary, m.quote, json(m.dimensions), json(m.reasons), json(m.evidence), json(m.suggestions), m.source, ts,
      );
      const c = db.query('SELECT c.*, a.name AS asset_name FROM clips c JOIN assets a ON a.id = c.asset_id WHERE c.id = ?').get(id) as any;
      created.push({ ...hydrateClip(c), rank: i + 1 });
    });
    accessLog(user, 'clipper.analyze', `Analyzed "${row.name}" (${result.contentProfile.label} + ${result.gameProfile.name}); ranked ${created.length} candidate moments; found ${elements.length} stream element candidates.`, req);
    return ok({
      analysis: {
        duration: result.duration, events: result.events, stats: result.stats, elements, elementsEngine: layoutEngine,
        vision: result.vision, transcript: result.transcript, chat: result.chat, gameProfile: result.gameProfile,
        contentProfile: result.contentProfile, thresholds: result.thresholds, learningEnabled: result.learningEnabled,
        warnings: result.warnings, gameGuess: result.gameGuess, pipeline: result.pipeline,
      },
      clips: created,
      engine,
      warnings: result.warnings,
    });
  }
  if (pathname === '/api/clipper/elements' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const row = assetRow(String(body.assetId || ''));
    if (!row) throw new HttpError(404, 'Choose a video to scan.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You cannot scan that asset.');
    if (row.kind !== 'video') throw new HttpError(400, 'Stream element scan needs a video asset.');
    const info = await probeMedia(row.path);
    const duration = Number(info.duration) || 0;
    const scan = await scanStreamElements(row.path, { duration });
    let elements = scan.elements;
    let method: 'layout-scan' | 'vision' = 'layout-scan';
    let engine = `Layout scan of ${scan.frames} sampled frames: candidate panels from persistent edges. Names are guesses from shape and position; check each box on the preview.`;
    const visionRequested = body.vision !== false;
    const cfg = llmConfigured();
    if (visionRequested && cfg.ready) {
      try {
        const ve = await detectElementsWithVision(row.path, duration);
        if (ve.elements.length) {
          elements = ve.elements;
          method = 'vision';
          engine = `Vision model (${cfg.model}) found ${ve.elements.length} stream elements in ${ve.frames} sampled frames. Review each box on the preview before export.`;
        } else if (ve.error) {
          engine += ` Vision pass failed: ${ve.error}`;
        } else {
          engine += ' The vision model reported no clear stream elements.';
        }
      } catch (e: any) {
        engine += ` Vision pass failed: ${String(e?.message || e || 'unknown error').slice(0, 180)}`;
      }
    } else if (visionRequested) {
      engine += ' No local LLM endpoint is configured, so the layout scan names are guesses. Add a vision-capable model in Settings → Local LLM for semantic labels.';
    }
    accessLog(user, 'clipper.elements', `Scanned "${row.name}" for stream elements (${method}); found ${elements.length} candidates.`, req);
    return ok({ elements, engine, method, duration });
  }
  // ----- Music Video Studio: scan source clips for AMV / GMV auto edits -----
  if (pathname === '/api/music-video/scan' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const ids: string[] = Array.from(new Set((Array.isArray(body.assetIds) ? body.assetIds : []).map((x: any) => String(x)).filter(Boolean))).slice(0, 24) as string[];
    if (!ids.length) throw new HttpError(400, 'Choose at least one video clip to scan.');
    const mode = ['amv', 'gmv'].includes(String(body.mode)) ? String(body.mode) : 'amv';
    for (const id of ids) {
      const r = assetRow(id);
      if (r && !canAccessAsset(user, r)) throw new HttpError(403, 'You cannot use one of those clips.');
    }
    const clips: any[] = [];
    let failed = 0;
    const queue = ids.slice();
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift()!;
        const row = assetRow(id);
        if (!row) { failed++; clips.push({ assetId: id, name: id, error: 'Clip not found.' }); continue; }
        if (row.kind !== 'video') { failed++; clips.push({ assetId: row.id, name: row.name, error: 'Not a video asset. Only video clips can be auto edited.' }); continue; }
        try {
          const scan = await scanMusicClips(row.path, { mode });
          clips.push({ assetId: row.id, name: row.name, ...scan });
        } catch (e: any) {
          failed++;
          clips.push({ assetId: row.id, name: row.name, error: String(e?.message || e || 'Could not scan this clip.').slice(0, 200) });
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const okClips = clips.filter((c) => !c.error);
    if (!okClips.length) throw new HttpError(422, 'No video clip could be scanned. Check the files and try again.');
    clips.sort((a, b) => ids.indexOf(a.assetId) - ids.indexOf(b.assetId));
    const engine = `Clip scan: ${okClips.length} video clip(s) scored by local FFmpeg signals (loudness, loudness jumps, speech activity, scene cuts) with ${mode.toUpperCase()} weighting.`;
    accessLog(user, 'music_video.scan', `Scanned ${okClips.length} clip(s) for a ${mode.toUpperCase()} auto edit (${failed} failed).`, req);
    return ok({ clips, engine, mode });
  }
  // ----- Auto Clipper Pro: profiles, settings, preference learning -----
  if (pathname === '/api/clipper/profiles' && method === 'GET') {
    const settings = getClipperSettings(user.id);
    return ok({
      profiles: listGameProfiles(),
      builtinIds: BUILTIN_GAME_PROFILES.map((p) => p.id),
      contentProfiles: Object.values(CONTENT_PROFILES).map((p) => ({ id: p.id, label: p.label, description: p.description, weights: p.weights })),
      dimensions: DIMENSION_KEYS.map((k) => ({ key: k, label: DIMENSION_LABELS[k] })),
      thresholds: settings.thresholds, learningEnabled: settings.learningEnabled,
    });
  }
  if (pathname === '/api/clipper/profiles' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    try {
      const profile = saveGameProfile(body, user.id);
      accessLog(user, 'clipper.profile', `Saved game profile "${profile.name}" (${profile.config.events.length} event rules).`, req);
      return ok({ profile }, 201);
    } catch (e: any) { throw new HttpError(400, String(e?.message || 'Could not save the profile.')); }
  }
  if (pathname === '/api/clipper/profiles/import' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const res = importGameProfilePack(body?.pack ?? body, user.id);
    accessLog(user, 'clipper.profile_import', `Imported ${res.imported.length} game profile(s); skipped ${res.skipped}.`, req);
    return ok(res);
  }
  if (pathname === '/api/clipper/profiles/export' && method === 'GET') {
    const all = url.searchParams.get('all') === '1';
    const profiles = listGameProfiles().filter((p) => all || !p.builtin).map((p) => ({ name: p.name, category: p.category, description: p.description, config: p.config }));
    if (!profiles.length) throw new HttpError(404, 'No custom profiles to export yet. Create one or use ?all=1 to export built-in profiles too.');
    return new Response(JSON.stringify({ schema: 'modus-clipper-profile-pack/1', exportedAt: now(), profiles }, null, 2), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="modus-clipper-profiles.json"' },
    });
  }
  if (seg[1] === 'clipper' && seg[2] === 'profiles' && seg[3] && seg.length === 4 && method === 'DELETE') {
    requireWriter(user);
    if (BUILTIN_GAME_PROFILES.some((p) => p.id === seg[3])) throw new HttpError(400, 'Built-in game profiles cannot be deleted.');
    const removed = deleteGameProfile(seg[3]);
    if (!removed) throw new HttpError(404, 'Game profile not found.');
    accessLog(user, 'clipper.profile_delete', `Deleted custom game profile ${seg[3]}.`, req);
    return ok({ ok: true });
  }
  if (pathname === '/api/clipper/settings' && method === 'GET') {
    return ok({ settings: getClipperSettings(user.id), preferences: getPreferenceProfile(user.id) });
  }
  if (pathname === '/api/clipper/settings' && method === 'PUT') {
    requireWriter(user);
    const body = await readJson(req);
    const settings = setClipperSettings(user.id, body);
    accessLog(user, 'clipper.settings', `Updated Auto Clipper thresholds/learning settings (learning ${settings.learningEnabled ? 'on' : 'off'}).`, req);
    return ok({ settings, preferences: getPreferenceProfile(user.id) });
  }
  if (pathname === '/api/clipper/preferences' && method === 'GET') {
    return ok({ preferences: getPreferenceProfile(user.id), settings: getClipperSettings(user.id) });
  }
  if (pathname === '/api/clipper/preferences' && method === 'DELETE') {
    requireWriter(user);
    const preferences = resetPreferences(user.id);
    accessLog(user, 'clipper.preferences_reset', 'Reset Auto Clipper preference learning data (ratings and performance stats).', req);
    return ok({ preferences });
  }
  if (pathname === '/api/clipper/feedback' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const clip = db.query('SELECT * FROM clips WHERE id = ?').get(String(body.clipId || '')) as any;
    if (!clip) throw new HttpError(404, 'Clip not found.');
    try {
      const preferences = recordFeedback(user.id, clip, String(body.verdict || ''), String(body.reason || ''));
      accessLog(user, 'clipper.feedback', `Rated clip "${clip.title}" as ${body.verdict}.`, req);
      return ok({ preferences });
    } catch (e: any) { throw new HttpError(400, String(e?.message || 'Could not save feedback.')); }
  }
  if (pathname === '/api/clipper/performance' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const clip = db.query('SELECT * FROM clips WHERE id = ?').get(String(body.clipId || '')) as any;
    if (!clip) throw new HttpError(404, 'Clip not found.');
    const preferences = savePerformance(user.id, clip, body);
    accessLog(user, 'clipper.performance', `Saved performance stats for clip "${clip.title}".`, req);
    return ok({ preferences });
  }

  if (pathname === '/api/clipper/assistant' && method === 'POST') {
    const body = await readJson(req);
    const query = String(body.query || '').trim().slice(0, 600);
    if (!query) throw new HttpError(400, 'Type what you want to find, for example: find the five funniest moments.');
    const where = ['1=1'];
    const args: any[] = [];
    if (!['owner', 'admin'].includes(user.role)) {
      where.push("(c.project_id IS NULL OR c.project_id IN (SELECT id FROM projects WHERE owner_id = ? UNION SELECT project_id FROM project_members WHERE user_id = ?))");
      args.push(user.id, user.id);
    }
    if (body.projectId) { where.push('c.project_id = ?'); args.push(String(body.projectId)); }
    const rows = db.query(`SELECT c.*, a.name AS asset_name FROM clips c JOIN assets a ON a.id = c.asset_id WHERE ${where.join(' AND ')} ORDER BY c.score DESC LIMIT 600`).all(...args) as any[];
    const clips: AssistantClip[] = rows.map((r) => {
      const h = hydrateClip(r);
      return { ...h, evidence: Array.isArray(h.evidence) ? h.evidence : [] } as AssistantClip;
    });
    const interpreted = await interpretAssistantQuery(query);
    const found = searchAssistantClips(clips, interpreted.filters);
    accessLog(user, 'clipper.assistant', `Searched ${clips.length} clip(s) for "${query.slice(0, 80)}": ${found.matches.length} match(es) via ${interpreted.usedLlm ? 'LLM intent + metadata search' : 'keyword rules'}.`, req);
    return ok({
      matches: found.matches, method: interpreted.method, note: found.note || interpreted.note, interpretation: interpreted.note,
      filters: interpreted.filters, relaxed: found.relaxed, totalConsidered: clips.length,
    });
  }
  if (pathname === '/api/clipper/markers' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const row = assetRow(String(body.assetId || ''));
    if (!row) throw new HttpError(404, 'Choose a video asset for the marker.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You cannot mark that asset.');
    if (row.kind !== 'video') throw new HttpError(400, 'Manual markers need a video asset.');
    const info = await probeMedia(row.path);
    const duration = Number(info.duration) || 0;
    if (!(duration > 0)) throw new HttpError(400, 'Could not read the video duration.');
    const t = Math.max(0, Math.min(duration, Number(body.time ?? body.start ?? 0) || 0));
    const pre = Math.max(0, Math.min(30, Number(body.pre ?? 4)));
    const post = Math.max(1, Math.min(60, Number(body.post ?? 8)));
    let start = Math.max(0, t - pre);
    let end = Math.min(duration, t + post);
    if (end - start < Math.min(3, duration)) { end = Math.min(duration, start + Math.min(3, duration)); start = Math.max(0, end - Math.min(3, duration)); }
    const projectId = body.projectId && canEditProject(user, body.projectId) ? String(body.projectId) : row.project_id;
    const category = ['funny', 'unexpected', 'skillful', 'dramatic', 'informative', 'emotional', 'memorable', 'gameplay', 'conversation', 'reaction', 'music'].includes(String(body.category || '').toLowerCase()) ? String(body.category).toLowerCase() : 'memorable';
    const title = String(body.title || '').trim().slice(0, 96) || `Manual marker at ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const note = String(body.note || '').trim().slice(0, 300);
    const dimensions = Object.fromEntries(DIMENSION_KEYS.map((k) => [k, 0]));
    Object.assign(dimensions, { entertainment: 60, context: 78, standalone: 64, hook: 58, payoff: 58, replay: 50 });
    const reasons = [`Manual marker placed by the user at ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} with ${pre}s lead-in and ${post}s tail.`, ...(note ? [`Note: ${note}`] : []), 'Manual markers start at score 85 and can be edited, approved, rejected or rated like any other candidate.'];
    const suggestions = { title, description: note || `Manual marker from “${row.name}”.`, hashtags: ['#shorts', '#clips', `#${category}`], template: 'clean', aspect: '9:16' };
    const id = uid('clip_');
    const ts = now();
    db.query(`INSERT INTO clips (id, project_id, asset_id, title, start, end, score, tags, status, profile, classification, category, summary, quote, dimensions, reasons, evidence, suggestions, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, projectId || null, row.id, title, Number(start.toFixed(2)), Number(end.toFixed(2)), 85, json(['manual marker', category]), 'pending', 'manual',
      'Manual marker', category, note || `Manual marker at ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, '', json(dimensions), json(reasons),
      json([{ type: 'manual', time: Number(t.toFixed(2)), text: `User placed a manual marker at ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.` }]), json(suggestions), 'manual', ts,
    );
    accessLog(user, 'clipper.marker', `Added manual marker "${title}" at ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} on "${row.name}".`, req);
    const created = db.query('SELECT c.*, a.name AS asset_name FROM clips c JOIN assets a ON a.id = c.asset_id WHERE c.id = ?').get(id) as any;
    return ok({ clip: hydrateClip(created) }, 201);
  }

  if (pathname === '/api/clips' && method === 'GET') {
    const projectId = url.searchParams.get('projectId') || '';
    const assetId = url.searchParams.get('assetId') || '';
    const statusFilter = url.searchParams.get('status') || '';
    const categoryFilter = (url.searchParams.get('category') || '').toLowerCase().trim();
    const q = (url.searchParams.get('q') || '').trim();
    const where = ['1=1'];
    const args: any[] = [];
    if (!['owner', 'admin'].includes(user.role)) {
      where.push("(c.project_id IS NULL OR c.project_id IN (SELECT id FROM projects WHERE owner_id = ? UNION SELECT project_id FROM project_members WHERE user_id = ?))");
      args.push(user.id, user.id);
    }
    if (projectId) { where.push('c.project_id = ?'); args.push(projectId); }
    if (assetId) { where.push('c.asset_id = ?'); args.push(assetId); }
    if (['pending', 'approved', 'rejected'].includes(statusFilter)) { where.push('c.status = ?'); args.push(statusFilter); }
    if (categoryFilter) { where.push("LOWER(COALESCE(c.category, '')) = ?"); args.push(categoryFilter); }
    if (url.searchParams.get('favorite') === '1') where.push('COALESCE(c.favorite, 0) = 1');
    if (q) {
      where.push("(c.title LIKE ? OR COALESCE(c.summary,'') LIKE ? OR COALESCE(c.quote,'') LIKE ? OR COALESCE(c.category,'') LIKE ? OR COALESCE(c.tags,'') LIKE ? OR COALESCE(c.reasons,'') LIKE ? OR COALESCE(c.evidence,'') LIKE ? OR a.name LIKE ?)");
      const like = `%${q}%`;
      args.push(like, like, like, like, like, like, like, like);
    }
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') || 300)));
    const rows = db.query(`SELECT c.*, a.name AS asset_name, a.project_id AS asset_project_id FROM clips c JOIN assets a ON a.id = c.asset_id WHERE ${where.join(' AND ')} ORDER BY CASE c.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, c.score DESC LIMIT ?`).all(...args, limit) as any[];
    return ok({ clips: rows.map(hydrateClip) });
  }
  if (seg[1] === 'clips' && seg[2]) {
    const clip = db.query('SELECT * FROM clips WHERE id = ?').get(seg[2]) as any;
    if (!clip) throw new HttpError(404, 'Clip not found.');
    if (clip.project_id && !canSeeProject(user, clip.project_id)) throw new HttpError(403, 'You cannot view this clip.');
    if (method === 'PATCH') {
      requireWriter(user);
      const body = await readJson(req);
      const title = body.title !== undefined ? String(body.title).trim().slice(0, 120) : clip.title;
      const start = body.start !== undefined ? Math.max(0, Number(body.start)) : clip.start;
      const end = body.end !== undefined ? Math.max(start + 0.5, Number(body.end)) : clip.end;
      const status = body.status !== undefined && ['pending', 'approved', 'rejected'].includes(body.status) ? body.status : clip.status;
      let tags = clip.tags;
      if (body.tags !== undefined) tags = json(Array.isArray(body.tags) ? body.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 24) : []);
      const category = body.category !== undefined ? String(body.category || '').toLowerCase().trim().slice(0, 24) : clip.category;
      const favorite = body.favorite !== undefined ? (body.favorite ? 1 : 0) : (clip.favorite || 0);
      db.query('UPDATE clips SET title = ?, start = ?, end = ?, status = ?, tags = ?, category = ?, favorite = ? WHERE id = ?').run(title, start, end, status, tags, category, favorite, clip.id);
      if (status !== clip.status) accessLog(user, 'clipper.review', `Clip "${title}" marked ${status}.`, req);
      const updated = db.query('SELECT c.*, a.name AS asset_name FROM clips c JOIN assets a ON a.id = c.asset_id WHERE c.id = ?').get(clip.id) as any;
      return ok({ clip: hydrateClip(updated) });
    }
    if (method === 'DELETE') {
      requireWriter(user);
      db.query('DELETE FROM clips WHERE id = ?').run(clip.id);
      return ok({ ok: true });
    }
  }

  // ----- Workflows -----
  if (pathname === '/api/workflows' && method === 'GET') {
    const rows = db.query('SELECT * FROM workflows ORDER BY is_template DESC, updated_at DESC').all() as any[];
    return ok({
      workflows: rows.map((r) => {
        const lastRun = db.query('SELECT * FROM workflow_runs WHERE workflow_id = ? ORDER BY started_at DESC LIMIT 1').get(r.id) as any;
        return { ...r, nodes: parseJson(r.nodes, []), edges: parseJson(r.edges, []), lastRun: lastRun ? { ...lastRun, log: parseJson(lastRun.log, []) } : null };
      }),
    });
  }
  if (pathname === '/api/workflows' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 100);
    if (!name) throw new HttpError(400, 'Workflow name is required.');
    const nodes = Array.isArray(body.nodes) ? body.nodes : [];
    const edges = Array.isArray(body.edges) ? body.edges : [];
    if (nodes.length > 60) throw new HttpError(400, 'A workflow can have at most 60 nodes.');
    const id = uid('wf_');
    const ts = now();
    db.query('INSERT INTO workflows (id, name, description, nodes, edges, owner_id, is_template, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)').run(id, name, String(body.description || '').slice(0, 500), json(nodes), json(edges), user.id, ts, ts);
    accessLog(user, 'workflow.create', `Created workflow "${name}".`, req);
    return ok({ workflow: { ...(db.query('SELECT * FROM workflows WHERE id = ?').get(id) as any), nodes, edges } }, 201);
  }
  if (seg[1] === 'workflows' && seg[2] && seg.length === 3) {
    const wf = db.query('SELECT * FROM workflows WHERE id = ?').get(seg[2]) as any;
    if (!wf) throw new HttpError(404, 'Workflow not found.');
    if (method === 'GET') {
      const runs = (db.query('SELECT * FROM workflow_runs WHERE workflow_id = ? ORDER BY started_at DESC LIMIT 12').all(wf.id) as any[]).map((r) => ({ ...r, log: parseJson(r.log, []) }));
      return ok({ workflow: { ...wf, nodes: parseJson(wf.nodes, []), edges: parseJson(wf.edges, []) }, runs });
    }
    if (method === 'PATCH') {
      requireWriter(user);
      if (!(wf.owner_id === user.id || ['owner', 'admin'].includes(user.role))) throw new HttpError(403, 'You cannot edit this workflow.');
      const body = await readJson(req);
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 100) : wf.name;
      if (!name) throw new HttpError(400, 'Workflow name is required.');
      const nodes = body.nodes !== undefined && Array.isArray(body.nodes) ? body.nodes : parseJson(wf.nodes, []);
      const edges = body.edges !== undefined && Array.isArray(body.edges) ? body.edges : parseJson(wf.edges, []);
      const description = body.description !== undefined ? String(body.description).slice(0, 500) : wf.description;
      db.query('UPDATE workflows SET name = ?, description = ?, nodes = ?, edges = ?, updated_at = ? WHERE id = ?').run(name, description, json(nodes), json(edges), now(), wf.id);
      return ok({ workflow: { ...(db.query('SELECT * FROM workflows WHERE id = ?').get(wf.id) as any), nodes, edges } });
    }
    if (method === 'DELETE') {
      requireWriter(user);
      if (!(wf.owner_id === user.id || ['owner', 'admin'].includes(user.role))) throw new HttpError(403, 'You cannot delete this workflow.');
      db.query('DELETE FROM workflows WHERE id = ?').run(wf.id);
      return ok({ ok: true });
    }
  }
  if (seg[1] === 'workflows' && seg[2] && seg[3] === 'run' && seg.length === 4 && method === 'POST') {
    requireWriter(user);
    const wf = db.query('SELECT * FROM workflows WHERE id = ?').get(seg[2]) as any;
    if (!wf) throw new HttpError(404, 'Workflow not found.');
    const body = await readJson(req);
    const projectId = body.projectId && canEditProject(user, body.projectId) ? String(body.projectId) : null;
    const runId = uid('run_');
    const ts = now();
    db.query('INSERT INTO workflow_runs (id, workflow_id, status, log, user_id, started_at) VALUES (?, ?, ?, ?, ?, ?)').run(runId, wf.id, 'queued', '[]', user.id, ts);
    const job = enqueueJob({ type: 'workflow', label: `Workflow: ${wf.name}`, input: { workflowId: wf.id, runId, projectId }, userId: user.id, projectId });
    accessLog(user, 'workflow.run', `Queued workflow "${wf.name}".`, req);
    return ok({ runId, job: hydrateJob(job) }, 202);
  }
  if (seg[1] === 'workflow-runs' && seg[2] && method === 'GET') {
    const run = db.query('SELECT * FROM workflow_runs WHERE id = ?').get(seg[2]) as any;
    if (!run) throw new HttpError(404, 'Workflow run not found.');
    return ok({ run: { ...run, log: parseJson(run.log, []) } });
  }

  // ----- Models -----
  if (pathname === '/api/models' && method === 'GET') {
    const system = await collectSystemInfo();
    const comfy = await getComfyStatus();
    const installed = db.query('SELECT * FROM installed_models ORDER BY installed_at DESC').all() as any[];
    const models = MODEL_CATALOG.map((m) => ({
      ...m,
      compatibility: modelCompatibility(m.sizeGb, m.vramGb, system.gpu),
      installed: installed.some((i) => i.model_id === m.id),
      registration: installed.find((i) => i.model_id === m.id) || null,
    }));
    return ok({
      models, installed,
      hardware: { gpu: system.gpu, memory: system.memory, cpu: system.cpu, disk: system.disk, platform: system.platform },
      comfyui: { url: comfy.url, reachable: comfy.reachable, checkpoints: comfy.checkpoints, error: comfy.error, checkpointSelected: getSetting('comfyui_checkpoint') },
      blender: system.tools.blender,
      note: 'Licenses are summarized for guidance and can change. Open the license link and confirm terms before commercial use. MODUS never downloads multi-gigabyte weights without an explicit action.',
    });
  }
  if (pathname === '/api/models/register' && method === 'POST') {
    requireOwner(user);
    const body = await readJson(req);
    const entry = MODEL_CATALOG.find((m) => m.id === body.modelId);
    if (!entry) throw new HttpError(404, 'Model is not in the catalog.');
    const p = String(body.path || '').trim();
    if (!p || !existsSync(p)) throw new HttpError(400, 'File not found. Enter the full path to a model file that exists on this computer.');
    const st = statSync(p);
    if (st.isDirectory()) throw new HttpError(400, 'Enter a model file, not a folder.');
    const id = uid('mdl_');
    db.query('INSERT INTO installed_models (id, model_id, name, family, path, size_bytes, commercial_use, notes, installed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, entry.id, entry.name, entry.family, p, st.size, entry.commercialUse, String(body.notes || '').slice(0, 300), now());
    accessLog(user, 'model.register', `Registered local model file for ${entry.name} (${Math.round(st.size / 1048576)} MB).`, req);
    return ok({ registration: db.query('SELECT * FROM installed_models WHERE id = ?').get(id) }, 201);
  }
  if (seg[1] === 'models' && seg[2] && method === 'DELETE') {
    requireOwner(user);
    const row = db.query('SELECT * FROM installed_models WHERE id = ?').get(seg[2]) as any;
    if (!row) throw new HttpError(404, 'Model registration not found.');
    db.query('DELETE FROM installed_models WHERE id = ?').run(row.id);
    accessLog(user, 'model.unregister', `Removed local registration for ${row.name}. The model file was not deleted.`, req);
    return ok({ ok: true });
  }

  // ----- Captions -----
  if (pathname === '/api/captions/transcribe' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const row = assetRow(String(body.assetId || ''));
    if (!row) throw new HttpError(404, 'Choose a video or audio asset.');
    if (!canAccessAsset(user, row)) throw new HttpError(403, 'You cannot transcribe that asset.');
    if (!['video', 'audio'].includes(row.kind)) throw new HttpError(400, 'Transcription needs a video or audio asset.');
    const url = getSetting('whisper_url');
    if (!url) throw new HttpError(400, 'No Whisper endpoint is configured. In Settings, add a local OpenAI-compatible Whisper server URL (for example faster-whisper-server). You can still import SRT/VTT files and edit cues manually.');
    const result = await transcribeWithWhisper(row.path, url, getSetting('whisper_model', 'whisper-1'));
    accessLog(user, 'captions.transcribe', `Transcribed "${row.name}" with Whisper endpoint.`, req);
    return ok(result);
  }
  if (pathname === '/api/captions/translate' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const cues = Array.isArray(body.cues) ? body.cues : [];
    const target = String(body.targetLanguage || '').trim().slice(0, 60);
    if (!target) throw new HttpError(400, 'Choose a target language.');
    if (!cues.length) throw new HttpError(400, 'There are no cues to translate.');
    if (!llmConfigured().ready) throw new HttpError(400, 'Translation needs a local LLM endpoint. Add one in Settings (for example Ollama or llama.cpp server).');
    const llmStatus = await getLlmStatus();
    if (!llmStatus.reachable) throw new HttpError(503, 'The configured LLM endpoint is not reachable.');
    const raw = await chatLLM([
      { role: 'system', content: 'You translate subtitles. Reply ONLY with JSON: {"translations":["..."]} with exactly one translated string per input cue, in the same order. Keep timing untouched and keep lines short and natural.' },
      { role: 'user', content: `Target language: ${target}\nCues: ${JSON.stringify(cues.map((c: any) => c.text))}` },
    ], { json: true, temperature: 0.2, maxTokens: 3000 });
    let translations: string[] = [];
    try {
      const parsed = JSON.parse(raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim());
      translations = Array.isArray(parsed.translations) ? parsed.translations.map(String) : [];
    } catch {}
    if (translations.length !== cues.length) throw new HttpError(502, 'The LLM response could not be matched to the caption cues. Try again with fewer cues.');
    const out = cues.map((c: any, i: number) => ({ ...c, text: translations[i] }));
    return ok({ cues: out, engine: `Local LLM (${llmStatus.model})` });
  }

  // ----- Social -----
  if (pathname === '/api/social/status' && method === 'GET') {
    return ok(socialStatus());
  }
  if (seg[1] === 'social' && seg[2] === 'oauth' && seg[3] && seg[4] === 'start' && seg.length === 5 && method === 'GET') {
    requireAdmin(user);
    const originParam = String(url.searchParams.get('origin') || '').replace(/\/+$/, '');
    let origin = url.origin;
    if (originParam) {
      try {
        const o = new URL(originParam);
        const pub = process.env.MODUS_PUBLIC_URL ? new URL(process.env.MODUS_PUBLIC_URL).origin : '';
        const loopback = isLoopbackHost(o.hostname);
        if (o.protocol === 'https:' || loopback || (pub && o.origin === pub)) origin = o.origin;
      } catch { /* keep the request origin */ }
    }
    try {
      const started = createOAuthStart(seg[3], origin);
      return ok(started);
    } catch (e: any) {
      throw new HttpError(400, String(e?.message || e || 'Could not start the connection.'));
    }
  }
  if (seg[1] === 'social' && seg[2] === 'disconnect' && seg[3] && seg.length === 4 && method === 'POST') {
    requireAdmin(user);
    try { disconnectPlatform(seg[3]); } catch (e: any) { throw new HttpError(400, String(e?.message || e || 'Could not disconnect.')); }
    return ok({ ok: true, status: socialStatus() });
  }
  if (seg[1] === 'social' && seg[2] === 'test' && seg[3] && seg.length === 4 && method === 'POST') {
    requireAdmin(user);
    return ok(await testPlatform(seg[3]));
  }
  if (seg[1] === 'social' && seg[2] === 'twitch' && seg[3] === 'clips' && seg.length === 4 && method === 'GET') {
    requireWriter(user);
    try { return ok(await listTwitchClips()); } catch (e: any) { throw new HttpError(422, String(e?.message || e || 'Could not load Twitch clips.')); }
  }
  if (seg[1] === 'social' && seg[2] === 'twitch' && seg[3] === 'import' && seg.length === 4 && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const projectId = body.projectId ? String(body.projectId) : null;
    if (projectId && !canEditProject(user, projectId)) throw new HttpError(403, 'You cannot add assets to that project.');
    try {
      const res = await importTwitchClip(String(body.clipId || ''), user.id, projectId);
      return ok(res, 201);
    } catch (e: any) {
      throw new HttpError(422, String(e?.message || e || 'Could not import that Twitch clip.'));
    }
  }
  if (pathname === '/api/social/youtube/recordings' && method === 'GET') {
    requireWriter(user);
    try { return ok(await listYouTubeRecordings(Number(url.searchParams.get('limit') || 30))); } catch (e: any) { throw new HttpError(422, String(e?.message || e || 'Could not load YouTube recordings.')); }
  }
  if (pathname === '/api/social/twitch/videos' && method === 'GET') {
    requireWriter(user);
    try { return ok(await listTwitchVideos(Number(url.searchParams.get('limit') || 30))); } catch (e: any) { throw new HttpError(422, String(e?.message || e || 'Could not load Twitch past broadcasts.')); }
  }
  const importFail = (e: any): Response => { if (e instanceof ImportError) throw new HttpError(e.status, e.message); throw e; };
  if (pathname === '/api/imports' && method === 'GET') {
    requireWriter(user);
    return ok({ imports: listImports(60), ytdlp: await ytdlpStatus(url.searchParams.get('tool') === 'refresh'), maxUploadGb: MAX_UPLOAD_GB });
  }
  if (pathname === '/api/imports' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const projectId = body.projectId ? String(body.projectId) : null;
    if (projectId && !canEditProject(user, projectId)) throw new HttpError(403, 'You cannot add assets to that project.');
    try {
      const imp = await createImport({ url: String(body.url || ''), title: body.title ? String(body.title) : null, duration: body.duration ?? null, projectId, userId: user.id });
      accessLog(user, 'import.start', `Started ${imp.platformLabel} recording import: ${imp.title}.`, req);
      return ok({ import: imp }, 202);
    } catch (e) { return importFail(e); }
  }
  if (seg[1] === 'imports' && seg[2] && seg[3] === 'cancel' && seg.length === 4 && method === 'POST') {
    requireWriter(user);
    try { return ok({ import: cancelImport(seg[2], user) }); } catch (e) { return importFail(e); }
  }
  if (seg[1] === 'imports' && seg[2] && seg.length === 3 && method === 'DELETE') {
    requireWriter(user);
    try { return ok(removeImport(seg[2], user)); } catch (e) { return importFail(e); }
  }
  if (pathname === '/api/posts' && method === 'GET') {
    const rows = db.query('SELECT * FROM posts ORDER BY created_at DESC').all();
    return ok({ posts: rows.map(hydratePost) });
  }
  if (pathname === '/api/posts' && method === 'POST') {
    requireWriter(user);
    const body = await readJson(req);
    const title = String(body.title || '').trim().slice(0, 100);
    if (!title) throw new HttpError(400, 'Post title is required.');
    const validPlatforms = ['youtube', 'twitch', 'tiktok', 'instagram', 'facebook'];
    const platforms = Array.isArray(body.platforms) ? body.platforms.filter((p: any) => validPlatforms.includes(p)) : [];
    if (!platforms.length) throw new HttpError(400, 'Choose at least one platform.');
    const asset = body.assetId ? assetRow(String(body.assetId)) : null;
    if (body.assetId && (!asset || !canAccessAsset(user, asset))) throw new HttpError(400, 'Selected video asset was not found.');
    const hashtags = Array.isArray(body.hashtags) ? body.hashtags.map((h: any) => String(h).trim()).filter(Boolean).slice(0, 30) : [];
    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt).toISOString() : null;
    const status = scheduledAt && !Number.isNaN(new Date(scheduledAt).getTime()) && new Date(scheduledAt).getTime() > Date.now() ? 'scheduled' : 'draft';
    const id = uid('post_');
    const ts = now();
    db.query('INSERT INTO posts (id, title, description, hashtags, platforms, asset_id, thumb_asset_id, status, scheduled_at, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, title, String(body.description || '').slice(0, 5000), json(hashtags), json(platforms), asset?.id || null, body.thumbAssetId || null, status, scheduledAt, user.id, ts, ts,
    );
    accessLog(user, 'social.post_create', `Created post "${title}" (${status}).`, req);
    return ok({ post: hydratePost(db.query('SELECT * FROM posts WHERE id = ?').get(id)) }, 201);
  }
  if (seg[1] === 'posts' && seg[2] && seg.length === 3) {
    const post = db.query('SELECT * FROM posts WHERE id = ?').get(seg[2]) as any;
    if (!post) throw new HttpError(404, 'Post not found.');
    if (method === 'PATCH') {
      requireWriter(user);
      if (post.status === 'published') throw new HttpError(409, 'Published posts are locked. Duplicate the content into a new post instead.');
      const body = await readJson(req);
      const title = body.title !== undefined ? String(body.title).trim().slice(0, 100) : post.title;
      const description = body.description !== undefined ? String(body.description).slice(0, 5000) : post.description;
      const hashtags = body.hashtags !== undefined ? json(Array.isArray(body.hashtags) ? body.hashtags.map((h: any) => String(h).trim()).filter(Boolean) : parseJson(post.hashtags, [])) : post.hashtags;
      const platforms = body.platforms !== undefined ? json(Array.isArray(body.platforms) ? body.platforms.filter((p: any) => ['youtube', 'twitch', 'tiktok', 'instagram', 'facebook'].includes(p)) : parseJson(post.platforms, [])) : post.platforms;
      if (!parseJson(platforms, []).length) throw new HttpError(400, 'Choose at least one platform.');
      const assetId = body.assetId !== undefined ? body.assetId || null : post.asset_id;
      if (assetId && !assetRow(assetId)) throw new HttpError(400, 'Selected asset was not found.');
      const thumbAssetId = body.thumbAssetId !== undefined ? body.thumbAssetId || null : post.thumb_asset_id;
      const scheduledAt = body.scheduledAt !== undefined ? (body.scheduledAt ? new Date(body.scheduledAt).toISOString() : null) : post.scheduled_at;
      let status = post.status;
      if (body.status !== undefined) status = ['draft', 'scheduled'].includes(body.status) ? body.status : status;
      else if (scheduledAt && new Date(scheduledAt).getTime() > Date.now() && post.status !== 'scheduled') status = 'scheduled';
      if (status === 'scheduled' && !scheduledAt) throw new HttpError(400, 'A scheduled post needs a date and time.');
      db.query('UPDATE posts SET title = ?, description = ?, hashtags = ?, platforms = ?, asset_id = ?, thumb_asset_id = ?, status = ?, scheduled_at = ?, updated_at = ? WHERE id = ?').run(title, description, hashtags, platforms, assetId, thumbAssetId, status, scheduledAt, now(), post.id);
      return ok({ post: hydratePost(db.query('SELECT * FROM posts WHERE id = ?').get(post.id)) });
    }
    if (method === 'DELETE') {
      requireWriter(user);
      db.query('DELETE FROM posts WHERE id = ?').run(post.id);
      return ok({ ok: true });
    }
  }
  if (seg[1] === 'posts' && seg[2] && seg[3] === 'publish' && seg.length === 4 && method === 'POST') {
    requireWriter(user);
    try {
      const updated = await publishPost(seg[2], user.id);
      return ok({ post: hydratePost(updated) });
    } catch (e: any) {
      const msg = String(e?.message || e);
      if (msg === 'Post not found.') throw new HttpError(404, msg);
      throw new HttpError(422, msg);
    }
  }

  // ----- Settings, backups, activity (owner) -----
  if (pathname === '/api/settings' && method === 'GET') {
    requireOwner(user);
    const ENV_KEYS = ['MODUS_LLM_API_KEY', 'MODUS_PUBLIC_URL', 'MODUS_UPDATE_URL', 'MODUS_DOWNLOAD_BASE_URL', 'MODUS_MAX_UPLOAD_GB', 'YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN', 'YOUTUBE_PRIVACY_STATUS', 'YOUTUBE_CATEGORY_ID', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_PRIVACY_LEVEL', 'META_APP_ID', 'META_APP_SECRET', 'META_GRAPH_VERSION', 'META_PAGE_ID', 'TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET', 'TWITCH_CHANNEL_LOGIN', 'YTDLP_PATH', 'YTDLP_COOKIES_FROM_BROWSER', 'YTDLP_COOKIES_FILE', 'BLENDER_PATH', 'FFMPEG_PATH'];
    return ok({
      settings: allSettings(),
      env: ENV_KEYS.map((k) => ({ key: k, present: Boolean((process.env[k] || '').trim()), secret: /TOKEN|SECRET|KEY/.test(k) })),
      dataDir: DATA_DIR,
      version: APP_VERSION,
    });
  }
  if (pathname === '/api/settings' && method === 'PUT') {
    requireOwner(user);
    const body = await readJson(req);
    const input = body.settings && typeof body.settings === 'object' ? body.settings : {};
    const allowed = ['studio_name', 'owner_name', 'personalized_at', 'comfyui_url', 'comfyui_checkpoint', 'llm_url', 'llm_model', 'whisper_url', 'whisper_model', 'blender_path', 'default_aspect', 'default_quality', 'export_path'];
    const urlKeys = ['comfyui_url', 'llm_url', 'whisper_url'];
    for (const [k, v] of Object.entries(input)) {
      if (!allowed.includes(k)) continue;
      let val = String(v ?? '').trim().slice(0, k === 'export_path' ? 500 : 300);
      if (k === 'personalized_at') {
        if (val) setSetting('personalized_at', now());
        continue;
      }
      if (k === 'owner_name' || k === 'studio_name') val = val.replace(/\s+/g, ' ').slice(0, 60);
      if (urlKeys.includes(k) && val) {
        if (!/^https?:\/\//i.test(val)) throw new HttpError(400, `${k} must start with http:// or https://`);
        try { new URL(val); } catch { throw new HttpError(400, `${k} is not a valid URL.`); }
        val = val.replace(/\/+$/, '');
      }
      if (k === 'export_path' && val) {
        const fullPath = isAbsolute(val) || /^[A-Za-z]:[\\/]/.test(val);
        if (!fullPath) throw new HttpError(400, 'Export folder must be a full path, for example D:/MODUS Exports or /home/you/Exports.');
        try {
          mkdirSync(val, { recursive: true });
          accessSync(val, fsConstants.W_OK);
        } catch (e: any) {
          throw new HttpError(400, `Export folder cannot be created or written: ${e?.message || 'check the path and permissions'}`);
        }
      }
      setSetting(k, val);
    }
    clearAiCache();
    accessLog(user, 'settings.update', `Updated settings: ${Object.keys(input).filter((k) => allowed.includes(k)).join(', ') || 'none'}.`, req);
    return ok({ settings: allSettings() });
  }
  if (pathname === '/api/activity' && method === 'GET') {
    requireAdmin(user);
    const limit = Math.min(300, Number(url.searchParams.get('limit') || 120));
    const rows = db.query("SELECT a.*, u.name AS user_name, u.email AS user_email FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.action NOT LIKE 'auth.%' ORDER BY a.created_at DESC LIMIT ?").all(limit);
    return ok({ activity: rows });
  }
  if (pathname === '/api/backups' && method === 'GET') {
    requireOwner(user);
    return ok({ backups: listBackups().map(({ dir, ...b }) => b) });
  }
  if (pathname === '/api/backups' && method === 'POST') {
    requireOwner(user);
    const body = await readJson(req);
    const backup = createBackup(String(body.note || '').slice(0, 160), user.id);
    return ok({ backup: { ...backup, dir: undefined } }, 201);
  }
  if (seg[1] === 'backups' && seg[2] && seg.length === 4 && seg[3] === 'restore' && method === 'POST') {
    requireOwner(user);
    const res = restoreBackup(seg[2], user.id);
    clearAiCache();
    return ok(res);
  }
  if (seg[1] === 'backups' && seg[2] && seg.length === 3 && method === 'DELETE') {
    requireOwner(user);
    deleteBackup(seg[2], user.id);
    return ok({ ok: true });
  }

  throw new HttpError(404, 'API route not found.');
}

async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const pathname = url.pathname;
  try {
    // Remote access login (used only when MODUS_ACCESS_KEY protects network access).
    if (pathname === '/remote-login' && (req.method === 'GET' || req.method === 'HEAD')) return remoteLoginPage(url);
    if (pathname === '/api/remote-login' && req.method === 'POST') return await handleRemoteLogin(req);
    if (pathname === '/remote-logout' && (req.method === 'GET' || req.method === 'POST')) {
      return new Response(null, { status: 302, headers: { Location: '/remote-login', 'Set-Cookie': `${REMOTE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`, 'Cache-Control': 'no-store' } });
    }
    // OAuth callbacks arrive as top-level browser redirects. The state value is verified against the database.
    if (pathname.startsWith('/api/social/oauth/') && pathname.endsWith('/callback') && req.method === 'GET') {
      const parts = pathname.split('/').filter(Boolean);
      const platform = String(parts[3] || '').toLowerCase();
      const state = url.searchParams.get('state') || '';
      const originRow = (db.query('SELECT origin FROM oauth_states WHERE state = ?').get(state) as any) || null;
      const pub = (process.env.MODUS_PUBLIC_URL || '').replace(/\/+$/, '');
      const base = String(pub || originRow?.origin || url.origin).replace(/\/+$/, '');
      const err = url.searchParams.get('error');
      const errDesc = url.searchParams.get('error_description') || url.searchParams.get('error_message') || '';
      if (err) {
        return new Response(null, { status: 302, headers: { Location: `${base}/social?error=${encodeURIComponent(platform)}&message=${encodeURIComponent(errDesc || err)}` } });
      }
      try {
        const res = await handleOAuthCallback(platform, url.searchParams.get('code') || '', state);
        return new Response(null, { status: 302, headers: { Location: `${base}/social?connected=${encodeURIComponent(res.platform)}` } });
      } catch (e: any) {
        const msg = String(e?.message || e || 'Connection failed.').slice(0, 400);
        return new Response(null, { status: 302, headers: { Location: `${base}/social?error=${encodeURIComponent(platform)}&message=${encodeURIComponent(msg)}` } });
      }
    }
    if (pathname.startsWith('/api/')) return await handleApi(req, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail('Method not allowed', 405);
    // Local package hosting is removed. All downloads and updates come from GitHub Releases.
    if (pathname === '/get' || pathname.startsWith('/get/')) return fail('Downloads come from GitHub Releases only.', 404);
    // Production static hosting (after `bun run build`).
    if (existsSync(DIST_DIR)) {
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const candidate = resolve(DIST_DIR, rel);
      if (candidate.startsWith(resolve(DIST_DIR)) && existsSync(candidate) && statSync(candidate).isFile()) {
        const ext = extname(candidate).slice(1).toLowerCase();
        const mimes: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', json: 'application/json', map: 'application/json', wasm: 'application/wasm', vrm: 'model/gltf-binary', glb: 'model/gltf-binary', gltf: 'model/gltf+json', vrma: 'application/octet-stream', task: 'application/octet-stream' };
        return new Response(Bun.file(candidate), { headers: { 'Content-Type': mimes[ext] || 'application/octet-stream', 'Cache-Control': ext === 'html' ? 'no-cache' : 'public, max-age=3600' } });
      }
      if (!extname(pathname)) {
        const index = join(DIST_DIR, 'index.html');
        if (existsSync(index)) return new Response(Bun.file(index), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
      }
    }
    return new Response(
      `<!doctype html><html><head><meta charset="utf-8"><title>MODUS API</title><style>body{background:#070907;color:#e9f5e6;font-family:system-ui;padding:48px;line-height:1.6}code{color:#ff2333}a{color:#ff2333}</style></head><body><h1>MODUS API is running</h1><p>The frontend has not been built yet for direct hosting on port ${PORT}.</p><p>For development run <code>bun run dev</code> and open <a href="http://127.0.0.1:5173">http://127.0.0.1:5173</a>. For production run <code>bun run build</code>, then restart this server and open <a href="${LOCAL_URL}">${LOCAL_URL}</a> (or <a href="http://127.0.0.1:${PORT}">http://127.0.0.1:${PORT}</a>).</p></body></html>`,
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  } catch (e: any) {
    if (e instanceof HttpError) return fail(e.message, e.status);
    console.error('[MODUS] Unhandled request error:', e);
    const message = String(e?.message || 'Unexpected server error');
    return fail(message, 500);
  }
}

// If the data folder is new or empty, create the local studio profile and seed the demo workspace.
async function ensureLocalOwner() {
  if (localOwner()) return;
  const id = uid('usr_');
  const hash = await Bun.password.hash(`local-${crypto.randomUUID()}`, { algorithm: 'bcrypt', cost: 4 });
  db.query("INSERT INTO users (id, name, email, password_hash, role, title, color, active, created_at) VALUES (?, ?, ?, ?, 'owner', ?, '#ff2333', 1, ?)").run(id, 'CVG Owner', 'owner@local', hash, 'Studio Owner', now());
  try {
    await seedWorkspace(id);
  } catch (e) {
    console.error('[MODUS] Seed warning:', e);
  }
}
await ensureLocalOwner();
recoverJobs();
cleanupStaleUploads();
recoverImports();

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  idleTimeout: 255,
  maxRequestBodySize: Math.max(768 * 1024 * 1024, MAX_UPLOAD_BYTES + 64 * 1024 * 1024),
  fetch(req, srv) {
    const url = new URL(req.url);
    // Remote access key check for other devices or forwarded (tunnel) requests.
    const gate = remoteAccessGate(req, url, srv);
    if (gate) return gate;
    // MODUS Broadcast Studio ingest uses a WebSocket; Bun upgrades it before the normal API handler.
    if (url.pathname === '/api/stream/ingest') {
      const upgrade = handleStreamUpgrade(req, srv, url);
      if (upgrade) return upgrade;
      return undefined as any;
    }
    return handleRequest(req);
  },
  websocket: streamWebSocket,
  error(e) {
    console.error('[MODUS] Server error:', e);
    return fail('Server error', 500);
  },
});

setTimeout(() => kickWorker(), 300);
setTimeout(() => kickImportWorker().catch((e) => console.error('[MODUS] Import worker error:', e)), 400);
setInterval(() => {
  processScheduledPosts().catch((e) => console.error('[MODUS] Scheduler error:', e));
}, 60000);

startSystemMediaWatch();
recoverBugReports();
kickAutofixWorker();
setUpdateRestartGuard(() => {
  const blockers: string[] = [];
  const jobs = db.query("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued','running')").get() as any;
  if (Number(jobs?.n || 0) > 0) blockers.push('an active render job');
  const imports = db.query("SELECT COUNT(*) AS n FROM remote_imports WHERE status IN ('queued','downloading')").get() as any;
  if (Number(imports?.n || 0) > 0) blockers.push('an active recording import');
  const runs = db.query("SELECT COUNT(*) AS n FROM workflow_runs WHERE status IN ('queued','running')").get() as any;
  if (Number(runs?.n || 0) > 0) blockers.push('an active workflow');
  const stream = getStreamStatus();
  if (stream.active && !stream.active.endedAt) blockers.push('a live stream or recording');
  return blockers;
});
startAutoUpdater();

console.log(`[MODUS] API + studio server listening on http://${HOST}:${server.port}`);
console.log(`[MODUS] Local address: ${LOCAL_URL}`);
if (!isLoopbackBind(HOST)) {
  for (const u of lanUrls()) console.log(`[MODUS] Network address: ${u}${ACCESS_KEY ? ' (access key required)' : ' (NO ACCESS KEY)'}`);
  if (!ACCESS_KEY) console.log('[MODUS] WARNING: MODUS is reachable from your network without an access key. Set MODUS_ACCESS_KEY in .env to protect it.');
} else if (ACCESS_KEY) {
  console.log('[MODUS] Remote access key is set; loopback requests on this computer stay keyless.');
}
console.log(`[MODUS] Device media detection: ${getDeviceMediaStatus().supported ? 'Windows media sessions (SMTC) enabled' : (getDeviceMediaStatus().error || 'not available')}`);
console.log(`[MODUS] MODUS Broadcast Studio: ${getStreamStatus().info.ready ? 'RTMP live encoder ready' : (getStreamStatus().info.error || 'analysis')}`);
console.log(`[MODUS] Data directory: ${DATA_DIR}`);
console.log(`[MODUS] FFmpeg: ${Bun.which('ffmpeg') || 'fallback'}`);
