import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data/caflow.sqlite');

export function resolveDbPath(customPath?: string): string {
  const configured = customPath ?? process.env.CAFLOW_DB_PATH ?? DEFAULT_DB_PATH;
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

export function openDatabase(customPath?: string): DatabaseSync {
  const dbPath = resolveDbPath(customPath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

/**
 * Runs a callback inside an atomic SQLite IMMEDIATE transaction.
 * BEGIN IMMEDIATE acquires a write lock up front so concurrent stock transfers
 * or checkouts cannot read stale balances and oversell inventory.
 */
export function runImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error if transaction already ended.
    }
    throw error;
  }
}
