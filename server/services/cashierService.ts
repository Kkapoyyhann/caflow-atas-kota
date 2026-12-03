import type { DatabaseSync } from 'node:sqlite';
import { runImmediateTransaction } from '../db/connection.js';
import type { UserRole } from './authService.js';
import { AppError } from '../utils/errors.js';
import { generateReferenceCode } from '../utils/references.js';
import { formatUtcToWibDateTime, getNowUtcIso } from '../utils/time.js';
import type { BaseUnit } from '../utils/units.js';
import { getKitchenTicketByOrderId, type KitchenTicketView } from './kitchenService.js';

export interface OrderActor {
  userId: number;
  role: UserRole;
}

export type PaymentMethod = 'cash' | 'transfer' | 'qris';
export type PaymentFailReason = 'failed' | 'expired' | 'cancelled';

export interface MenuCatalogItemView {
  id: number;
  code: string;
  name: string;
  category: string;
  priceIdr: number;
  maxServingsAvailable: number;
  recipe: Array<{
    ingredientId: number;
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    quantityBase: number;
    availableOperationsQuantity: number;
  }>;
}

export interface OrderItemView {
  id: number;
  menuItemId: number;
  menuCode: string;
  menuName: string;
  unitPriceIdr: number;
  quantity: number;
  subtotalIdr: number;
  notes: string | null;
}

export interface OrderReservationView {
  ingredientId: number;
  ingredientCode: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  quantityBase: number;
  status: 'active' | 'consumed' | 'released';
}

export interface OrderDetailView {
  id: number;
  receiptNumber: string;
  shiftId: number;
  cashierAlias: string;
  createdByUserId: number | null;
  status: 'pending_payment' | 'paid' | 'failed' | 'expired' | 'cancelled';
  totalIdr: number;
  createdAtUtc: string;
  createdAtWib: string;
  paidAtUtc: string | null;
  paidAtWib: string | null;
  payment: {
    id: number;
    status: 'pending' | 'paid' | 'failed' | 'expired' | 'cancelled';
    method: PaymentMethod | null;
    amountIdr: number;
    cashReceivedIdr: number | null;
    changeIdr: number | null;
    isSimulated: true;
    paidAtUtc: string | null;
    paidAtWib: string | null;
  };
  items: OrderItemView[];
  reservations: OrderReservationView[];
  kitchenTicket: KitchenTicketView | null;
}

export function listMenuCatalog(db: DatabaseSync): MenuCatalogItemView[] {
  const menus = db
    .prepare(
      `
      SELECT id, code, name, category, price_idr AS priceIdr
      FROM menu_items
      WHERE is_active = 1
      ORDER BY id ASC
      `,
    )
    .all() as Array<{ id: number; code: string; name: string; category: string; priceIdr: number }>;

  const recipeRows = db
    .prepare(
      `
      SELECT
        r.menu_item_id AS menuItemId,
        r.ingredient_id AS ingredientId,
        i.code AS ingredientCode,
        i.name AS ingredientName,
        i.base_unit AS baseUnit,
        r.quantity_base AS quantityBase,
        COALESCE(bo.quantity, 0) - COALESCE(res.reservedQty, 0) AS availableOperationsQuantity
      FROM recipe_lines r
      JOIN ingredients i ON i.id = r.ingredient_id
      LEFT JOIN inventory_balances bo
        ON bo.ingredient_id = r.ingredient_id AND bo.location = 'operations'
      LEFT JOIN (
        SELECT ingredient_id, SUM(quantity_base) AS reservedQty
        FROM stock_reservations
        WHERE status = 'active'
        GROUP BY ingredient_id
      ) res ON res.ingredient_id = r.ingredient_id
      ORDER BY r.id ASC
      `,
    )
    .all() as Array<{
    menuItemId: number;
    ingredientId: number;
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    quantityBase: number;
    availableOperationsQuantity: number;
  }>;

  const byMenu = new Map<number, MenuCatalogItemView['recipe']>();
  for (const row of recipeRows) {
    const list = byMenu.get(row.menuItemId) ?? [];
    list.push({
      ingredientId: row.ingredientId,
      ingredientCode: row.ingredientCode,
      ingredientName: row.ingredientName,
      baseUnit: row.baseUnit,
      quantityBase: row.quantityBase,
      availableOperationsQuantity: row.availableOperationsQuantity,
    });
    byMenu.set(row.menuItemId, list);
  }

  return menus.map((menu) => {
    const recipe = byMenu.get(menu.id) ?? [];
    let maxServingsAvailable = 0;
    if (recipe.length > 0) {
      maxServingsAvailable = Math.min(
        ...recipe.map((line) =>
          Math.max(0, Math.floor(line.availableOperationsQuantity / line.quantityBase)),
        ),
      );
    }
    return {
      ...menu,
      maxServingsAvailable,
      recipe,
    };
  });
}

