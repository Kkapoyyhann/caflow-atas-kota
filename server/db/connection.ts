import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createClient,
  type Client,
  type InValue,
  type ResultSet,
  type Transaction,
} from '@libsql/client';

export const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data/caflow.sqlite');

export type SqlValue = InValue;

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface DbExecutor {
  get<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]>;
  run(sql: string, ...args: SqlValue[]): Promise<RunResult>;
  execMultiple(sql: string): Promise<void>;
}

export interface DbClient extends DbExecutor {
  readonly isRemote: boolean;
  readonly rawClient: Client;
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): void;
}

function rowToObject<T>(result: ResultSet, rowIndex: number): T {
  const row = result.rows[rowIndex];
  const obj: Record<string, unknown> = {};
  for (let i = 0; i < result.columns.length; i += 1) {
    const col = result.columns[i];
    const val = row[i];
    obj[col] = typeof val === 'bigint' ? Number(val) : val;
  }
  return obj as T;
}

function wrapExecutor(target: Pick<Client, 'execute' | 'executeMultiple'> | Transaction): DbExecutor {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined> {
      const rs = await target.execute({ sql, args });
      if (rs.rows.length === 0) return undefined;
      return rowToObject<T>(rs, 0);
    },
    async all<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]> {
      const rs = await target.execute({ sql, args });
      const rows: T[] = [];
      for (let i = 0; i < rs.rows.length; i += 1) {
        rows.push(rowToObject<T>(rs, i));
      }
      return rows;
    },
    async run(sql: string, ...args: SqlValue[]): Promise<RunResult> {
      const rs = await target.execute({ sql, args });
      return {
        changes: rs.rowsAffected,
        lastInsertRowid:
          rs.lastInsertRowid !== undefined ? Number(rs.lastInsertRowid) : 0,
      };
    },
    async execMultiple(sql: string): Promise<void> {
      await target.executeMultiple(sql);
    },
  };
}

function isBusyError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toUpperCase();
  return msg.includes('SQLITE_BUSY') || msg.includes('DATABASE IS LOCKED');
}

export function resolveDbPath(customPath?: string): string {
  const configured = customPath ?? process.env.CAFLOW_DB_PATH ?? DEFAULT_DB_PATH;
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

/**
 * Opens either a local SQLite file (default for local dev & isolated tests)
 * or a remote Turso libSQL database when TURSO_DATABASE_URL is configured
 * and no custom local path is explicitly passed.
 */
export function openDatabase(customPath?: string): DbClient {
  const remoteUrl = customPath ? undefined : process.env.TURSO_DATABASE_URL?.trim();
  const isRemote = Boolean(remoteUrl);

  let url: string;
  let authToken: string | undefined;

  if (remoteUrl) {
    url = remoteUrl;
    authToken = process.env.TURSO_AUTH_TOKEN?.trim();
  } else {
    const dbPath = resolveDbPath(customPath);
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    url = pathToFileURL(dbPath).href;
  }

  const client = createClient({
    url,
    ...(authToken ? { authToken } : {}),
    intMode: 'number',
  });

  let pragmasInitialized = isRemote;
  let pragmaPromise: Promise<void> | null = null;

  async function ensurePragmas(): Promise<void> {
    if (pragmasInitialized) return;
    if (!pragmaPromise) {
      pragmaPromise = (async () => {
        await client.execute('PRAGMA journal_mode = WAL;');
        await client.execute('PRAGMA foreign_keys = ON;');
        await client.execute('PRAGMA busy_timeout = 5000;');
        pragmasInitialized = true;
      })();
    }
    await pragmaPromise;
  }

  const base = wrapExecutor(client);
  let localWriteQueue: Promise<unknown> = Promise.resolve();

  const dbClient: DbClient = {
    isRemote,
    rawClient: client,
    async get<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T | undefined> {
      await ensurePragmas();
      return base.get<T>(sql, ...args);
    },
    async all<T = Record<string, unknown>>(sql: string, ...args: SqlValue[]): Promise<T[]> {
      await ensurePragmas();
      return base.all<T>(sql, ...args);
    },
    async run(sql: string, ...args: SqlValue[]): Promise<RunResult> {
      await ensurePragmas();
      return base.run(sql, ...args);
    },
    async execMultiple(sql: string): Promise<void> {
      await ensurePragmas();
      await base.execMultiple(sql);
    },
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      await ensurePragmas();

      const executeWithRetry = async (): Promise<T> => {
        const maxAttempts = 8;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          let tx: Transaction | null = null;
          try {
            tx = await client.transaction('write');
            const result = await fn(wrapExecutor(tx));
            await tx.commit();
            return result;
          } catch (error) {
            if (tx && !tx.closed) {
              try {
                await tx.rollback();
              } catch {
                // Ignore rollback errors if transaction already ended.
              }
            }
            if (isBusyError(error) && attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 15 * attempt));
              continue;
            }
            throw error;
          }
        }
        throw new Error('Failed to acquire database write transaction.');
      };

      if (!isRemote) {
        // Serialize concurrent local SQLite write transactions cleanly in-process.
        const run = localWriteQueue.then(executeWithRetry, executeWithRetry);
        localWriteQueue = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      }

      return executeWithRetry();
    },
    close(): void {
      client.close();
    },
  };

  return dbClient;
}

/**
 * Runs an async callback inside an atomic SQLite/libSQL write transaction (BEGIN IMMEDIATE).
 * Acquires the write lock up front so concurrent stock transfers or checkouts cannot
 * read stale balances and oversell inventory.
 */
export async function runImmediateTransaction<T>(
  db: DbClient,
  fn: (tx: DbExecutor) => Promise<T>,
): Promise<T> {
  return db.transaction(fn);
}
