import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { runImmediateTransaction } from '../db/connection.js';
import { AppError } from '../utils/errors.js';
import { generateReferenceCode } from '../utils/references.js';
import { formatUtcToWibDateTime, getNowUtcIso } from '../utils/time.js';
import { convertToBaseUnit, type BaseUnit } from '../utils/units.js';

export type ReceivingSection = 'Barista' | 'Kitchen';

export interface InventoryItemView {
  id: number;
  code: string;
  name: string;
  baseUnit: BaseUnit;
  lowStockThreshold: number;
  warehouseQuantity: number;
  operationsQuantity: number;
  reservedQuantity: number;
  availableOperationsQuantity: number;
  status: 'ok' | 'low_stock' | 'out_of_stock';
  statusLabel: 'Stok Aman' | 'Stok Menipis' | 'Habis';
  updatedAtUtc: string;
  updatedAtWib: string;
}

export interface StockMovementView {
  id: number;
  referenceCode: string;
  movementType: 'receipt' | 'transfer_out' | 'transfer_in' | 'sale_usage';
  ingredientId: number;
  ingredientCode: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  location: 'warehouse' | 'operations';
  deltaQuantity: number;
  balanceAfter: number;
  recordedBy: string;
  receivingSection: ReceivingSection | null;
  notes: string | null;
  requestId: string | null;
  orderId: number | null;
  createdAtUtc: string;
  createdAtWib: string;
}

export interface ReceiptInput {
  ingredientId: number;
  quantity: number | string;
  unit: string;
  recordedBy: string;
  notes?: string;
  requestId?: string;
}

export interface TransferInput {
  ingredientId: number;
  quantity: number | string;
  unit: string;
  recordedBy: string;
  receivingSection: string;
  notes?: string;
  requestId?: string;
}

function deriveStockStatus(availableQty: number, threshold: number): {
  status: 'ok' | 'low_stock' | 'out_of_stock';
  statusLabel: 'Stok Aman' | 'Stok Menipis' | 'Habis';
} {
  if (availableQty <= 0) {
    return { status: 'out_of_stock', statusLabel: 'Habis' };
  }
  if (availableQty <= threshold) {
    return { status: 'low_stock', statusLabel: 'Stok Menipis' };
  }
  return { status: 'ok', statusLabel: 'Stok Aman' };
}

export function listInventory(db: DatabaseSync): InventoryItemView[] {
  const rows = db
    .prepare(
      `
      SELECT
        i.id,
        i.code,
        i.name,
        i.base_unit AS baseUnit,
        i.low_stock_threshold AS lowStockThreshold,
        COALESCE(bw.quantity, 0) AS warehouseQuantity,
        COALESCE(bo.quantity, 0) AS operationsQuantity,
        COALESCE(res.reservedQty, 0) AS reservedQuantity,
        CASE
          WHEN COALESCE(bo.updated_at, '') > COALESCE(bw.updated_at, '')
            THEN COALESCE(bo.updated_at, i.created_at)
          ELSE COALESCE(bw.updated_at, i.created_at)
        END AS updatedAtUtc
      FROM ingredients i
      LEFT JOIN inventory_balances bw
        ON bw.ingredient_id = i.id AND bw.location = 'warehouse'
      LEFT JOIN inventory_balances bo
        ON bo.ingredient_id = i.id AND bo.location = 'operations'
      LEFT JOIN (
        SELECT ingredient_id, SUM(quantity_base) AS reservedQty
        FROM stock_reservations
        WHERE status = 'active'
        GROUP BY ingredient_id
      ) res ON res.ingredient_id = i.id
      ORDER BY i.id ASC
      `,
    )
    .all() as Array<{
    id: number;
    code: string;
    name: string;
    baseUnit: BaseUnit;
    lowStockThreshold: number;
    warehouseQuantity: number;
    operationsQuantity: number;
    reservedQuantity: number;
    updatedAtUtc: string;
  }>;

  return rows.map((row) => {
    const availableOperationsQuantity = row.operationsQuantity - row.reservedQuantity;
    const { status, statusLabel } = deriveStockStatus(
      availableOperationsQuantity,
      row.lowStockThreshold,
    );
    return {
      ...row,
      availableOperationsQuantity,
      status,
      statusLabel,
      updatedAtWib: formatUtcToWibDateTime(row.updatedAtUtc),
    };
  });
}

