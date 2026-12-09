import type { IncomingMessage, ServerResponse } from 'node:http';
import type express from 'express';
import { createApp } from '../server/app.js';
import { openDatabase, type DbClient } from '../server/db/connection.js';
import { runMigrations } from '../server/db/migrate.js';
import { seedDemoData } from '../server/db/seed.js';

let cachedDb: DbClient | null = null;
let appPromise: Promise<express.Express> | null = null;

async function initializeApp(): Promise<express.Express> {
  const db = cachedDb ?? openDatabase();
  cachedDb = db;

  await runMigrations(db);

  // Seed simulated demo data automatically once on a fresh cloud database.
  const userCount = await db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users');
  if (!userCount || userCount.cnt === 0) {
    await seedDemoData(db);
  }

  return createApp(db, { serveStaticClient: false });
}

function getApp(): Promise<express.Express> {
  if (!appPromise) {
    appPromise = initializeApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getApp();
  app(req as express.Request, res as express.Response);
}
