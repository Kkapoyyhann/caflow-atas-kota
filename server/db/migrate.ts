import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, runImmediateTransaction } from './connection.js';

export function getMigrationsDir(): string {
  return path.resolve(import.meta.dirname, 'migrations');
}

export function runMigrations(db: DatabaseSync, migrationsDir = getMigrationsDir()): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: string }>;
  const appliedSet = new Set(appliedRows.map((row) => row.version));

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const newlyApplied: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    runImmediateTransaction(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        file,
        new Date().toISOString(),
      );
    });
    newlyApplied.push(file);
  }

  return newlyApplied;
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const db = openDatabase();
  try {
    const applied = runMigrations(db);
    if (applied.length === 0) {
      console.log('Semua migrasi sudah diterapkan (tidak ada migrasi baru).');
    } else {
      console.log(`Migrasi berhasil diterapkan: ${applied.join(', ')}`);
    }
  } finally {
    db.close();
  }
}
