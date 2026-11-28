import { AppError } from './errors.js';

// Asia/Jakarta (WIB) is permanently UTC+7 with no daylight saving time.
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getNowUtcIso(): string {
  return new Date().toISOString();
}

export function formatUtcToWibDate(isoUtc: string): string {
  const shifted = new Date(Date.parse(isoUtc) + WIB_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = pad2(shifted.getUTCMonth() + 1);
  const day = pad2(shifted.getUTCDate());
  return `${year}-${month}-${day}`;
}

export function formatCompactWibDate(isoUtc: string): string {
  return formatUtcToWibDate(isoUtc).replaceAll('-', '');
}

export function formatUtcToWibDateTime(isoUtc: string): string {
  const shifted = new Date(Date.parse(isoUtc) + WIB_OFFSET_MS);
  const day = pad2(shifted.getUTCDate());
  const month = pad2(shifted.getUTCMonth() + 1);
  const year = shifted.getUTCFullYear();
  const hours = pad2(shifted.getUTCHours());
  const minutes = pad2(shifted.getUTCMinutes());
  const seconds = pad2(shifted.getUTCSeconds());
  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds} WIB`;
}

export function getTodayWibDate(): string {
  return formatUtcToWibDate(getNowUtcIso());
}

export function getCurrentWibMonth(): string {
  return getTodayWibDate().slice(0, 7);
}

export function getWibDateRangeUtc(wibDate: string): { startUtc: string; endUtc: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wibDate)) {
    throw new AppError(
      400,
      'Format tanggal tidak valid. Gunakan format YYYY-MM-DD (WIB).',
      'INVALID_DATE',
      { date: 'Gunakan format YYYY-MM-DD.' },
    );
  }
  const [yearStr, monthStr, dayStr] = wibDate.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new AppError(400, 'Tanggal kalender tidak valid.', 'INVALID_DATE', {
      date: 'Tanggal kalender tidak ditemukan.',
    });
  }

  const startMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const endMs = Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0) - WIB_OFFSET_MS;

  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
  };
}

export function getWibMonthRangeUtc(wibMonth: string): {
  startUtc: string;
  endUtc: string;
  daysInMonth: number;
} {
  if (!/^\d{4}-\d{2}$/.test(wibMonth)) {
    throw new AppError(
      400,
      'Format bulan tidak valid. Gunakan format YYYY-MM (WIB).',
      'INVALID_MONTH',
      { month: 'Gunakan format YYYY-MM.' },
    );
  }
  const [yearStr, monthStr] = wibMonth.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (month < 1 || month > 12) {
    throw new AppError(400, 'Bulan harus berada di antara 01 sampai 12.', 'INVALID_MONTH', {
      month: 'Bulan tidak valid.',
    });
  }

  const startMs = Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const endMs = Date.UTC(year, month, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
    daysInMonth,
  };
}