export function getOrderDetail(
  db: DatabaseSync,
  orderId: number,
  actor?: OrderActor,
): OrderDetailView | null {
  const orderRow = db
    .prepare(
      `
      SELECT
        o.id,
        o.receipt_number AS receiptNumber,
        o.shift_id AS shiftId,
        o.cashier_alias AS cashierAlias,
        o.created_by_user_id AS createdByUserId,
        o.status,
        o.total_idr AS totalIdr,
        o.created_at AS createdAtUtc,
        o.paid_at AS paidAtUtc,
        p.id AS paymentId,
        p.status AS paymentStatus,
        p.method AS paymentMethod,
        p.amount_idr AS paymentAmountIdr,
        p.cash_received_idr AS cashReceivedIdr,
        p.change_idr AS changeIdr,
        p.paid_at AS paymentPaidAtUtc
      FROM orders o
      JOIN payments p ON p.order_id = o.id
      WHERE o.id = ?
      `,
    )
    .get(orderId) as
    | {
        id: number;
        receiptNumber: string;
        shiftId: number;
        cashierAlias: string;
        createdByUserId: number | null;
        status: OrderDetailView['status'];
        totalIdr: number;
        createdAtUtc: string;
        paidAtUtc: string | null;
        paymentId: number;
        paymentStatus: OrderDetailView['payment']['status'];
        paymentMethod: PaymentMethod | null;
        paymentAmountIdr: number;
        cashReceivedIdr: number | null;
        changeIdr: number | null;
        paymentPaidAtUtc: string | null;
      }
    | undefined;

  if (!orderRow) {
    return null;
  }

  // Anti-IDOR + Anti-Enumeration: hide orders belonging to another cashier.
  if (actor?.role === 'cashier' && orderRow.createdByUserId !== actor.userId) {
    return null;
  }

  const items = db
    .prepare(
      `
      SELECT
        id,
        menu_item_id AS menuItemId,
        menu_code AS menuCode,
        menu_name AS menuName,
        unit_price_idr AS unitPriceIdr,
        quantity,
        subtotal_idr AS subtotalIdr,
        notes
      FROM order_items
      WHERE order_id = ?
      ORDER BY id ASC
      `,
    )
    .all(orderId) as unknown as OrderItemView[];

  const reservations = db
    .prepare(
      `
      SELECT
        sr.ingredient_id AS ingredientId,
        i.code AS ingredientCode,
        i.name AS ingredientName,
        i.base_unit AS baseUnit,
        sr.quantity_base AS quantityBase,
        sr.status
      FROM stock_reservations sr
      JOIN ingredients i ON i.id = sr.ingredient_id
      WHERE sr.order_id = ?
      ORDER BY sr.id ASC
      `,
    )
    .all(orderId) as unknown as OrderReservationView[];

  const kitchenTicket = getKitchenTicketByOrderId(db, orderId);

  return {
    id: orderRow.id,
    receiptNumber: orderRow.receiptNumber,
    shiftId: orderRow.shiftId,
    cashierAlias: orderRow.cashierAlias,
    createdByUserId: orderRow.createdByUserId ?? null,
    status: orderRow.status,
    totalIdr: orderRow.totalIdr,
    createdAtUtc: orderRow.createdAtUtc,
    createdAtWib: formatUtcToWibDateTime(orderRow.createdAtUtc),
    paidAtUtc: orderRow.paidAtUtc,
    paidAtWib: orderRow.paidAtUtc ? formatUtcToWibDateTime(orderRow.paidAtUtc) : null,
    payment: {
      id: orderRow.paymentId,
      status: orderRow.paymentStatus,
      method: orderRow.paymentMethod,
      amountIdr: orderRow.paymentAmountIdr,
      cashReceivedIdr: orderRow.cashReceivedIdr,
      changeIdr: orderRow.changeIdr,
      isSimulated: true,
      paidAtUtc: orderRow.paymentPaidAtUtc,
      paidAtWib: orderRow.paymentPaidAtUtc ? formatUtcToWibDateTime(orderRow.paymentPaidAtUtc) : null,
    },
    items,
    reservations,
    kitchenTicket,
  };
}

