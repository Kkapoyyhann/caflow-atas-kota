import type { DbExecutor } from '../db/connection.js';
import { formatCompactWibDate } from './time.js';

const ALLOWED_TABLES = new Set(['stock_movements', 'shifts', 'orders', 'kitchen_tickets']);
const ALLOWED_COLUMNS = new Set(['reference_code', 'shift_code', 'receipt_number', 'ticket_number']);

/**
 * Generates a daily sequential human-readable reference code (e.g. TRF-20261128-0001).
 * Must be called inside a write transaction (BEGIN IMMEDIATE).
 */
export async function generateReferenceCode(
  db: DbExecutor,
  table: 'stock_movements' | 'shifts' | 'orders' | 'kitchen_tickets',
  column: 'reference_code' | 'shift_code' | 'receipt_number' | 'ticket_number',
  prefix: 'RCV' | 'TRF' | 'SHF' | 'ORD' | 'KTC',
  nowUtc: string,
): Promise<string> {
  if (!ALLOWED_TABLES.has(table) || !ALLOWED_COLUMNS.has(column)) {
    throw new Error('Invalid reference target');
  }
  const datePart = formatCompactWibDate(nowUtc);
  const likePrefix = `${prefix}-${datePart}-`;
  const row = await db.get<{ lastCode: string | null }>(
    `SELECT MAX(${column}) AS lastCode FROM ${table} WHERE ${column} LIKE ?`,
    `${likePrefix}%`,
  );

  let nextNumber = 1;
  if (row?.lastCode) {
    const suffix = Number(row.lastCode.slice(likePrefix.length));
    if (Number.isInteger(suffix) && suffix >= 1) {
      nextNumber = suffix + 1;
    }
  }

  return `${likePrefix}${String(nextNumber).padStart(4, '0')}`;
}
