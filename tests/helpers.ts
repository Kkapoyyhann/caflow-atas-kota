import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../server/db/connection.js';
import { runMigrations } from '../server/db/migrate.js';
import { seedDemoData } from '../server/db/seed.js';
import { createApp } from '../server/app.js';

export interface TempDbContext {
  dir: string;
  dbPath: string;
  db: DatabaseSync;
  cleanup: () => void;
}

export function createTempDb(options: { seed?: boolean } = { seed: true }): TempDbContext {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caflow-test-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const db = openDatabase(dbPath);
  runMigrations(db);
  if (options.seed !== false) {
    seedDemoData(db);
  }

  return {
    dir,
    dbPath,
    db,
    cleanup: () => {
      try {
        db.close();
      } catch {
        // Already closed
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function startTestServer(db: DatabaseSync): Promise<{
  baseUrl: string;
  server: http.Server;
  close: () => Promise<void>;
}> {
  const app = createApp(db, { staticClientDir: '__nonexistent__' });
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    server,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections?.();
      }),
  };
}
