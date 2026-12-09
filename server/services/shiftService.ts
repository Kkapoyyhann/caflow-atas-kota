import { runImmediateTransaction, type DbClient, type DbExecutor } from '../db/connection.js';
import type { UserRole } from './authService.js';
import { AppError } from '../utils/errors.js';
import { generateReferenceCode } from '../utils/references.js';
import { formatUtcToWibDateTime, getNowUtcIso } from '../utils/time.js';

export interface ShiftSummaryMetrics {
  paidOrderCount: number;
  pendingOrderCount: number;
  cancelledOrFailedOrderCount: number;
  totalItemsSold: number;
  grossSalesIdr: number;
  cashSalesIdr: number;
  transferSalesIdr: number;
  qrisSalesIdr: number;
  expectedCashIdr: number;
  actualCashIdr: number | null;
  cashDifferenceIdr: number | null;
}

export interface ShiftView {
  id: number;
  shiftCode: string;
  status: 'open' | 'closed';
  openedBy: string;
  openedByUserId: number | null;
  openedAtUtc: string;
  openedAtWib: string;
  openingCashIdr: number;
  closedBy: string | null;
  closedByUserId: number | null;
  closedAtUtc: string | null;
  closedAtWib: string | null;
  actualCashIdr: number | null;
  closingNotes: string | null;
  summary: ShiftSummaryMetrics;
}

interface RawShiftRow {
  id: number;
  shiftCode: string;
  status: 'open' | 'closed';
  openedBy: string;
  openedByUserId: number | null;
  openedAtUtc: string;
  openingCashIdr: number;
  closedBy: string | null;
  closedByUserId: number | null;
  closedAtUtc: string | null;
  actualCashIdr: number | null;
  closingNotes: string | null;
  closingSummaryJson: string | null;
}

async function computeLiveShiftMetrics(
  db: DbExecutor,
  shiftId: number,
  openingCashIdr: number,
  actualCashIdr: number | null,
): Promise<ShiftSummaryMetrics> {
  const orderStats = (await db.get<{
    paidOrderCount: number | null;
    pendingOrderCount: number | null;
    cancelledOrFailedOrderCount: number | null;
    grossSalesIdr: number;
    cashSalesIdr: number;
    transferSalesIdr: number;
    qrisSalesIdr: number;
  }>(
    `
    SELECT
      SUM(CASE WHEN o.status = 'paid' THEN 1 ELSE 0 END) AS paidOrderCount,
      SUM(CASE WHEN o.status = 'pending_payment' THEN 1 ELSE 0 END) AS pendingOrderCount,
      SUM(CASE WHEN o.status IN ('failed', 'expired', 'cancelled') THEN 1 ELSE 0 END) AS cancelledOrFailedOrderCount,
      COALESCE(SUM(CASE WHEN o.status = 'paid' THEN o.total_idr ELSE 0 END), 0) AS grossSalesIdr,
      COALESCE(SUM(CASE WHEN o.status = 'paid' AND p.method = 'cash' THEN o.total_idr ELSE 0 END), 0) AS cashSalesIdr,
      COALESCE(SUM(CASE WHEN o.status = 'paid' AND p.method = 'transfer' THEN o.total_idr ELSE 0 END), 0) AS transferSalesIdr,
      COALESCE(SUM(CASE WHEN o.status = 'paid' AND p.method = 'qris' THEN o.total_idr ELSE 0 END), 0) AS qrisSalesIdr
    FROM orders o
    LEFT JOIN payments p ON p.order_id = o.id
    WHERE o.shift_id = ?
    `,
    shiftId,
  ))!;

  const itemRow = (await db.get<{ totalItemsSold: number }>(
    `
    SELECT COALESCE(SUM(oi.quantity), 0) AS totalItemsSold
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.shift_id = ? AND o.status = 'paid'
    `,
    shiftId,
  ))!;

  const expectedCashIdr = openingCashIdr + (orderStats.cashSalesIdr ?? 0);
  const cashDifferenceIdr = actualCashIdr !== null ? actualCashIdr - expectedCashIdr : null;

  return {
    paidOrderCount: orderStats.paidOrderCount ?? 0,
    pendingOrderCount: orderStats.pendingOrderCount ?? 0,
    cancelledOrFailedOrderCount: orderStats.cancelledOrFailedOrderCount ?? 0,
    totalItemsSold: itemRow.totalItemsSold ?? 0,
    grossSalesIdr: orderStats.grossSalesIdr ?? 0,
    cashSalesIdr: orderStats.cashSalesIdr ?? 0,
    transferSalesIdr: orderStats.transferSalesIdr ?? 0,
    qrisSalesIdr: orderStats.qrisSalesIdr ?? 0,
    expectedCashIdr,
    actualCashIdr,
    cashDifferenceIdr,
  };
}

