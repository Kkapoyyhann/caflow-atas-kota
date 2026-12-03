import type { DatabaseSync } from 'node:sqlite';
import { runImmediateTransaction } from '../db/connection.js';
import { AppError } from '../utils/errors.js';
import { formatUtcToWibDateTime, getNowUtcIso } from '../utils/time.js';

export type KitchenTicketStatus = 'waiting' | 'preparing' | 'ready' | 'completed';

const NEXT_STATUS: Record<KitchenTicketStatus, KitchenTicketStatus | null> = {
  waiting: 'preparing',
  preparing: 'ready',
  ready: 'completed',
  completed: null,
};

export const KITCHEN_STATUS_LABELS: Record<KitchenTicketStatus, string> = {
  waiting: 'Menunggu',
  preparing: 'Diproses',
  ready: 'Siap',
  completed: 'Selesai',
};

export interface KitchenTicketView {
  id: number;
  ticketNumber: string;
  orderId: number;
  receiptNumber: string;
  cashierAlias: string;
  status: KitchenTicketStatus;
  statusLabel: string;
  nextStatus: KitchenTicketStatus | null;
  nextStatusLabel: string | null;
  createdAtUtc: string;
  createdAtWib: string;
  transitions: {
    waitingAtWib: string;
    preparingAtWib: string | null;
    preparingBy: string | null;
    readyAtWib: string | null;
    readyBy: string | null;
    completedAtWib: string | null;
    completedBy: string | null;
  };
  items: Array<{
    menuName: string;
    quantity: number;
    notes: string | null;
  }>;
}

interface RawTicketRow {
  id: number;
  ticketNumber: string;
  orderId: number;
  receiptNumber: string;
  cashierAlias: string;
  status: KitchenTicketStatus;
  createdAtUtc: string;
  waitingAtUtc: string;
  preparingAtUtc: string | null;
  preparingBy: string | null;
  readyAtUtc: string | null;
  readyBy: string | null;
  completedAtUtc: string | null;
  completedBy: string | null;
}

type TicketItemRow = { menuName: string; quantity: number; notes: string | null };

function buildTicketView(row: RawTicketRow, items: TicketItemRow[]): KitchenTicketView {
  const nextStatus = NEXT_STATUS[row.status];

  return {
    id: row.id,
    ticketNumber: row.ticketNumber,
    orderId: row.orderId,
    receiptNumber: row.receiptNumber,
    cashierAlias: row.cashierAlias,
    status: row.status,
    statusLabel: KITCHEN_STATUS_LABELS[row.status],
    nextStatus,
    nextStatusLabel: nextStatus ? KITCHEN_STATUS_LABELS[nextStatus] : null,
    createdAtUtc: row.createdAtUtc,
    createdAtWib: formatUtcToWibDateTime(row.createdAtUtc),
    transitions: {
      waitingAtWib: formatUtcToWibDateTime(row.waitingAtUtc),
      preparingAtWib: row.preparingAtUtc ? formatUtcToWibDateTime(row.preparingAtUtc) : null,
      preparingBy: row.preparingBy,
      readyAtWib: row.readyAtUtc ? formatUtcToWibDateTime(row.readyAtUtc) : null,
      readyBy: row.readyBy,
      completedAtWib: row.completedAtUtc ? formatUtcToWibDateTime(row.completedAtUtc) : null,
      completedBy: row.completedBy,
    },
    items,
  };
}

function hydrateTicket(db: DatabaseSync, row: RawTicketRow): KitchenTicketView {
  const items = db
    .prepare(
      `
      SELECT menu_name AS menuName, quantity, notes
      FROM order_items
      WHERE order_id = ?
      ORDER BY id ASC
      `,
    )
    .all(row.orderId) as TicketItemRow[];

  return buildTicketView(row, items);
}

const TICKET_SELECT_SQL = `
  SELECT
    kt.id,
    kt.ticket_number AS ticketNumber,
    kt.order_id AS orderId,
    o.receipt_number AS receiptNumber,
    o.cashier_alias AS cashierAlias,
    kt.status,
    kt.created_at AS createdAtUtc,
    kt.waiting_at AS waitingAtUtc,
    kt.preparing_at AS preparingAtUtc,
    kt.preparing_by AS preparingBy,
    kt.ready_at AS readyAtUtc,
    kt.ready_by AS readyBy,
    kt.completed_at AS completedAtUtc,
    kt.completed_by AS completedBy
  FROM kitchen_tickets kt
  JOIN orders o ON o.id = kt.order_id
`;

export function getKitchenTicketById(db: DatabaseSync, ticketId: number): KitchenTicketView | null {
  const row = db.prepare(`${TICKET_SELECT_SQL} WHERE kt.id = ?`).get(ticketId) as
    | RawTicketRow
    | undefined;
  return row ? hydrateTicket(db, row) : null;
}

