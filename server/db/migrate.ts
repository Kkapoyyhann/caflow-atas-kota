import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase, runImmediateTransaction, type DbClient } from './connection.js';
import { BUNDLED_MIGRATIONS } from './migrations/index.js';

export async function runMigrations(db: DbClient): Promise<string[]> {
  await db.execMultiple(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = await db.all<{ version: string }>(
    'SELECT version FROM schema_migrations ORDER BY version ASC',
  );
  const appliedSet = new Set(appliedRows.map((row) => row.version));

  const newlyApplied: string[] = [];

  for (const migration of BUNDLED_MIGRATIONS) {
    if (appliedSet.has(migration.version)) {
      continue;
    }
    await runImmediateTransaction(db, async (tx) => {
      await tx.execMultiple(migration.sql);
      await tx.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        migration.version,
        new Date().toISOString(),
      );
    });
    newlyApplied.push(migration.version);
  }

  return newlyApplied;
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  void (async () => {
    const db = openDatabase();
    try {
      const applied = await runMigrations(db);
      if (applied.length === 0) {
        console.log('Semua migrasi sudah diterapkan (tidak ada migrasi baru).');
      } else {
        console.log(`Migrasi berhasil diterapkan: ${applied.join(', ')}`);
      }
    } finally {
      db.close();
    }
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
