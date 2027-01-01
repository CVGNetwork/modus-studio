import { Database } from 'bun:sqlite';
import { mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dir, '..');
export const DATA_DIR = process.env.MODUS_DATA_DIR ? resolve(process.env.MODUS_DATA_DIR) : join(ROOT, 'data');
export const UPLOAD_DIR = join(DATA_DIR, 'uploads');
export const OUTPUT_DIR = join(DATA_DIR, 'outputs');
export const THUMB_DIR = join(DATA_DIR, 'thumbs');
export const TMP_DIR = join(DATA_DIR, 'tmp');
export const PARTS_DIR = join(TMP_DIR, 'uploads');
export const IMPORTS_DIR = join(TMP_DIR, 'imports');
export const BACKUP_DIR = join(DATA_DIR, 'backups');
export const SEED_DIR = join(ROOT, 'seed');

for (const dir of [DATA_DIR, UPLOAD_DIR, OUTPUT_DIR, THUMB_DIR, TMP_DIR, PARTS_DIR, IMPORTS_DIR, BACKUP_DIR]) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export const db = new Database(join(DATA_DIR, 'modus.db'), { create: true });
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

export const now = () => new Date().toISOString();
export const uid = (prefix = '') => `${prefix}${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
export const json = (value: unknown) => JSON.stringify(value ?? null);
export const parseJson = <T = any>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  title TEXT DEFAULT '',
  color TEXT DEFAULT '#ff2333',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'production',
  status TEXT NOT NULL DEFAULT 'draft',
  accent TEXT DEFAULT '#ff2333',
  owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  cover_asset_id TEXT,
  meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL DEFAULT 'edit',
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS project_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT,
  note TEXT DEFAULT '',
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  mime TEXT DEFAULT 'application/octet-stream',
  ext TEXT DEFAULT '',
  size INTEGER DEFAULT 0,
  path TEXT NOT NULL,
  thumb_path TEXT,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  tags TEXT DEFAULT '[]',
  source TEXT DEFAULT 'upload',
  meta TEXT DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS asset_versions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  path TEXT NOT NULL,
  note TEXT DEFAULT '',
  user_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS core_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  progress REAL NOT NULL DEFAULT 0,
  input TEXT DEFAULT '{}',
  output TEXT DEFAULT '{}',
  error TEXT,
  asset_id TEXT,
  project_id TEXT,
  user_id TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  nodes TEXT DEFAULT '[]',
  edges TEXT DEFAULT '[]',
  owner_id TEXT,
  is_template INTEGER DEFAULT 0,
  last_run TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued',
  log TEXT DEFAULT '[]',
  user_id TEXT,
  started_at TEXT,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  asset_id TEXT NOT NULL,
  title TEXT NOT NULL,
  start REAL NOT NULL,
  end REAL NOT NULL,
  score REAL DEFAULT 0,
  tags TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  profile TEXT DEFAULT 'universal',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  hashtags TEXT DEFAULT '[]',
  platforms TEXT DEFAULT '[]',
  asset_id TEXT,
  thumb_asset_id TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  scheduled_at TEXT,
  published_at TEXT,
  result TEXT DEFAULT '{}',
  user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS installed_models (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL,
  name TEXT NOT NULL,
  family TEXT DEFAULT '',
  path TEXT,
  size_bytes INTEGER DEFAULT 0,
  commercial_use TEXT DEFAULT 'check',
  notes TEXT DEFAULT '',
  installed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media_analysis (
  asset_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS social_accounts (
  platform TEXT PRIMARY KEY,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  account_id TEXT,
  account_name TEXT,
  scopes TEXT DEFAULT '',
  extra TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  origin TEXT,
  user_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS upload_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  mime TEXT DEFAULT 'application/octet-stream',
  ext TEXT DEFAULT '',
  kind TEXT DEFAULT 'other',
  project_id TEXT,
  folder_id TEXT,
  tags TEXT DEFAULT '[]',
  source TEXT DEFAULT 'upload',
  meta TEXT DEFAULT '{}',
  received INTEGER NOT NULL DEFAULT 0,
  tmp_path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS remote_imports (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  source_id TEXT,
  duration REAL,
  project_id TEXT,
  user_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  progress REAL NOT NULL DEFAULT 0,
  bytes INTEGER DEFAULT 0,
  total_bytes INTEGER DEFAULT 0,
  speed TEXT DEFAULT '',
  eta TEXT DEFAULT '',
  error TEXT,
  asset_id TEXT,
  tmp_dir TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bug_reports (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  message TEXT DEFAULT '',
  branch TEXT DEFAULT '',
  commit_sha TEXT DEFAULT '',
  pr_url TEXT DEFAULT '',
  patch_path TEXT DEFAULT '',
  checks TEXT DEFAULT '',
  user_id TEXT,
  app_version TEXT DEFAULT '',
  platform TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS clipper_game_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'game',
  description TEXT DEFAULT '',
  config TEXT DEFAULT '{}',
  builtin INTEGER DEFAULT 0,
  owner_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clipper_transcripts (
  asset_id TEXT PRIMARY KEY,
  language TEXT DEFAULT '',
  segments TEXT DEFAULT '[]',
  words TEXT DEFAULT '[]',
  engine TEXT DEFAULT '',
  fingerprint TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clipper_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  clip_id TEXT,
  asset_id TEXT,
  category TEXT DEFAULT '',
  verdict TEXT NOT NULL,
  reason TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clipper_performance (
  clip_id TEXT PRIMARY KEY,
  user_id TEXT,
  asset_id TEXT,
  category TEXT DEFAULT '',
  platform TEXT DEFAULT '',
  views REAL DEFAULT 0,
  likes REAL DEFAULT 0,
  comments REAL DEFAULT 0,
  shares REAL DEFAULT 0,
  avg_watch_pct REAL DEFAULT 0,
  followers_gained REAL DEFAULT 0,
  updated_at TEXT NOT NULL
);
`);

