import crypto from 'node:crypto';
import { runImmediateTransaction, type DbClient, type DbExecutor } from '../db/connection.js';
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

export async function listInventory(db: DbExecutor): Promise<InventoryItemView[]> {
  const rows = await db.all<{
    id: number;
    code: string;
    name: string;
    baseUnit: BaseUnit;
    lowStockThreshold: number;
    warehouseQuantity: number;
    operationsQuantity: number;
    reservedQuantity: number;
    updatedAtUtc: string;
  }>(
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
  );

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

type RawMovementRow = {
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
};

function mapMovementRow(row: RawMovementRow): StockMovementView {
  return {
    ...row,
    createdAtWib: formatUtcToWibDateTime(row.createdAtUtc),
  };
}

export async function listStockMovements(
  db: DbExecutor,
  options: { ingredientId?: number; movementType?: string; limit?: number } = {},
): Promise<StockMovementView[]> {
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

  const rows = await db.all<RawMovementRow>(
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
    ...params,
  );

  return rows.map(mapMovementRow);
}

async function getIngredientOrThrow(
  db: DbExecutor,
  ingredientId: unknown,
): Promise<{
  id: number;
  code: string;
  name: string;
  baseUnit: BaseUnit;
}> {
  const parsedId = Number(ingredientId);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    throw new AppError(400, 'Pilih bahan yang valid terlebih dahulu.', 'INVALID_INGREDIENT', {
      ingredientId: 'Bahan wajib dipilih.',
    });
  }
  const row = await db.get<{ id: number; code: string; name: string; baseUnit: BaseUnit }>(
    'SELECT id, code, name, base_unit AS baseUnit FROM ingredients WHERE id = ?',
    parsedId,
  );

  if (!row) {
    throw new AppError(404, 'Bahan yang dipilih tidak ditemukan.', 'INGREDIENT_NOT_FOUND', {
      ingredientId: 'Bahan tidak ditemukan di katalog.',
    });
  }
  return row;
}

async function readBalancePair(
  db: DbExecutor,
  ingredientId: number,
): Promise<{
  warehouseQuantity: number;
  operationsQuantity: number;
}> {
  const rows = await db.all<{ location: 'warehouse' | 'operations'; quantity: number }>(
    'SELECT location, quantity FROM inventory_balances WHERE ingredient_id = ?',
    ingredientId,
  );

  let warehouseQuantity = 0;
  let operationsQuantity = 0;
  for (const row of rows) {
    if (row.location === 'warehouse') warehouseQuantity = row.quantity;
    if (row.location === 'operations') operationsQuantity = row.quantity;
  }
  return { warehouseQuantity, operationsQuantity };
}

async function getMovementsByRequestId(
  db: DbExecutor,
  requestId: string,
): Promise<StockMovementView[]> {
  const rows = await db.all<RawMovementRow>(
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
    requestId,
  );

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

export async function recordWarehouseReceipt(
  db: DbClient,
  input: ReceiptInput,
  nowUtc = getNowUtcIso(),
) {
  const { recordedBy } = validateCommonFields(input);
  const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim() : null;
  const requestId =
    typeof input.requestId === 'string' && input.requestId.trim()
      ? input.requestId.trim()
      : crypto.randomUUID();

  return runImmediateTransaction(db, async (tx) => {
    const existing = (await getMovementsByRequestId(tx, requestId)).filter(
      (m) => m.movementType === 'receipt',
    );
    if (existing.length > 0) {
      const first = existing[0];
      return {
        referenceCode: first.referenceCode,
        idempotentReplay: true,
        quantityBase: first.deltaQuantity,
        movement: first,
        balances: await readBalancePair(tx, first.ingredientId),
      };
    }

    const ingredient = await getIngredientOrThrow(tx, input.ingredientId);
    const quantityBase = convertToBaseUnit(input.quantity, input.unit, ingredient.baseUnit);
    const currentBalances = await readBalancePair(tx, ingredient.id);
    const newWarehouseQty = currentBalances.warehouseQuantity + quantityBase;
    const referenceCode = await generateReferenceCode(
      tx,
      'stock_movements',
      'reference_code',
      'RCV',
      nowUtc,
    );

    await tx.run(
      `
      UPDATE inventory_balances
      SET quantity = ?, updated_at = ?
      WHERE ingredient_id = ? AND location = 'warehouse'
      `,
      newWarehouseQty,
      nowUtc,
      ingredient.id,
    );

    await tx.run(
      `
      INSERT INTO stock_movements (
        reference_code, movement_type, ingredient_id, location,
        delta_quantity, balance_after, recorded_by, receiving_section,
        notes, request_id, order_id, created_at
      ) VALUES (?, 'receipt', ?, 'warehouse', ?, ?, ?, NULL, ?, ?, NULL, ?)
      `,
      referenceCode,
      ingredient.id,
      quantityBase,
      newWarehouseQty,
      recordedBy,
      notes,
      requestId,
      nowUtc,
    );

    const saved = (await getMovementsByRequestId(tx, requestId))[0];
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

export async function transferWarehouseToOperations(
  db: DbClient,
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

  return runImmediateTransaction(db, async (tx) => {
    const existing = (await getMovementsByRequestId(tx, requestId)).filter(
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
        balances: await readBalancePair(tx, outMove.ingredientId),
      };
    }

    const ingredient = await getIngredientOrThrow(tx, input.ingredientId);
    const quantityBase = convertToBaseUnit(input.quantity, input.unit, ingredient.baseUnit);
    const currentBalances = await readBalancePair(tx, ingredient.id);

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
    const referenceCode = await generateReferenceCode(
      tx,
      'stock_movements',
      'reference_code',
      'TRF',
      nowUtc,
    );

    const updateSql = `
      UPDATE inventory_balances
      SET quantity = ?, updated_at = ?
      WHERE ingredient_id = ? AND location = ?
    `;
    await tx.run(updateSql, newWarehouseQty, nowUtc, ingredient.id, 'warehouse');
    await tx.run(updateSql, newOperationsQty, nowUtc, ingredient.id, 'operations');

    const insertSql = `
      INSERT INTO stock_movements (
        reference_code, movement_type, ingredient_id, location,
        delta_quantity, balance_after, recorded_by, receiving_section,
        notes, request_id, order_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    `;

    await tx.run(
      insertSql,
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

    await tx.run(
      insertSql,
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

    const savedMovements = await getMovementsByRequestId(tx, requestId);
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
