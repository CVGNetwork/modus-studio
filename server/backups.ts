import { existsSync, mkdirSync, cpSync, readdirSync, statSync, writeFileSync, rmSync, readFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { db, now, uid, DATA_DIR, UPLOAD_DIR, THUMB_DIR, BACKUP_DIR, logActivity } from './db';

function dirSize(path: string): number {
  if (!existsSync(path)) return 0;
  let total = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const p = join(path, entry.name);
    if (entry.isDirectory()) total += dirSize(p);
    else {
      try { total += statSync(p).size; } catch {}
    }
  }
  return total;
}

export function listBackups() {
  if (!existsSync(BACKUP_DIR)) return [];
  const out: any[] = [];
  for (const name of readdirSync(BACKUP_DIR)) {
    const dir = join(BACKUP_DIR, name);
    const manifestPath = join(dir, 'manifest.json');
    if (existsSync(manifestPath)) {
      try {
        const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
        out.push({ ...m, id: name, dir, exists: true });
      } catch {}
    }
  }
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function createBackup(note = '', userId: string | null = null): any {
  const id = `backup_${new Date().toISOString().replace(/[:.]/g, '-')}_${uid().slice(-4)}`;
  const dir = join(BACKUP_DIR, id);
  mkdirSync(dir, { recursive: true });
  const dbFile = join(dir, 'modus.db');
  const escaped = dbFile.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
  cpSync(UPLOAD_DIR, join(dir, 'uploads'), { recursive: true });
  if (existsSync(THUMB_DIR)) cpSync(THUMB_DIR, join(dir, 'thumbs'), { recursive: true });
  const manifest = {
    id,
    label: note || `Manual backup ${new Date().toLocaleString()}`,
    createdAt: now(),
    note,
    createdBy: userId,
    dataDir: DATA_DIR,
    sizeBytes: dirSize(dir),
    counts: {
      users: (db.query('SELECT COUNT(*) AS n FROM users').get() as any).n,
      projects: (db.query('SELECT COUNT(*) AS n FROM projects').get() as any).n,
      assets: (db.query('SELECT COUNT(*) AS n FROM assets').get() as any).n,
    },
    includes: ['SQLite database snapshot (VACUUM INTO)', 'All library uploads', 'Thumbnail cache'],
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  logActivity(userId, 'backup.create', `Created backup ${id} (${manifest.counts.assets} assets).`);
  return manifest;
}

export function restoreBackup(id: string, userId: string | null = null): any {
  if (!/^backup_[A-Za-z0-9_.-]+$/.test(id)) throw new Error('Invalid backup id.');
  const dir = join(BACKUP_DIR, id);
  const backupDb = join(dir, 'modus.db');
  if (!existsSync(backupDb)) throw new Error('Backup database snapshot is missing.');
  // Safety snapshot before recovery.
  const safety = createBackup(`Automatic safety backup before restoring ${id}`, userId);
  const escaped = backupDb.replace(/'/g, "''");
  // Keep live login sessions so the owner who runs the restore stays signed in.
  const tables = (db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name).filter((n) => n !== 'sessions');
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`ATTACH DATABASE '${escaped}' AS restore_src;`);
    db.exec('BEGIN IMMEDIATE;');
    for (const table of tables) {
      const exists = db.query("SELECT name FROM restore_src.sqlite_master WHERE type='table' AND name = ?").get(table);
      if (!exists) continue;
      db.exec(`DELETE FROM main."${table}";`);
      db.exec(`INSERT INTO main."${table}" SELECT * FROM restore_src."${table}";`);
    }
    db.exec('COMMIT;');
    db.exec('DETACH DATABASE restore_src;');
  } catch (e) {
    try { db.exec('ROLLBACK;'); } catch {}
    try { db.exec('DETACH DATABASE restore_src;'); } catch {}
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
  // Restore uploaded files and thumbnails.
  if (existsSync(join(dir, 'uploads'))) cpSync(join(dir, 'uploads'), UPLOAD_DIR, { recursive: true, force: true });
  if (existsSync(join(dir, 'thumbs'))) cpSync(join(dir, 'thumbs'), THUMB_DIR, { recursive: true, force: true });
  // Asset paths in the backup point at this DATA_DIR. If the app moved, repair them to the current uploads folder.
  const rows = db.query('SELECT id, ext, path, thumb_path FROM assets').all() as any[];
  for (const r of rows) {
    const file = `${r.id}.${r.ext}`;
    const candidate = join(UPLOAD_DIR, file);
    if (!existsSync(r.path) && existsSync(candidate)) db.query('UPDATE assets SET path = ? WHERE id = ?').run(candidate, r.id);
  }
  logActivity(userId, 'backup.restore', `Restored workspace from ${id}. Safety backup: ${safety.id}`);
  return { restored: id, safetyBackupId: safety.id };
}

export function deleteBackup(id: string, userId: string | null = null) {
  if (!/^backup_[A-Za-z0-9_.-]+$/.test(id)) throw new Error('Invalid backup id.');
  const dir = join(BACKUP_DIR, id);
  if (!existsSync(dir)) throw new Error('Backup not found.');
  rmSync(dir, { recursive: true, force: true });
  logActivity(userId, 'backup.delete', `Deleted backup ${id}.`);
}