function mapMovementRow(row: {
  id: number;
  referenceCode: string;
  movementType: 'receipt' | 'transfer_out' | 'transfer_in' | 'sale_usage';
  ingredientId: number;
  ingredientCode: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  location: 'warehouse' | 'operations';
  deltaQuantity: number;
  balanceAfter: number;
  recordedBy: string;
  receivingSection: ReceivingSection | null;
  notes: string | null;
  requestId: string | null;
  orderId: number | null;
  createdAtUtc: string;
}): StockMovementView {
  return {
    ...row,
    createdAtWib: formatUtcToWibDateTime(row.createdAtUtc),
  };
}

export function listStockMovements(
  db: DatabaseSync,
  options: { ingredientId?: number; movementType?: string; limit?: number } = {},
): StockMovementView[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (options.ingredientId) {
    conditions.push('m.ingredient_id = ?');
    params.push(options.ingredientId);
  }
  if (options.movementType) {
    conditions.push('m.movement_type = ?');
    params.push(options.movementType);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
  params.push(limit);

  const rows = db
    .prepare(
      `
      SELECT
        m.id,
        m.reference_code AS referenceCode,
        m.movement_type AS movementType,
        m.ingredient_id AS ingredientId,
        i.code AS ingredientCode,
        i.name AS ingredientName,
        i.base_unit AS baseUnit,
        m.location,
        m.delta_quantity AS deltaQuantity,
        m.balance_after AS balanceAfter,
        m.recorded_by AS recordedBy,
        m.receiving_section AS receivingSection,
        m.notes,
        m.request_id AS requestId,
        m.order_id AS orderId,
        m.created_at AS createdAtUtc
      FROM stock_movements m
      JOIN ingredients i ON i.id = m.ingredient_id
      ${whereClause}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ?
      `,
    )
    .all(...params) as Array<Parameters<typeof mapMovementRow>[0]>;

  return rows.map(mapMovementRow);
}

function getIngredientOrThrow(db: DatabaseSync, ingredientId: unknown): {
  id: number;
  code: string;
  name: string;
  baseUnit: BaseUnit;
} {
  const parsedId = Number(ingredientId);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    throw new AppError(400, 'Pilih bahan yang valid terlebih dahulu.', 'INVALID_INGREDIENT', {
      ingredientId: 'Bahan wajib dipilih.',
    });
  }
  const row = db
    .prepare('SELECT id, code, name, base_unit AS baseUnit FROM ingredients WHERE id = ?')
    .get(parsedId) as { id: number; code: string; name: string; baseUnit: BaseUnit } | undefined;

  if (!row) {
    throw new AppError(404, 'Bahan yang dipilih tidak ditemukan.', 'INGREDIENT_NOT_FOUND', {
      ingredientId: 'Bahan tidak ditemukan di katalog.',
    });
  }
  return row;
}

function readBalancePair(db: DatabaseSync, ingredientId: number): {
  warehouseQuantity: number;
  operationsQuantity: number;
} {
  const rows = db
    .prepare('SELECT location, quantity FROM inventory_balances WHERE ingredient_id = ?')
    .all(ingredientId) as Array<{ location: 'warehouse' | 'operations'; quantity: number }>;

  let warehouseQuantity = 0;
  let operationsQuantity = 0;
  for (const row of rows) {
    if (row.location === 'warehouse') warehouseQuantity = row.quantity;
    if (row.location === 'operations') operationsQuantity = row.quantity;
  }
  return { warehouseQuantity, operationsQuantity };
}