async function mapShiftRow(db: DbExecutor, row: RawShiftRow): Promise<ShiftView> {
  let summary: ShiftSummaryMetrics;
  if (row.status === 'closed' && row.closingSummaryJson) {
    summary = JSON.parse(row.closingSummaryJson) as ShiftSummaryMetrics;
  } else {
    summary = await computeLiveShiftMetrics(db, row.id, row.openingCashIdr, row.actualCashIdr);
  }

  return {
    id: row.id,
    shiftCode: row.shiftCode,
    status: row.status,
    openedBy: row.openedBy,
    openedByUserId: row.openedByUserId ?? null,
    openedAtUtc: row.openedAtUtc,
    openedAtWib: formatUtcToWibDateTime(row.openedAtUtc),
    openingCashIdr: row.openingCashIdr,
    closedBy: row.closedBy,
    closedByUserId: row.closedByUserId ?? null,
    closedAtUtc: row.closedAtUtc,
    closedAtWib: row.closedAtUtc ? formatUtcToWibDateTime(row.closedAtUtc) : null,
    actualCashIdr: row.actualCashIdr,
    closingNotes: row.closingNotes,
    summary,
  };
}

const SHIFT_SELECT_COLUMNS = `
  id,
  shift_code AS shiftCode,
  status,
  opened_by AS openedBy,
  opened_by_user_id AS openedByUserId,
  opened_at AS openedAtUtc,
  opening_cash_idr AS openingCashIdr,
  closed_by AS closedBy,
  closed_by_user_id AS closedByUserId,
  closed_at AS closedAtUtc,
  actual_cash_idr AS actualCashIdr,
  closing_notes AS closingNotes,
  closing_summary_json AS closingSummaryJson
`;

export async function getShiftById(db: DbExecutor, shiftId: number): Promise<ShiftView | null> {
  const row = await db.get<RawShiftRow>(
    `SELECT ${SHIFT_SELECT_COLUMNS} FROM shifts WHERE id = ?`,
    shiftId,
  );

  return row ? mapShiftRow(db, row) : null;
}

export async function getOpenShift(db: DbExecutor): Promise<ShiftView | null> {
  const row = await db.get<RawShiftRow>(
    `SELECT ${SHIFT_SELECT_COLUMNS} FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`,
  );

  return row ? mapShiftRow(db, row) : null;
}

export async function listShifts(db: DbExecutor, limit = 50): Promise<ShiftView[]> {
  const rows = await db.all<RawShiftRow>(
    `SELECT ${SHIFT_SELECT_COLUMNS} FROM shifts ORDER BY opened_at DESC, id DESC LIMIT ?`,
    limit,
  );

  return Promise.all(rows.map((row) => mapShiftRow(db, row)));
}

export async function openShift(
  db: DbClient,
  input: { openedBy: unknown; openingCashIdr?: unknown; openedByUserId?: number },
  nowUtc = getNowUtcIso(),
): Promise<ShiftView> {
  const fieldErrors: Record<string, string> = {};
  const openedBy = typeof input.openedBy === 'string' ? input.openedBy.trim() : '';
  if (openedBy.length < 2) {
    fieldErrors.openedBy = 'Isi alias kasir pembuka shift (minimal 2 karakter).';
  }

  const rawCash =
    input.openingCashIdr === undefined || input.openingCashIdr === '' ? 0 : Number(input.openingCashIdr);
  if (!Number.isInteger(rawCash) || rawCash < 0) {
    fieldErrors.openingCashIdr = 'Modal kas awal harus berupa bilangan bulat rupiah (>= 0).';
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(400, 'Periksa kembali data pembukaan shift.', 'VALIDATION_ERROR', fieldErrors);
  }

  return runImmediateTransaction(db, async (tx) => {
    const active = await tx.get<{ shift_code: string }>(
      "SELECT shift_code FROM shifts WHERE status = 'open' LIMIT 1",
    );
    if (active) {
      throw new AppError(
        409,
        `Masih ada shift aktif (${active.shift_code}). Tutup shift tersebut sebelum membuka shift baru.`,
        'SHIFT_ALREADY_OPEN',
      );
    }

    const shiftCode = await generateReferenceCode(tx, 'shifts', 'shift_code', 'SHF', nowUtc);
    const result = await tx.run(
      `
      INSERT INTO shifts (shift_code, status, opened_by, opened_by_user_id, opened_at, opening_cash_idr)
      VALUES (?, 'open', ?, ?, ?, ?)
      `,
      shiftCode,
      openedBy,
      input.openedByUserId ?? null,
      nowUtc,
      rawCash,
    );

    return (await getShiftById(tx, result.lastInsertRowid))!;
  });
}

