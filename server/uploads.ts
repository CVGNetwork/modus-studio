import { closeSync, existsSync, ftruncateSync, openSync, statSync, statfsSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { join, extname } from 'node:path';
import { db, now, uid, json, parseJson, canEditProject, PARTS_DIR, DATA_DIR } from './db';
import { createAssetFromPath, mimeFromExt } from './storage';
import { kindFromMime } from './media';

// Resumable chunked uploads for very large recordings (1-3 hours, up to MODUS_MAX_UPLOAD_GB, default 25 GB).
// Each PUT carries one chunk (32 MB by default). The browser can retry a chunk or resume from any offset.
export const CHUNK_SIZE = 32 * 1024 * 1024;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const RESERVED_FREE_BYTES = 512 * 1024 * 1024;
const ALLOWED_KINDS = ['video', 'audio', 'image', 'gif', 'subtitle', 'model', 'other'];

export class UploadError extends Error {
  status: number;
  extra?: Record<string, any>;
  constructor(status: number, message: string, extra?: Record<string, any>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function diskFreeBytes(): number | null {
  try {
    const s: any = (statfsSync as any)(DATA_DIR);
    const blocks = Number(s?.bavail ?? s?.bfree ?? 0);
    const blockSize = Number(s?.bsize ?? 0);
    const free = blocks * blockSize;
    return Number.isFinite(free) && free > 0 ? free : null;
  } catch {
    return null;
  }
}

function formatGb(bytes: number): string {
  return (bytes / (1024 * 1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 * 1024 ? 0 : 1);
}

function loadSession(id: string, user: any): any {
  const row = db.query('SELECT * FROM upload_sessions WHERE id = ?').get(id) as any;
  if (!row) throw new UploadError(404, 'This upload session was not found. It may have expired. Start the upload again.');
  if (row.user_id !== user?.id && !['owner', 'admin'].includes(user?.role)) throw new UploadError(403, 'You cannot change another user’s upload.');
  return row;
}

export function hydrateUpload(row: any) {
  if (!row) return null;
  return { id: row.id, name: row.name, size: row.size, received: row.received, chunkSize: CHUNK_SIZE, created_at: row.created_at, updated_at: row.updated_at };
}

export function cleanupStaleUploads() {
  const cutoff = new Date(Date.now() - SESSION_TTL_MS).toISOString();
  const rows = db.query('SELECT id, tmp_path FROM upload_sessions WHERE updated_at < ?').all(cutoff) as any[];
  for (const r of rows) {
    try { if (r.tmp_path && existsSync(r.tmp_path)) unlinkSync(r.tmp_path); } catch { /* ignore */ }
  }
  if (rows.length) db.query('DELETE FROM upload_sessions WHERE updated_at < ?').run(cutoff);
  return rows.length;
}

export function initUpload(user: any, body: any, maxUploadBytes: number, maxUploadGb: number) {
  const name = String(body?.name || 'upload.bin').replace(/[\\/\r\n]/g, '_').trim().slice(0, 200) || 'upload.bin';
  const size = Math.floor(Number(body?.size));
  if (!Number.isFinite(size) || size <= 0) throw new UploadError(400, 'The file is empty or its size is missing.');
  if (size > maxUploadBytes) {
    throw new UploadError(413, `This file is ${formatGb(size)} GB. The upload limit is ${maxUploadGb} GB. Raise MODUS_MAX_UPLOAD_GB in .env, restart MODUS, then upload again.`);
  }
  const free = diskFreeBytes();
  if (free !== null && size + RESERVED_FREE_BYTES > free) {
    throw new UploadError(507, `Not enough free disk space for this ${formatGb(size)} GB file. Free at least ${formatGb(size + RESERVED_FREE_BYTES)} GB on the data drive, then try again.`);
  }
  const projectId = body?.projectId ? String(body.projectId) : null;
  if (projectId && !canEditProject(user, projectId)) throw new UploadError(403, 'You cannot add assets to that project.');
  const folderId = body?.folderId ? String(body.folderId) : null;
  if (folderId && !db.query('SELECT 1 AS ok FROM folders WHERE id = ?').get(folderId)) throw new UploadError(404, 'The selected folder was not found.');
  const rawExt = extname(name).slice(1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const ext = rawExt.slice(0, 12);
  const mimeHeader = String(body?.mime || '').split(';')[0].trim().toLowerCase();
  const mime = mimeHeader && mimeHeader !== 'application/octet-stream' ? mimeHeader : mimeFromExt(ext);
  let kind = kindFromMime(mime, name);
  if (['glb', 'gltf', 'obj', 'blend', 'fbx', 'usdz'].includes(ext)) kind = 'model';
  if (['json', 'md', 'txt', 'pdf', 'csv'].includes(ext)) kind = 'other';
  if (ALLOWED_KINDS.includes(String(body?.kind || ''))) kind = String(body.kind);
  let tags: string[] = [];
  if (Array.isArray(body?.tags)) tags = body.tags.map((t: any) => String(t).slice(0, 40)).filter(Boolean).slice(0, 30);
  const meta = body?.meta && typeof body.meta === 'object' && !Array.isArray(body.meta) ? body.meta : {};
  const source = String(body?.source || 'upload').slice(0, 60) || 'upload';
  const id = uid('up_');
  const tmpPath = join(PARTS_DIR, `${id}.part`);
  const ts = now();
  try { writeFileSync(tmpPath, new Uint8Array(0)); } catch (e: any) { throw new UploadError(500, `Could not create the temporary upload file: ${e?.message || e}`); }
  db.query(`INSERT INTO upload_sessions (id, user_id, name, size, mime, ext, kind, project_id, folder_id, tags, source, meta, received, tmp_path, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`).run(
    id, user?.id || null, name, size, mime, ext, kind, projectId, folderId, json(tags), source, json(meta), tmpPath, ts, ts,
  );
  return { upload: hydrateUpload(db.query('SELECT * FROM upload_sessions WHERE id = ?').get(id)) };
}

export function getUpload(user: any, id: string) {
  return { upload: hydrateUpload(loadSession(id, user)) };
}

export async function appendChunk(user: any, id: string, offsetRaw: any, req: Request, maxUploadBytes: number) {
  const row = loadSession(id, user);
  if (row.size > maxUploadBytes) throw new UploadError(413, `This upload is larger than the current limit. Raise MODUS_MAX_UPLOAD_GB in .env, restart MODUS, then start the upload again.`);
  const offset = Math.floor(Number(offsetRaw));
  if (!Number.isFinite(offset) || offset < 0) throw new UploadError(400, 'A valid chunk offset is required.');
  if (offset !== row.received) {
    throw new UploadError(409, 'The chunk offset does not match the bytes the server has. Continue from the reported offset.', { received: row.received, size: row.size });
  }
  const declared = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > 0 && offset + declared > row.size) throw new UploadError(413, 'This chunk goes past the declared file size.');
  if (!existsSync(row.tmp_path)) throw new UploadError(409, 'The temporary upload file is missing on the server. Start the upload again.', { received: 0, restart: true });
  const fd = openSync(row.tmp_path, 'r+');
  let pos = offset;
  let added = 0;
  try {
    const reader = req.body?.getReader();
    if (reader) {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || !value.byteLength) continue;
        if (pos + value.byteLength > row.size || pos + value.byteLength > maxUploadBytes) {
          try { await reader.cancel(); } catch { /* ignore */ }
          throw new UploadError(413, 'This chunk goes past the declared file size.');
        }
        let written = 0;
        while (written < value.byteLength) {
          const n = writeSync(fd, value, written, value.byteLength - written, pos + written);
          if (n <= 0) throw new UploadError(500, 'The server could not write the chunk to disk.');
          written += n;
        }
        pos += written;
        added += written;
      }
    }
    // Drop any bytes that may remain from an interrupted earlier write at this offset.
    ftruncateSync(fd, pos);
  } catch (e) {
    // Roll back a partial chunk so the client can safely retry the same offset.
    try { ftruncateSync(fd, offset); } catch { /* ignore */ }
    try { closeSync(fd); } catch { /* ignore */ }
    throw e;
  }
  closeSync(fd);
  if (!added) throw new UploadError(400, 'The chunk was empty.');
  const received = offset + added;
  db.query('UPDATE upload_sessions SET received = ?, updated_at = ? WHERE id = ?').run(received, now(), id);
  return { upload: { id, received, size: row.size, chunkSize: CHUNK_SIZE } };
}

export async function completeUpload(user: any, id: string, maxUploadBytes: number) {
  const row = loadSession(id, user);
  if (row.size > maxUploadBytes) throw new UploadError(413, 'This upload is larger than the current limit. Raise MODUS_MAX_UPLOAD_GB in .env and restart MODUS.');
  if (row.received !== row.size) {
    throw new UploadError(409, `The upload is not complete yet (${row.received} of ${row.size} bytes). Send the remaining chunks, then finish again.`, { received: row.received, size: row.size });
  }
  let actual = 0;
  try { actual = existsSync(row.tmp_path) ? statSync(row.tmp_path).size : 0; } catch { actual = 0; }
  if (!actual) throw new UploadError(409, 'The uploaded file is missing on the server. Start the upload again.', { received: 0, restart: true });
  if (actual !== row.size) {
    const received = Math.min(actual, row.size);
    db.query('UPDATE upload_sessions SET received = ?, updated_at = ? WHERE id = ?').run(received, now(), id);
    throw new UploadError(409, 'The file on disk does not match the declared size. Continue uploading from the reported offset.', { received, size: row.size });
  }
  const asset = await createAssetFromPath(row.tmp_path, {
    name: row.name, kind: row.kind, mime: row.mime, ext: row.ext, folderId: row.folder_id, projectId: row.project_id,
    ownerId: user?.id || row.user_id || null, tags: parseJson<string[]>(row.tags, []), source: row.source, meta: parseJson(row.meta, {}), move: true,
  });
  try { if (existsSync(row.tmp_path)) unlinkSync(row.tmp_path); } catch { /* ignore */ }
  db.query('DELETE FROM upload_sessions WHERE id = ?').run(id);
  return { asset, bytes: actual };
}

export function cancelUpload(user: any, id: string) {
  const row = loadSession(id, user);
  try { if (row.tmp_path && existsSync(row.tmp_path)) unlinkSync(row.tmp_path); } catch { /* ignore */ }
  db.query('DELETE FROM upload_sessions WHERE id = ?').run(id);
  return { ok: true };
}