function getMovementsByRequestId(db: DatabaseSync, requestId: string): StockMovementView[] {
  const rows = db
    .prepare(
      `
      SELECT
        m.id,
        m.reference_code AS referenceCode,
        m.movement_type AS movementType,
        m.ingredient_id AS ingredientId,
        i.code AS ingredientCode,
        i.name AS ingredientName,
        i.base_unit AS baseUnit,
        m.location,
        m.delta_quantity AS deltaQuantity,
        m.balance_after AS balanceAfter,
        m.recorded_by AS recordedBy,
        m.receiving_section AS receivingSection,
        m.notes,
        m.request_id AS requestId,
        m.order_id AS orderId,
        m.created_at AS createdAtUtc
      FROM stock_movements m
      JOIN ingredients i ON i.id = m.ingredient_id
      WHERE m.request_id = ?
      ORDER BY m.id ASC
      `,
    )
    .all(requestId) as Array<Parameters<typeof mapMovementRow>[0]>;

  return rows.map(mapMovementRow);
}

function validateCommonFields(input: {
  ingredientId: unknown;
  recordedBy: unknown;
}): { recordedBy: string } {
  const fieldErrors: Record<string, string> = {};
  const parsedId = Number(input.ingredientId);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    fieldErrors.ingredientId = 'Pilih bahan terlebih dahulu.';
  }
  const recordedBy = typeof input.recordedBy === 'string' ? input.recordedBy.trim() : '';
  if (recordedBy.length < 2) {
    fieldErrors.recordedBy = 'Isi alias karyawan pencatat (minimal 2 karakter).';
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(400, 'Periksa kembali isian formulir yang belum valid.', 'VALIDATION_ERROR', fieldErrors);
  }
  return { recordedBy };
}

export function recordWarehouseReceipt(
  db: DatabaseSync,
  input: ReceiptInput,
  nowUtc = getNowUtcIso(),
) {
  const { recordedBy } = validateCommonFields(input);
  const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim() : null;
  const requestId =
    typeof input.requestId === 'string' && input.requestId.trim()
      ? input.requestId.trim()
      : crypto.randomUUID();

  return runImmediateTransaction(db, () => {
    const existing = getMovementsByRequestId(db, requestId).filter(
      (m) => m.movementType === 'receipt',
    );
    if (existing.length > 0) {
      const first = existing[0];
      return {
        referenceCode: first.referenceCode,
        idempotentReplay: true,
        quantityBase: first.deltaQuantity,
        movement: first,
        balances: readBalancePair(db, first.ingredientId),
      };
    }

    const ingredient = getIngredientOrThrow(db, input.ingredientId);
    const quantityBase = convertToBaseUnit(input.quantity, input.unit, ingredient.baseUnit);
    const currentBalances = readBalancePair(db, ingredient.id);
    const newWarehouseQty = currentBalances.warehouseQuantity + quantityBase;
    const referenceCode = generateReferenceCode(
      db,
      'stock_movements',
      'reference_code',
      'RCV',
      nowUtc,
    );

    db.prepare(
      `
      UPDATE inventory_balances
      SET quantity = ?, updated_at = ?
      WHERE ingredient_id = ? AND location = 'warehouse'
      `,
    ).run(newWarehouseQty, nowUtc, ingredient.id);

    db.prepare(
      `
      INSERT INTO stock_movements (
        reference_code, movement_type, ingredient_id, location,
        delta_quantity, balance_after, recorded_by, receiving_section,
        notes, request_id, order_id, created_at
      ) VALUES (?, 'receipt', ?, 'warehouse', ?, ?, ?, NULL, ?, ?, NULL, ?)
      `,
    ).run(
      referenceCode,
      ingredient.id,
      quantityBase,
      newWarehouseQty,
      recordedBy,
      notes,
      requestId,
      nowUtc,
    );

    const saved = getMovementsByRequestId(db, requestId)[0];
    return {
      referenceCode,
      idempotentReplay: false,
      quantityBase,
      movement: saved,
      balances: {
        warehouseQuantity: newWarehouseQty,
        operationsQuantity: currentBalances.operationsQuantity,
      },
    };
  });
}

