import sharp from 'sharp';
import { existsSync, mkdirSync, copyFileSync, statSync, unlinkSync, renameSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { db, UPLOAD_DIR, now, uid, json, parseJson, assetRow, hydrateAsset } from './db';
import { makeThumb, kindFromMime, probeMedia } from './media';

export const MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', tiff: 'image/tiff',
  gif: 'image/gif', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo', m4v: 'video/mp4',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', opus: 'audio/opus',
  srt: 'text/plain', vtt: 'text/vtt', ass: 'text/plain', json: 'application/json', txt: 'text/plain', blend: 'application/octet-stream', glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'model/obj', vrm: 'model/gltf-binary', vrma: 'application/octet-stream', zip: 'application/zip',
  woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};

export function mimeFromExt(ext: string): string {
  return MIME_MAP[ext.toLowerCase().replace('.', '')] || 'application/octet-stream';
}

export type CreateAssetOpts = {
  name?: string;
  kind?: string;
  mime?: string;
  folderId?: string | null;
  projectId?: string | null;
  ownerId?: string | null;
  tags?: string[];
  source?: string;
  meta?: Record<string, any>;
  ext?: string;
  copy?: boolean;
  move?: boolean;
};

export async function createAssetFromPath(srcPath: string, opts: CreateAssetOpts = {}): Promise<any> {
  const id = uid('ast_');
  const ext = (opts.ext || extname(srcPath).slice(1) || 'bin').toLowerCase();
  const dest = join(UPLOAD_DIR, `${id}.${ext}`);
  // Generated outputs live in data/outputs; copy them into the asset store so every asset has one stable path.
  // When the source is already a finished upload temp file (same volume), move it to avoid duplicating huge files.
  let moved = false;
  if (opts.move) {
    try { renameSync(srcPath, dest); moved = true; } catch { copyFileSync(srcPath, dest); }
  } else {
    copyFileSync(srcPath, dest);
  }
  void moved;
  const mime = mimeFromExt(ext);
  const fileName = opts.name || basename(srcPath);
  const kind = opts.kind || kindFromMime(mime, fileName);
  const size = statSync(dest).size;
  const meta: Record<string, any> = { ...(opts.meta || {}) };
  try {
    if (kind === 'image' || kind === 'gif') {
      const m = await sharp(dest, { animated: false }).metadata();
      meta.width = m.width || 0;
      meta.height = m.height || 0;
      meta.format = m.format || ext;
    } else if (kind === 'video' || kind === 'audio') {
      const info = await probeMedia(dest);
      Object.assign(meta, info);
    }
  } catch {}
  const thumb = await makeThumb(dest, kind, id);
  const ts = now();
  db.query(`INSERT INTO assets (id, name, kind, mime, ext, size, path, thumb_path, folder_id, project_id, owner_id, tags, source, meta, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(
    id, fileName, kind, mime, ext, size, dest, thumb, opts.folderId ?? null, opts.projectId ?? null, opts.ownerId ?? null, json(opts.tags || []), opts.source || 'upload', json(meta), ts, ts,
  );
  db.query('INSERT INTO asset_versions (id, asset_id, version, path, note, user_id, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)').run(uid('ver_'), id, dest, 'Original version', opts.ownerId || null, ts);
  return hydrateAsset(assetRow(id));
}

export async function createAssetFromBuffer(buffer: Buffer, fileName: string, opts: CreateAssetOpts = {}): Promise<any> {
  const ext = extname(fileName).slice(1) || opts.ext || 'bin';
  const tmp = join(UPLOAD_DIR, `incoming_${uid()}.${ext}`);
  await Bun.write(tmp, buffer);
  try {
    const asset = await createAssetFromPath(tmp, { ...opts, name: opts.name || fileName, ext });
    return asset;
  } finally {
    try { unlinkSync(tmp); } catch {}
  }
}

export async function addAssetVersion(assetId: string, srcPath: string, note: string, userId: string | null): Promise<any> {
  const row = assetRow(assetId);
  if (!row) throw new Error('Asset not found');
  const nextVersion = (row.version || 1) + 1;
  const ext = extname(srcPath).slice(1).toLowerCase() || row.ext;
  const dest = join(UPLOAD_DIR, `${assetId}_v${nextVersion}.${ext}`);
  copyFileSync(srcPath, dest);
  const thumb = await makeThumb(dest, row.kind, assetId);
  const meta = parseJson<Record<string, any>>(row.meta, {});
  try {
    if (row.kind === 'image' || row.kind === 'gif') {
      const m = await sharp(dest, { animated: false }).metadata();
      meta.width = m.width || 0;
      meta.height = m.height || 0;
    } else if (row.kind === 'video' || row.kind === 'audio') Object.assign(meta, await probeMedia(dest));
  } catch {}
  const ts = now();
  db.query('UPDATE assets SET path = ?, thumb_path = ?, ext = ?, mime = ?, size = ?, meta = ?, version = ?, updated_at = ? WHERE id = ?').run(
    dest, thumb || row.thumb_path, ext, mimeFromExt(ext), statSync(dest).size, json(meta), nextVersion, ts, assetId,
  );
  db.query('INSERT INTO asset_versions (id, asset_id, version, path, note, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(uid('ver_'), assetId, nextVersion, dest, note || 'New version', userId, ts);
  return hydrateAsset(assetRow(assetId));
}

export async function restoreAssetVersion(assetId: string, versionId: string, userId: string | null): Promise<any> {
  const v = db.query('SELECT * FROM asset_versions WHERE id = ? AND asset_id = ?').get(versionId, assetId) as any;
  if (!v) throw new Error('Version not found');
  if (!existsSync(v.path)) throw new Error('The stored file for this version is missing.');
  return addAssetVersion(assetId, v.path, `Restored from v${v.version}`, userId);
}

export function deleteAsset(assetId: string) {
  const row = assetRow(assetId);
  if (!row) return;
  const versions = db.query('SELECT path FROM asset_versions WHERE asset_id = ?').all(assetId) as { path: string }[];
  const paths = new Set([row.path, row.thumb_path, ...versions.map((v) => v.path)].filter(Boolean));
  db.query('DELETE FROM assets WHERE id = ?').run(assetId);
  for (const p of paths) {
    try {
      if (p && existsSync(p)) unlinkSync(p);
    } catch {}
  }
}

export function duplicateAsset(assetId: string, userId: string | null): any {
  const row = assetRow(assetId);
  if (!row) throw new Error('Asset not found');
  const id = uid('ast_');
  const dest = join(UPLOAD_DIR, `${id}.${row.ext}`);
  copyFileSync(row.path, dest);
  let thumb = row.thumb_path;
  if (thumb && existsSync(thumb)) {
    const tdest = join(UPLOAD_DIR, '..', 'thumbs', `${id}${extname(thumb)}`);
    copyFileSync(thumb, tdest);
    thumb = tdest;
  }
  const ts = now();
  db.query(`INSERT INTO assets (id, name, kind, mime, ext, size, path, thumb_path, folder_id, project_id, owner_id, tags, source, meta, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(id, `${row.name.replace(/(\.[^.]+)?$/, '')} copy${row.ext ? '.' + row.ext : ''}`, row.kind, row.mime, row.ext, row.size, dest, thumb, row.folder_id, row.project_id, userId, row.tags, row.source, row.meta, ts, ts);
  db.query('INSERT INTO asset_versions (id, asset_id, version, path, note, user_id, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)').run(uid('ver_'), id, dest, 'Duplicated', userId, ts);
  return hydrateAsset(assetRow(id));
}