// Newer Auto Clipper fields on the existing clips table. CREATE TABLE IF NOT EXISTS does not
// alter old databases, so add each missing column once at startup.
const clipColumns = new Set((db.query('PRAGMA table_info(clips)').all() as { name: string }[]).map((c) => c.name));
const clipAdditions: [string, string][] = [
  ['classification', "TEXT DEFAULT ''"],
  ['category', "TEXT DEFAULT ''"],
  ['summary', "TEXT DEFAULT ''"],
  ['quote', "TEXT DEFAULT ''"],
  ['dimensions', "TEXT DEFAULT '{}'"],
  ['reasons', "TEXT DEFAULT '[]'"],
  ['evidence', "TEXT DEFAULT '[]'"],
  ['suggestions', "TEXT DEFAULT '{}'"],
  ['source', "TEXT DEFAULT ''"],
  ['favorite', 'INTEGER DEFAULT 0'],
  ['exported_asset_id', 'TEXT'],
  ['export_status', "TEXT DEFAULT 'none'"],
];
for (const [name, def] of clipAdditions) {
  if (!clipColumns.has(name)) db.exec(`ALTER TABLE clips ADD COLUMN ${name} ${def}`);
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.query('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | null;
  return row?.value ?? fallback;
}

export function setSetting(key: string, value: string) {
  db.query('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
export function deleteSetting(key: string) {
  db.query('DELETE FROM settings WHERE key = ?').run(key);
}

export function allSettings(): Record<string, string> {
  const rows = db.query('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value ?? '']));
}

export function logActivity(userId: string | null, action: string, detail = '', ip = '') {
  db.query('INSERT INTO activity (id, user_id, action, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    uid('act_'),
    userId,
    action,
    detail.slice(0, 500),
    ip,
    now(),
  );
}

export function assetRow(id: string): any | null {
  return db.query('SELECT * FROM assets WHERE id = ?').get(id) ?? null;
}

export function hydrateAsset(row: any) {
  if (!row) return null;
  const { path, thumb_path, ...rest } = row;
  return {
    ...rest,
    tags: parseJson(rest.tags, []),
    meta: parseJson(rest.meta, {}),
    fileUrl: `/api/assets/${rest.id}/file`,
    thumbUrl: `/api/assets/${rest.id}/thumb?v=${rest.updated_at || rest.version}`,
    hasThumb: Boolean(thumb_path),
  };
}

export function projectRow(id: string): any | null {
  return db.query('SELECT * FROM projects WHERE id = ?').get(id) ?? null;
}

export function canSeeProject(user: any, projectId: string | null | undefined): boolean {
  if (!projectId) return true;
  if (['owner', 'admin'].includes(user.role)) return true;
  const p = projectRow(projectId);
  if (!p) return false;
  if (p.owner_id === user.id) return true;
  const member = db.query('SELECT 1 AS ok FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, user.id);
  return Boolean(member);
}

export function canEditProject(user: any, projectId: string | null | undefined): boolean {
  if (user.role === 'viewer') return false;
  if (!projectId) return true;
  if (['owner', 'admin'].includes(user.role)) return true;
  const p = projectRow(projectId);
  if (p && p.owner_id === user.id) return true;
  const m = db.query('SELECT permission FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, user.id) as { permission: string } | null;
  return m ? ['edit', 'manage'].includes(m.permission) : false;
}
