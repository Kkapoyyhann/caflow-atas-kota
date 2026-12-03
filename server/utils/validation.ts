import { AppError } from './errors.js';

const WIB_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WIB_MONTH_RE = /^\d{4}-\d{2}$/;

/**
 * Parses a required positive integer route parameter.
 */
export function parsePositiveIntParam(raw: string, label: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, `Parameter ${label} tidak valid.`, 'INVALID_PARAM');
  }
  return num;
}

/**
 * Parses an optional positive integer query parameter, rejecting NaN, decimals, and non-positive values.
 */
export function parseOptionalPositiveIntQuery(raw: unknown, label: string): number | undefined {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new AppError(400, `Parameter query ${label} tidak valid.`, 'INVALID_PARAM');
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, `Parameter query ${label} harus berupa bilangan bulat positif.`, 'INVALID_PARAM');
  }
  return num;
}

/**
 * Validates an optional YYYY-MM-DD WIB date query parameter before SQL/header usage.
 */
export function parseWibDateQuery(raw: unknown, fallback: string): string {
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }
  if (typeof raw !== 'string' || !WIB_DATE_RE.test(raw)) {
    throw new AppError(400, 'Format tanggal harus YYYY-MM-DD.', 'INVALID_DATE');
  }
  return raw;
}

/**
 * Validates an optional YYYY-MM WIB month query parameter before SQL/header usage.
 */
export function parseWibMonthQuery(raw: unknown, fallback: string): string {
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }
  if (typeof raw !== 'string' || !WIB_MONTH_RE.test(raw)) {
    throw new AppError(400, 'Format bulan harus YYYY-MM.', 'INVALID_MONTH');
  }
  return raw;
}