export function listPendingOrders(
  db: DatabaseSync,
  shiftId?: number,
  actor?: OrderActor,
): OrderDetailView[] {
  const conditions = ["status = 'pending_payment'"];
  const params: Array<number> = [];

  if (shiftId !== undefined) {
    conditions.push('shift_id = ?');
    params.push(shiftId);
  }
  if (actor?.role === 'cashier') {
    conditions.push('created_by_user_id = ?');
    params.push(actor.userId);
  }

  const rows = db
    .prepare(`SELECT id FROM orders WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC, id DESC`)
    .all(...params) as Array<{ id: number }>;

  return rows
    .map((row) => getOrderDetail(db, row.id, actor))
    .filter((order): order is OrderDetailView => order !== null);
}

export function checkoutOrder(
  db: DatabaseSync,
  input: {
    shiftId?: number;
    cashierAlias: unknown;
    items: Array<{ menuItemId: unknown; quantity: unknown; notes?: unknown }>;
    createdByUserId?: number;
    actorRole?: UserRole;
  },
  nowUtc = getNowUtcIso(),
): OrderDetailView {
  const fieldErrors: Record<string, string> = {};
  const cashierAlias = typeof input.cashierAlias === 'string' ? input.cashierAlias.trim() : '';
  if (cashierAlias.length < 2) {
    fieldErrors.cashierAlias = 'Isi alias kasir (minimal 2 karakter).';
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    fieldErrors.items = 'Pilih minimal 1 menu sebelum checkout.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(400, 'Data checkout belum lengkap.', 'VALIDATION_ERROR', fieldErrors);
  }

  if (input.shiftId !== undefined && input.shiftId !== null) {
    if (typeof input.shiftId !== 'number' || !Number.isInteger(input.shiftId) || input.shiftId <= 0) {
      throw new AppError(400, 'Parameter shiftId tidak valid.', 'INVALID_PARAM');
    }
  }

  const normalizedItems = input.items.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new AppError(400, `Item #${idx + 1} memiliki format tidak valid.`, 'INVALID_MENU_ITEM');
    }
    const menuItemId = Number(item.menuItemId);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(menuItemId) || menuItemId <= 0) {
      throw new AppError(400, `Item #${idx + 1} memiliki menu tidak valid.`, 'INVALID_MENU_ITEM');
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new AppError(400, `Jumlah pesanan item #${idx + 1} harus bilangan bulat positif.`, 'INVALID_QUANTITY');
    }
    const notes = typeof item.notes === 'string' && item.notes.trim() ? item.notes.trim() : null;
    return { menuItemId, quantity, notes };
  });

  return runImmediateTransaction(db, () => {
    const shift = input.shiftId
      ? (db.prepare('SELECT id, status, opened_by_user_id FROM shifts WHERE id = ?').get(input.shiftId) as
          | { id: number; status: string; opened_by_user_id: number | null }
          | undefined)
      : (db
          .prepare("SELECT id, status, opened_by_user_id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
          .get() as
          | { id: number; status: string; opened_by_user_id: number | null }
          | undefined);

    if (!shift || shift.status !== 'open') {
      throw new AppError(
        409,
        'Belum ada shift aktif. Buka shift kasir terlebih dahulu sebelum memproses transaksi.',
        'NO_OPEN_SHIFT',
      );
    }

    // Anti-IDOR: a cashier can only create orders under their own active shift.
    if (
      input.actorRole === 'cashier' &&
      input.createdByUserId !== undefined &&
      shift.opened_by_user_id !== input.createdByUserId
    ) {
      throw new AppError(
        403,
        'Shift aktif saat ini dibuka oleh staf lain. Anda tidak dapat membuat pesanan di shift milik kasir lain.',
        'SHIFT_OWNERSHIP_DENIED',
      );
    }

    const selectMenu = db.prepare(
      'SELECT id, code, name, price_idr AS priceIdr, is_active AS isActive FROM menu_items WHERE id = ?',
    );
    const selectRecipe = db.prepare(
      `
      SELECT
        r.ingredient_id AS ingredientId,
        i.code AS ingredientCode,
        i.name AS ingredientName,
        i.base_unit AS baseUnit,
        r.quantity_base AS quantityBase
      FROM recipe_lines r
      JOIN ingredients i ON i.id = r.ingredient_id
      WHERE r.menu_item_id = ?
      `,
    );

    const preparedItems: Array<{
      menuItemId: number;
      menuCode: string;
      menuName: string;
      unitPriceIdr: number;
      quantity: number;
      subtotalIdr: number;
      notes: string | null;
    }> = [];

    const recipeSnapshots: Array<{
      menuItemId: number;
      ingredientId: number;
      ingredientCode: string;
      ingredientName: string;
      baseUnit: BaseUnit;
      quantityPerUnit: number;
      totalQuantityBase: number;
    }> = [];

    const requiredByIngredient = new Map<
      number,
      { ingredientName: string; baseUnit: BaseUnit; requiredQty: number }
    >();

    let totalIdr = 0;

    for (const item of normalizedItems) {
      const menu = selectMenu.get(item.menuItemId) as
        | { id: number; code: string; name: string; priceIdr: number; isActive: number }
        | undefined;
      if (!menu || menu.isActive !== 1) {
        throw new AppError(404, 'Salah satu menu yang dipilih tidak tersedia.', 'MENU_NOT_FOUND');
      }

      const subtotalIdr = menu.priceIdr * item.quantity;
      totalIdr += subtotalIdr;
      preparedItems.push({
        menuItemId: menu.id,
        menuCode: menu.code,
        menuName: menu.name,
        unitPriceIdr: menu.priceIdr,
        quantity: item.quantity,
        subtotalIdr,
        notes: item.notes,
      });

      const lines = selectRecipe.all(menu.id) as Array<{
        ingredientId: number;
        ingredientCode: string;
        ingredientName: string;
        baseUnit: BaseUnit;
        quantityBase: number;
      }>;

      for (const line of lines) {
        const totalQty = line.quantityBase * item.quantity;
        recipeSnapshots.push({
          menuItemId: menu.id,
          ingredientId: line.ingredientId,
          ingredientCode: line.ingredientCode,
          ingredientName: line.ingredientName,
          baseUnit: line.baseUnit,
          quantityPerUnit: line.quantityBase,
          totalQuantityBase: totalQty,
        });

        const acc = requiredByIngredient.get(line.ingredientId);
        if (acc) {
          acc.requiredQty += totalQty;
        } else {
          requiredByIngredient.set(line.ingredientId, {
            ingredientName: line.ingredientName,
            baseUnit: line.baseUnit,
            requiredQty: totalQty,
          });
        }
      }
    }

    const selectOpBalance = db.prepare(
      "SELECT quantity FROM inventory_balances WHERE ingredient_id = ? AND location = 'operations'",
    );
    const selectActiveReserved = db.prepare(
      "SELECT COALESCE(SUM(quantity_base), 0) AS reservedQty FROM stock_reservations WHERE ingredient_id = ? AND status = 'active'",
    );

    for (const [ingredientId, reqInfo] of requiredByIngredient.entries()) {
      const opRow = selectOpBalance.get(ingredientId) as { quantity: number } | undefined;
      const resRow = selectActiveReserved.get(ingredientId) as { reservedQty: number };
      const operationsQty = opRow?.quantity ?? 0;
      const reservedQty = resRow?.reservedQty ?? 0;
      const availableQty = operationsQty - reservedQty;

      if (availableQty < reqInfo.requiredQty) {
        throw new AppError(
          409,
          `Stok operasional tidak cukup untuk ${reqInfo.ingredientName}. Butuh ${reqInfo.requiredQty.toLocaleString('id-ID')} ${reqInfo.baseUnit}, tersedia ${availableQty.toLocaleString('id-ID')} ${reqInfo.baseUnit} (saldo operasional ${operationsQty.toLocaleString('id-ID')} ${reqInfo.baseUnit}, tereservasi ${reservedQty.toLocaleString('id-ID')} ${reqInfo.baseUnit}). Lakukan transfer dari Gudang terlebih dahulu.`,
          'INSUFFICIENT_OPERATIONAL_STOCK',
        );
      }
    }

    const receiptNumber = generateReferenceCode(db, 'orders', 'receipt_number', 'ORD', nowUtc);
    const orderRes = db
      .prepare(
        `
        INSERT INTO orders (receipt_number, shift_id, cashier_alias, created_by_user_id, status, total_idr, created_at)
        VALUES (?, ?, ?, ?, 'pending_payment', ?, ?)
        `,
      )
      .run(receiptNumber, shift.id, cashierAlias, input.createdByUserId ?? null, totalIdr, nowUtc);
    const orderId = Number(orderRes.lastInsertRowid);

    const insertOrderItem = db.prepare(
      `
      INSERT INTO order_items (
        order_id, menu_item_id, menu_code, menu_name, unit_price_idr, quantity, subtotal_idr, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
    );
    for (const item of preparedItems) {
      insertOrderItem.run(
        orderId,
        item.menuItemId,
        item.menuCode,
        item.menuName,
        item.unitPriceIdr,
        item.quantity,
        item.subtotalIdr,
        item.notes,
      );
    }

    const insertSnapshot = db.prepare(
      `
      INSERT INTO order_recipe_snapshots (
        order_id, menu_item_id, ingredient_id, ingredient_code, ingredient_name,
        base_unit, quantity_per_unit, total_quantity_base
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
    );
    for (const snap of recipeSnapshots) {
      insertSnapshot.run(
        orderId,
        snap.menuItemId,
        snap.ingredientId,
        snap.ingredientCode,
        snap.ingredientName,
        snap.baseUnit,
        snap.quantityPerUnit,
        snap.totalQuantityBase,
      );
    }

    const insertReservation = db.prepare(
      `
      INSERT INTO stock_reservations (order_id, ingredient_id, quantity_base, status, created_at)
      VALUES (?, ?, ?, 'active', ?)
      `,
    );
    for (const [ingredientId, reqInfo] of requiredByIngredient.entries()) {
      insertReservation.run(orderId, ingredientId, reqInfo.requiredQty, nowUtc);
    }

    db.prepare(
      `
      INSERT INTO payments (order_id, shift_id, status, amount_idr, is_simulated, created_at)
      VALUES (?, ?, 'pending', ?, 1, ?)
      `,
    ).run(orderId, shift.id, totalIdr, nowUtc);

    return getOrderDetail(db, orderId)!;
  });
}

export function confirmSimulatedPayment(
  db: DatabaseSync,
  orderId: number,
  input: { method: unknown; cashReceivedIdr?: unknown },
  nowUtc = getNowUtcIso(),
  actor?: OrderActor,
): { order: OrderDetailView; idempotentReplay: boolean } {
  const method = input.method;
  if (method !== 'cash' && method !== 'transfer' && method !== 'qris') {
    throw new AppError(
      400,
      'Pilih metode pembayaran simulasi: Tunai, Transfer, atau QRIS.',
      'INVALID_PAYMENT_METHOD',
      { method: 'Metode pembayaran tidak valid.' },
    );
  }

  return runImmediateTransaction(db, () => {
    const orderRow = db
      .prepare(
        'SELECT id, receipt_number, cashier_alias, created_by_user_id, status, total_idr FROM orders WHERE id = ?',
      )
      .get(orderId) as
      | {
          id: number;
          receipt_number: string;
          cashier_alias: string;
          created_by_user_id: number | null;
          status: string;
          total_idr: number;
        }
      | undefined;

    if (!orderRow || (actor?.role === 'cashier' && orderRow.created_by_user_id !== actor.userId)) {
      throw new AppError(404, 'Pesanan tidak ditemukan.', 'ORDER_NOT_FOUND');
    }

    if (orderRow.status === 'paid') {
      return {
        order: getOrderDetail(db, orderId)!,
        idempotentReplay: true,
      };
    }

    if (orderRow.status !== 'pending_payment') {
      throw new AppError(
        409,
        `Pesanan ${orderRow.receipt_number} berstatus "${orderRow.status}" sehingga tidak dapat dibayar lagi.`,
        'ORDER_NOT_PENDING',
      );
    }

    let cashReceivedIdr: number | null = null;
    let changeIdr = 0;

    if (method === 'cash') {
      const parsedCash = Number(input.cashReceivedIdr);
      if (!Number.isInteger(parsedCash) || parsedCash <= 0) {
        throw new AppError(
          400,
          'Masukkan nominal uang tunai yang diterima (bilangan bulat rupiah).',
          'INVALID_CASH_AMOUNT',
          { cashReceivedIdr: 'Masukkan nominal tunai dalam rupiah.' },
        );
      }
      if (parsedCash < orderRow.total_idr) {
        const shortfall = orderRow.total_idr - parsedCash;
        throw new AppError(
          400,
          `Uang tunai kurang Rp${shortfall.toLocaleString('id-ID')}. Total tagihan Rp${orderRow.total_idr.toLocaleString('id-ID')}.`,
          'INSUFFICIENT_CASH',
          {
            cashReceivedIdr: `Nominal minimal Rp${orderRow.total_idr.toLocaleString('id-ID')}.`,
          },
        );
      }
      cashReceivedIdr = parsedCash;
      changeIdr = parsedCash - orderRow.total_idr;
    }

    db.prepare(
      `
      UPDATE payments
      SET status = 'paid', method = ?, cash_received_idr = ?, change_idr = ?, paid_at = ?, resolved_at = ?
      WHERE order_id = ?
      `,
    ).run(method, cashReceivedIdr, changeIdr, nowUtc, nowUtc, orderId);

    db.prepare(
      `
      UPDATE orders
      SET status = 'paid', paid_at = ?
      WHERE id = ?
      `,
    ).run(nowUtc, orderId);

    const activeReservations = db
      .prepare(
        `
        SELECT id, ingredient_id AS ingredientId, quantity_base AS quantityBase
        FROM stock_reservations
        WHERE order_id = ? AND status = 'active'
        ORDER BY id ASC
        `,
      )
      .all(orderId) as Array<{ id: number; ingredientId: number; quantityBase: number }>;

    const selectOpBalance = db.prepare(
      "SELECT quantity FROM inventory_balances WHERE ingredient_id = ? AND location = 'operations'",
    );
    const updateOpBalance = db.prepare(
      "UPDATE inventory_balances SET quantity = ?, updated_at = ? WHERE ingredient_id = ? AND location = 'operations'",
    );
    const consumeReservation = db.prepare(
      "UPDATE stock_reservations SET status = 'consumed', resolved_at = ? WHERE id = ?",
    );
    const insertUsageMovement = db.prepare(
      `
      INSERT INTO stock_movements (
        reference_code, movement_type, ingredient_id, location,
        delta_quantity, balance_after, recorded_by, receiving_section,
        notes, request_id, order_id, created_at
      ) VALUES (?, 'sale_usage', ?, 'operations', ?, ?, ?, NULL, ?, NULL, ?, ?)
      `,
    );

    for (const res of activeReservations) {
      const bal = selectOpBalance.get(res.ingredientId) as { quantity: number } | undefined;
      const currentOp = bal?.quantity ?? 0;
      const newOp = currentOp - res.quantityBase;
      if (newOp < 0) {
        throw new AppError(
          409,
          'Saldo operasional tidak mencukupi saat menyelesaikan pembayaran.',
          'STOCK_CONSISTENCY_ERROR',
        );
      }
      updateOpBalance.run(newOp, nowUtc, res.ingredientId);
      consumeReservation.run(nowUtc, res.id);
      insertUsageMovement.run(
        orderRow.receipt_number,
        res.ingredientId,
        -res.quantityBase,
        newOp,
        orderRow.cashier_alias,
        `Pemakaian resep pesanan ${orderRow.receipt_number}`,
        orderId,
        nowUtc,
      );
    }

    const ticketNumber = generateReferenceCode(db, 'kitchen_tickets', 'ticket_number', 'KTC', nowUtc);
    db.prepare(
      `
      INSERT INTO kitchen_tickets (ticket_number, order_id, status, created_at, waiting_at)
      VALUES (?, ?, 'waiting', ?, ?)
      `,
    ).run(ticketNumber, orderId, nowUtc, nowUtc);

    return {
      order: getOrderDetail(db, orderId)!,
      idempotentReplay: false,
    };
  });
}

export function cancelOrFailPayment(
  db: DatabaseSync,
  orderId: number,
  input: { reason: unknown },
  nowUtc = getNowUtcIso(),
  actor?: OrderActor,
): { order: OrderDetailView; idempotentReplay: boolean } {
  const reason = input.reason;
  if (reason !== 'failed' && reason !== 'expired' && reason !== 'cancelled') {
    throw new AppError(
      400,
      'Alasan pembatalan harus berupa failed, expired, atau cancelled.',
      'INVALID_REASON',
    );
  }

  return runImmediateTransaction(db, () => {
    const orderRow = db
      .prepare('SELECT id, receipt_number, created_by_user_id, status FROM orders WHERE id = ?')
      .get(orderId) as
      | { id: number; receipt_number: string; created_by_user_id: number | null; status: string }
      | undefined;

    if (!orderRow || (actor?.role === 'cashier' && orderRow.created_by_user_id !== actor.userId)) {
      throw new AppError(404, 'Pesanan tidak ditemukan.', 'ORDER_NOT_FOUND');
    }

    if (orderRow.status === 'paid') {
      throw new AppError(
        409,
        `Pesanan ${orderRow.receipt_number} sudah dibayar sehingga reservasi tidak bisa dilepas.`,
        'ALREADY_PAID',
      );
    }

    if (orderRow.status !== 'pending_payment') {
      return {
        order: getOrderDetail(db, orderId)!,
        idempotentReplay: true,
      };
    }

    db.prepare('UPDATE orders SET status = ?, cancelled_at = ? WHERE id = ?').run(
      reason,
      nowUtc,
      orderId,
    );
    db.prepare('UPDATE payments SET status = ?, resolved_at = ? WHERE order_id = ?').run(
      reason,
      nowUtc,
      orderId,
    );
    db.prepare(
      "UPDATE stock_reservations SET status = 'released', resolved_at = ? WHERE order_id = ? AND status = 'active'",
    ).run(nowUtc, orderId);

    return {
      order: getOrderDetail(db, orderId)!,
      idempotentReplay: false,
    };
  });
}