export function transferWarehouseToOperations(
  db: DatabaseSync,
  input: TransferInput,
  nowUtc = getNowUtcIso(),
) {
  const { recordedBy } = validateCommonFields(input);
  const receivingSection = input.receivingSection;
  if (receivingSection !== 'Barista' && receivingSection !== 'Kitchen') {
    throw new AppError(
      400,
      'Bagian penerima wajib dipilih (Barista atau Kitchen).',
      'INVALID_SECTION',
      { receivingSection: 'Pilih bagian penerima: Barista atau Kitchen.' },
    );
  }

  const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim() : null;
  const requestId =
    typeof input.requestId === 'string' && input.requestId.trim()
      ? input.requestId.trim()
      : crypto.randomUUID();

  return runImmediateTransaction(db, () => {
    const existing = getMovementsByRequestId(db, requestId).filter(
      (m) => m.movementType === 'transfer_out' || m.movementType === 'transfer_in',
    );
    if (existing.length > 0) {
      const outMove = existing.find((m) => m.movementType === 'transfer_out') ?? existing[0];
      return {
        referenceCode: outMove.referenceCode,
        idempotentReplay: true,
        quantityBase: Math.abs(outMove.deltaQuantity),
        receivingSection: outMove.receivingSection,
        recordedBy: outMove.recordedBy,
        createdAtUtc: outMove.createdAtUtc,
        createdAtWib: outMove.createdAtWib,
        movements: existing,
        balances: readBalancePair(db, outMove.ingredientId),
      };
    }

    const ingredient = getIngredientOrThrow(db, input.ingredientId);
    const quantityBase = convertToBaseUnit(input.quantity, input.unit, ingredient.baseUnit);
    const currentBalances = readBalancePair(db, ingredient.id);

    if (currentBalances.warehouseQuantity < quantityBase) {
      const availFormatted = currentBalances.warehouseQuantity.toLocaleString('id-ID');
      const requestedFormatted = quantityBase.toLocaleString('id-ID');
      throw new AppError(
        400,
        `Saldo gudang tidak mencukupi untuk ${ingredient.name}. Tersedia ${availFormatted} ${ingredient.baseUnit}, diminta ${requestedFormatted} ${ingredient.baseUnit}.`,
        'INSUFFICIENT_WAREHOUSE_STOCK',
        {
          quantity: `Maksimal yang bisa ditransfer saat ini adalah ${availFormatted} ${ingredient.baseUnit}.`,
        },
      );
    }

    const newWarehouseQty = currentBalances.warehouseQuantity - quantityBase;
    const newOperationsQty = currentBalances.operationsQuantity + quantityBase;
    const referenceCode = generateReferenceCode(
      db,
      'stock_movements',
      'reference_code',
      'TRF',
      nowUtc,
    );

    const updateBalance = db.prepare(
      `
      UPDATE inventory_balances
      SET quantity = ?, updated_at = ?
      WHERE ingredient_id = ? AND location = ?
      `,
    );
    updateBalance.run(newWarehouseQty, nowUtc, ingredient.id, 'warehouse');
    updateBalance.run(newOperationsQty, nowUtc, ingredient.id, 'operations');

    const insertMovement = db.prepare(
      `
      INSERT INTO stock_movements (
        reference_code, movement_type, ingredient_id, location,
        delta_quantity, balance_after, recorded_by, receiving_section,
        notes, request_id, order_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
      `,
    );

    insertMovement.run(
      referenceCode,
      'transfer_out',
      ingredient.id,
      'warehouse',
      -quantityBase,
      newWarehouseQty,
      recordedBy,
      receivingSection,
      notes,
      requestId,
      nowUtc,
    );

    insertMovement.run(
      referenceCode,
      'transfer_in',
      ingredient.id,
      'operations',
      quantityBase,
      newOperationsQty,
      recordedBy,
      receivingSection,
      notes,
      requestId,
      nowUtc,
    );

    const savedMovements = getMovementsByRequestId(db, requestId);
    return {
      referenceCode,
      idempotentReplay: false,
      quantityBase,
      receivingSection,
      recordedBy,
      createdAtUtc: nowUtc,
      createdAtWib: formatUtcToWibDateTime(nowUtc),
      movements: savedMovements,
      balances: {
        warehouseQuantity: newWarehouseQty,
        operationsQuantity: newOperationsQty,
      },
    };
  });
}
