import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDatabase, type DbClient } from '../server/db/connection.js';
import { runMigrations } from '../server/db/migrate.js';
import { seedDemoData } from '../server/db/seed.js';
import { createApp, type CreateAppOptions } from '../server/app.js';

export interface TempDbContext {
  dir: string;
  dbPath: string;
  db: DbClient;
  cleanup: () => void;
}

export async function createTempDb(
  options: { seed?: boolean } = { seed: true },
): Promise<TempDbContext> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caflow-test-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const db = openDatabase(dbPath);
  await runMigrations(db);
  if (options.seed !== false) {
    await seedDemoData(db);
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
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // On Windows, libSQL native handles may release slightly after close().
      }
    },
  };
}

export async function startTestServer(
  db: DbClient,
  options: Omit<CreateAppOptions, 'staticClientDir'> = {},
): Promise<{
  baseUrl: string;
  server: http.Server;
  close: () => Promise<void>;
}> {
  const app = createApp(db, { staticClientDir: '__nonexistent__', ...options });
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

export interface AuthenticatedHttpClient {
  cookieHeader: string;
  setCookieRaw: string;
  fetch: (pathname: string, init?: RequestInit) => Promise<Response>;
  postJson: (pathname: string, body?: unknown) => Promise<{ status: number; data: Record<string, unknown> }>;
  patchJson: (pathname: string, body?: unknown) => Promise<{ status: number; data: Record<string, unknown> }>;
}

/**
 * Logs in via POST /api/auth/login and returns a cookie-authenticated HTTP helper.
 */
export async function createAuthenticatedClient(
  baseUrl: string,
  username: string,
  password: string,
): Promise<AuthenticatedHttpClient> {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (loginRes.status !== 200) {
    throw new Error(`Test login failed for ${username} with status ${loginRes.status}`);
  }

  const setCookieRaw = loginRes.headers.get('set-cookie') ?? '';
  const cookieHeader = setCookieRaw.split(';')[0] ?? '';

  const authedFetch = (pathname: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (cookieHeader) {
      headers.set('Cookie', cookieHeader);
    }
    return fetch(`${baseUrl}${pathname}`, { ...init, headers });
  };

  const sendJson = async (method: 'POST' | 'PATCH', pathname: string, body?: unknown) => {
    const res = await authedFetch(pathname, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json()) as Record<string, unknown>;
    return { status: res.status, data };
  };

  return {
    cookieHeader,
    setCookieRaw,
    fetch: authedFetch,
    postJson: (pathname, body) => sendJson('POST', pathname, body),
    patchJson: (pathname, body) => sendJson('PATCH', pathname, body),
  };
}