export async function closeShift(
  db: DbClient,
  shiftId: number,
  input: {
    closedBy: unknown;
    actualCashIdr?: unknown;
    notes?: unknown;
    closedByUserId?: number;
    actorRole?: UserRole;
  },
  nowUtc = getNowUtcIso(),
): Promise<ShiftView> {
  const fieldErrors: Record<string, string> = {};
  const closedBy = typeof input.closedBy === 'string' ? input.closedBy.trim() : '';
  if (closedBy.length < 2) {
    fieldErrors.closedBy = 'Isi alias kasir penutup shift (minimal 2 karakter).';
  }

  let actualCashIdr: number | null = null;
  if (input.actualCashIdr !== undefined && input.actualCashIdr !== null && input.actualCashIdr !== '') {
    const parsedCash = Number(input.actualCashIdr);
    if (!Number.isInteger(parsedCash) || parsedCash < 0) {
      fieldErrors.actualCashIdr = 'Kas fisik harus berupa bilangan bulat rupiah (>= 0).';
    } else {
      actualCashIdr = parsedCash;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(400, 'Periksa kembali data penutupan shift.', 'VALIDATION_ERROR', fieldErrors);
  }

  const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim() : null;

  return runImmediateTransaction(db, async (tx) => {
    const row = await tx.get<{
      id: number;
      shift_code: string;
      status: string;
      opening_cash_idr: number;
      opened_by_user_id: number | null;
    }>(
      'SELECT id, shift_code, status, opening_cash_idr, opened_by_user_id FROM shifts WHERE id = ?',
      shiftId,
    );

    if (!row) {
      throw new AppError(404, 'Shift tidak ditemukan.', 'SHIFT_NOT_FOUND');
    }

    // Anti-IDOR: a cashier may only close a shift they opened; owners may override any shift.
    if (
      input.actorRole === 'cashier' &&
      input.closedByUserId !== undefined &&
      row.opened_by_user_id !== input.closedByUserId
    ) {
      throw new AppError(
        403,
        'Kasir hanya dapat menutup shift yang dibukanya sendiri. Hubungi Owner jika perlu menutup shift staf lain.',
        'SHIFT_OWNERSHIP_DENIED',
      );
    }

    if (row.status !== 'open') {
      throw new AppError(409, `Shift ${row.shift_code} sudah ditutup sebelumnya.`, 'SHIFT_ALREADY_CLOSED');
    }

    const pendingOrders = await tx.all<{ receiptNumber: string }>(
      `
      SELECT o.receipt_number AS receiptNumber
      FROM orders o
      JOIN payments p ON p.order_id = o.id
      WHERE o.shift_id = ? AND (o.status = 'pending_payment' OR p.status = 'pending')
      ORDER BY o.id ASC
      `,
      shiftId,
    );

    if (pendingOrders.length > 0) {
      const receipts = pendingOrders.map((p) => p.receiptNumber).join(', ');
      throw new AppError(
        409,
        `Shift tidak dapat ditutup karena masih ada ${pendingOrders.length} pembayaran yang tertunda (${receipts}). Selesaikan atau batalkan pembayaran tersebut terlebih dahulu.`,
        'PENDING_PAYMENTS_EXIST',
      );
    }

    const summary = await computeLiveShiftMetrics(tx, shiftId, row.opening_cash_idr, actualCashIdr);
    await tx.run(
      `
      UPDATE shifts
      SET
        status = 'closed',
        closed_by = ?,
        closed_by_user_id = ?,
        closed_at = ?,
        actual_cash_idr = ?,
        closing_notes = ?,
        closing_summary_json = ?
      WHERE id = ?
      `,
      closedBy,
      input.closedByUserId ?? null,
      nowUtc,
      actualCashIdr,
      notes,
      JSON.stringify(summary),
      shiftId,
    );

    return (await getShiftById(tx, shiftId))!;
  });
}