export function getKitchenTicketByOrderId(
  db: DatabaseSync,
  orderId: number,
): KitchenTicketView | null {
  const row = db.prepare(`${TICKET_SELECT_SQL} WHERE kt.order_id = ?`).get(orderId) as
    | RawTicketRow
    | undefined;
  return row ? hydrateTicket(db, row) : null;
}

export function listKitchenTickets(
  db: DatabaseSync,
  options: { includeCompleted?: boolean } = {},
): KitchenTicketView[] {
  const includeCompleted = options.includeCompleted ?? true;
  const whereClause = includeCompleted ? '' : "WHERE kt.status != 'completed'";
  const rows = db
    .prepare(
      `
      ${TICKET_SELECT_SQL}
      ${whereClause}
      ORDER BY
        CASE kt.status
          WHEN 'waiting' THEN 1
          WHEN 'preparing' THEN 2
          WHEN 'ready' THEN 3
          ELSE 4
        END ASC,
        kt.created_at ASC
      `,
    )
    .all() as unknown as RawTicketRow[];

  if (rows.length === 0) {
    return [];
  }

  // Batch-load all order_items in a single query to avoid N+1 per ticket.
  const orderIds = rows.map((row) => row.orderId);
  const placeholders = orderIds.map(() => '?').join(', ');
  const itemRows = db
    .prepare(
      `
      SELECT order_id AS orderId, menu_name AS menuName, quantity, notes
      FROM order_items
      WHERE order_id IN (${placeholders})
      ORDER BY id ASC
      `,
    )
    .all(...orderIds) as Array<{ orderId: number; menuName: string; quantity: number; notes: string | null }>;

  const itemsByOrder = new Map<number, TicketItemRow[]>();
  for (const item of itemRows) {
    const list = itemsByOrder.get(item.orderId) ?? [];
    list.push({ menuName: item.menuName, quantity: item.quantity, notes: item.notes });
    itemsByOrder.set(item.orderId, list);
  }

  return rows.map((row) => buildTicketView(row, itemsByOrder.get(row.orderId) ?? []));
}

/**
 * Advances a kitchen ticket strictly along Menunggu -> Diproses -> Siap -> Selesai.
 * Never mutates stock balances or movements.
 */
export function advanceKitchenTicket(
  db: DatabaseSync,
  ticketId: number,
  input: { actedBy: unknown; targetStatus?: unknown },
  nowUtc = getNowUtcIso(),
): KitchenTicketView {
  const actedBy = typeof input.actedBy === 'string' ? input.actedBy.trim() : '';
  if (actedBy.length < 2) {
    throw new AppError(
      400,
      'Isi alias staf dapur/barista (minimal 2 karakter).',
      'VALIDATION_ERROR',
      { actedBy: 'Alias petugas wajib diisi.' },
    );
  }

  return runImmediateTransaction(db, () => {
    const existing = db
      .prepare('SELECT id, status FROM kitchen_tickets WHERE id = ?')
      .get(ticketId) as { id: number; status: KitchenTicketStatus } | undefined;

    if (!existing) {
      throw new AppError(404, 'Tiket dapur tidak ditemukan.', 'TICKET_NOT_FOUND');
    }

    const nextStatus = NEXT_STATUS[existing.status];
    if (!nextStatus) {
      throw new AppError(
        409,
        'Tiket sudah berstatus Selesai dan tidak bisa dilanjutkan lagi.',
        'TICKET_ALREADY_COMPLETED',
      );
    }

    if (input.targetStatus !== undefined && input.targetStatus !== nextStatus) {
      throw new AppError(
        400,
        `Urutan status tidak valid. Dari "${KITCHEN_STATUS_LABELS[existing.status]}" hanya dapat lanjut ke "${KITCHEN_STATUS_LABELS[nextStatus]}".`,
        'INVALID_STATUS_TRANSITION',
      );
    }

    if (nextStatus === 'preparing') {
      db.prepare(
        "UPDATE kitchen_tickets SET status = 'preparing', preparing_at = ?, preparing_by = ? WHERE id = ?",
      ).run(nowUtc, actedBy, ticketId);
    } else if (nextStatus === 'ready') {
      db.prepare(
        "UPDATE kitchen_tickets SET status = 'ready', ready_at = ?, ready_by = ? WHERE id = ?",
      ).run(nowUtc, actedBy, ticketId);
    } else if (nextStatus === 'completed') {
      db.prepare(
        "UPDATE kitchen_tickets SET status = 'completed', completed_at = ?, completed_by = ? WHERE id = ?",
      ).run(nowUtc, actedBy, ticketId);
    }

    return getKitchenTicketById(db, ticketId)!;
  });
}
