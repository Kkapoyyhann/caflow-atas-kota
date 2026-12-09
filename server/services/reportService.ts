import type { DbExecutor } from '../db/connection.js';
import {
  formatUtcToWibDate,
  formatUtcToWibDateTime,
  getCurrentWibMonth,
  getTodayWibDate,
  getWibDateRangeUtc,
  getWibMonthRangeUtc,
} from '../utils/time.js';
import type { BaseUnit } from '../utils/units.js';
import type { ShiftSummaryMetrics } from './shiftService.js';

export const REPORT_METRICS_NOTICE =
  'Angka dihitung dari data simulasi transaksi lunas dan pergerakan stok tercatat. Laporan ini menampilkan penjualan kotor (omzet) dan pemakaian bahan berdasarkan resep, bukan laba bersih atau HPP karena harga beli bahan dan biaya operasional riil tidak dikumpulkan.';

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  receipt: 'Penerimaan Gudang',
  transfer_out: 'Transfer Keluar (Gudang)',
  transfer_in: 'Transfer Masuk (Operasional)',
  sale_usage: 'Pemakaian Penjualan',
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Tunai',
  transfer: 'Transfer (Simulasi)',
  qris: 'QRIS (Simulasi)',
};

export interface DailyReportView {
  date: string;
  timezone: 'Asia/Jakarta';
  datasetLabel: 'Data simulasi';
  metricsNotice: string;
  summary: {
    paidTransactionCount: number;
    cancelledOrFailedOrderCount: number;
    totalItemsSold: number;
    grossSalesIdr: number;
    cashSalesIdr: number;
    transferSalesIdr: number;
    qrisSalesIdr: number;
  };
  itemsSoldByMenu: Array<{
    menuCode: string;
    menuName: string;
    quantitySold: number;
    grossSalesIdr: number;
  }>;
  recipeUsage: Array<{
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    usedQuantityBase: number;
  }>;
  warehouseTransfers: Array<{
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    transferredQuantityBase: number;
    transferCount: number;
  }>;
  salesDetails: Array<{
    receiptNumber: string;
    paidAtUtc: string;
    paidAtWib: string;
    cashierAlias: string;
    paymentMethod: string;
    paymentMethodLabel: string;
    menuCode: string;
    menuName: string;
    quantity: number;
    unitPriceIdr: number;
    subtotalIdr: number;
    orderTotalIdr: number;
    kitchenStatus: string;
  }>;
  stockMovements: Array<{
    id: number;
    referenceCode: string;
    movementType: string;
    movementTypeLabel: string;
    ingredientCode: string;
    ingredientName: string;
    location: 'warehouse' | 'operations';
    deltaQuantity: number;
    baseUnit: BaseUnit;
    balanceAfter: number;
    recordedBy: string;
    receivingSection: string | null;
    notes: string | null;
    createdAtUtc: string;
    createdAtWib: string;
  }>;
  closedShifts: Array<{
    shiftCode: string;
    openedBy: string;
    openedAtWib: string;
    closedBy: string | null;
    closedAtWib: string | null;
    openingCashIdr: number;
    summary: ShiftSummaryMetrics;
  }>;
}

export interface MonthlyReportView {
  month: string;
  timezone: 'Asia/Jakarta';
  datasetLabel: 'Data simulasi';
  metricsNotice: string;
  summary: {
    activeDaysWithSales: number;
    paidTransactionCount: number;
    cancelledOrFailedOrderCount: number;
    totalItemsSold: number;
    grossSalesIdr: number;
    cashSalesIdr: number;
    transferSalesIdr: number;
    qrisSalesIdr: number;
  };
  dailyBreakdown: Array<{
    date: string;
    paidTransactionCount: number;
    totalItemsSold: number;
    grossSalesIdr: number;
  }>;
  itemsSoldByMenu: DailyReportView['itemsSoldByMenu'];
  recipeUsage: DailyReportView['recipeUsage'];
  warehouseTransfers: DailyReportView['warehouseTransfers'];
}

async function querySalesSummary(db: DbExecutor, startUtc: string, endUtc: string) {
  const [row, itemRow, voidRow] = await Promise.all([
    db.get<{
      paidTransactionCount: number;
      grossSalesIdr: number;
      cashSalesIdr: number;
      transferSalesIdr: number;
      qrisSalesIdr: number;
    }>(
      `
      SELECT
        COUNT(DISTINCT p.order_id) AS paidTransactionCount,
        COALESCE(SUM(p.amount_idr), 0) AS grossSalesIdr,
        COALESCE(SUM(CASE WHEN p.method = 'cash' THEN p.amount_idr ELSE 0 END), 0) AS cashSalesIdr,
        COALESCE(SUM(CASE WHEN p.method = 'transfer' THEN p.amount_idr ELSE 0 END), 0) AS transferSalesIdr,
        COALESCE(SUM(CASE WHEN p.method = 'qris' THEN p.amount_idr ELSE 0 END), 0) AS qrisSalesIdr
      FROM payments p
      WHERE p.status = 'paid' AND p.paid_at >= ? AND p.paid_at < ?
      `,
      startUtc,
      endUtc,
    ),
    db.get<{ totalItemsSold: number }>(
      `
      SELECT COALESCE(SUM(oi.quantity), 0) AS totalItemsSold
      FROM order_items oi
      JOIN payments p ON p.order_id = oi.order_id
      WHERE p.status = 'paid' AND p.paid_at >= ? AND p.paid_at < ?
      `,
      startUtc,
      endUtc,
    ),
    db.get<{ cancelledOrFailedOrderCount: number }>(
      `
      SELECT COUNT(*) AS cancelledOrFailedOrderCount
      FROM orders o
      WHERE o.status IN ('failed', 'expired', 'cancelled')
        AND o.created_at >= ? AND o.created_at < ?
      `,
      startUtc,
      endUtc,
    ),
  ]);

  return {
    paidTransactionCount: row?.paidTransactionCount ?? 0,
    cancelledOrFailedOrderCount: voidRow?.cancelledOrFailedOrderCount ?? 0,
    totalItemsSold: itemRow?.totalItemsSold ?? 0,
    grossSalesIdr: row?.grossSalesIdr ?? 0,
    cashSalesIdr: row?.cashSalesIdr ?? 0,
    transferSalesIdr: row?.transferSalesIdr ?? 0,
    qrisSalesIdr: row?.qrisSalesIdr ?? 0,
  };
}

async function queryItemsSoldByMenu(db: DbExecutor, startUtc: string, endUtc: string) {
  return db.all<DailyReportView['itemsSoldByMenu'][number]>(
    `
    SELECT
      oi.menu_code AS menuCode,
      oi.menu_name AS menuName,
      SUM(oi.quantity) AS quantitySold,
      SUM(oi.subtotal_idr) AS grossSalesIdr
    FROM order_items oi
    JOIN payments p ON p.order_id = oi.order_id
    WHERE p.status = 'paid' AND p.paid_at >= ? AND p.paid_at < ?
    GROUP BY oi.menu_code, oi.menu_name
    ORDER BY grossSalesIdr DESC, oi.menu_code ASC
    `,
    startUtc,
    endUtc,
  );
}

/**
 * Strictly counts movement_type = 'sale_usage' so warehouse transfers never inflate recipe usage.
 */
async function querySalesRecipeUsage(db: DbExecutor, startUtc: string, endUtc: string) {
  return db.all<DailyReportView['recipeUsage'][number]>(
    `
    SELECT
      i.code AS ingredientCode,
      i.name AS ingredientName,
      i.base_unit AS baseUnit,
      SUM(ABS(m.delta_quantity)) AS usedQuantityBase
    FROM stock_movements m
    JOIN ingredients i ON i.id = m.ingredient_id
    WHERE m.movement_type = 'sale_usage' AND m.created_at >= ? AND m.created_at < ?
    GROUP BY i.id, i.code, i.name, i.base_unit
    ORDER BY usedQuantityBase DESC, i.code ASC
    `,
    startUtc,
    endUtc,
  );
}

async function queryWarehouseTransfers(db: DbExecutor, startUtc: string, endUtc: string) {
  return db.all<DailyReportView['warehouseTransfers'][number]>(
    `
    SELECT
      i.code AS ingredientCode,
      i.name AS ingredientName,
      i.base_unit AS baseUnit,
      SUM(m.delta_quantity) AS transferredQuantityBase,
      COUNT(*) AS transferCount
    FROM stock_movements m
    JOIN ingredients i ON i.id = m.ingredient_id
    WHERE m.movement_type = 'transfer_in' AND m.created_at >= ? AND m.created_at < ?
    GROUP BY i.id, i.code, i.name, i.base_unit
    ORDER BY transferredQuantityBase DESC, i.code ASC
    `,
    startUtc,
    endUtc,
  );
}

export async function getDailyReport(
  db: DbExecutor,
  wibDate = getTodayWibDate(),
): Promise<DailyReportView> {
  const { startUtc, endUtc } = getWibDateRangeUtc(wibDate);
  const [
    summary,
    itemsSoldByMenu,
    recipeUsage,
    warehouseTransfers,
    detailRows,
    movementRows,
    closedShiftRows,
  ] = await Promise.all([
    querySalesSummary(db, startUtc, endUtc),
    queryItemsSoldByMenu(db, startUtc, endUtc),
    querySalesRecipeUsage(db, startUtc, endUtc),
    queryWarehouseTransfers(db, startUtc, endUtc),
    db.all<{
      receiptNumber: string;
      paidAtUtc: string;
      cashierAlias: string;
      paymentMethod: string;
      menuCode: string;
      menuName: string;
      quantity: number;
      unitPriceIdr: number;
      subtotalIdr: number;
      orderTotalIdr: number;
      kitchenStatus: string;
    }>(
      `
      SELECT
        o.receipt_number AS receiptNumber,
        p.paid_at AS paidAtUtc,
        o.cashier_alias AS cashierAlias,
        p.method AS paymentMethod,
        oi.menu_code AS menuCode,
        oi.menu_name AS menuName,
        oi.quantity,
        oi.unit_price_idr AS unitPriceIdr,
        oi.subtotal_idr AS subtotalIdr,
        o.total_idr AS orderTotalIdr,
        COALESCE(kt.status, 'waiting') AS kitchenStatus
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN kitchen_tickets kt ON kt.order_id = o.id
      WHERE p.status = 'paid' AND p.paid_at >= ? AND p.paid_at < ?
      ORDER BY p.paid_at ASC, o.id ASC, oi.id ASC
      `,
      startUtc,
      endUtc,
    ),
    db.all<{
      id: number;
      referenceCode: string;
      movementType: string;
      ingredientCode: string;
      ingredientName: string;
      location: 'warehouse' | 'operations';
      deltaQuantity: number;
      baseUnit: BaseUnit;
      balanceAfter: number;
      recordedBy: string;
      receivingSection: string | null;
      notes: string | null;
      createdAtUtc: string;
    }>(
      `
      SELECT
        m.id,
        m.reference_code AS referenceCode,
        m.movement_type AS movementType,
        i.code AS ingredientCode,
        i.name AS ingredientName,
        m.location,
        m.delta_quantity AS deltaQuantity,
        i.base_unit AS baseUnit,
        m.balance_after AS balanceAfter,
        m.recorded_by AS recordedBy,
        m.receiving_section AS receivingSection,
        m.notes,
        m.created_at AS createdAtUtc
      FROM stock_movements m
      JOIN ingredients i ON i.id = m.ingredient_id
      WHERE m.created_at >= ? AND m.created_at < ?
      ORDER BY m.created_at ASC, m.id ASC
      `,
      startUtc,
      endUtc,
    ),
    db.all<{
      shiftCode: string;
      openedBy: string;
      openedAtUtc: string;
      closedBy: string | null;
      closedAtUtc: string | null;
      openingCashIdr: number;
      closingSummaryJson: string;
    }>(
      `
      SELECT
        shift_code AS shiftCode,
        opened_by AS openedBy,
        opened_at AS openedAtUtc,
        closed_by AS closedBy,
        closed_at AS closedAtUtc,
        opening_cash_idr AS openingCashIdr,
        closing_summary_json AS closingSummaryJson
      FROM shifts
      WHERE status = 'closed' AND closed_at >= ? AND closed_at < ?
      ORDER BY closed_at ASC
      `,
      startUtc,
      endUtc,
    ),
  ]);

  const salesDetails = detailRows.map((row) => ({
    ...row,
    paidAtWib: formatUtcToWibDateTime(row.paidAtUtc),
    paymentMethodLabel: PAYMENT_METHOD_LABELS[row.paymentMethod] ?? row.paymentMethod,
  }));

  const stockMovements = movementRows.map((row) => ({
    ...row,
    movementTypeLabel: MOVEMENT_TYPE_LABELS[row.movementType] ?? row.movementType,
    createdAtWib: formatUtcToWibDateTime(row.createdAtUtc),
  }));

  const closedShifts = closedShiftRows.map((row) => ({
    shiftCode: row.shiftCode,
    openedBy: row.openedBy,
    openedAtWib: formatUtcToWibDateTime(row.openedAtUtc),
    closedBy: row.closedBy,
    closedAtWib: row.closedAtUtc ? formatUtcToWibDateTime(row.closedAtUtc) : null,
    openingCashIdr: row.openingCashIdr,
    summary: JSON.parse(row.closingSummaryJson) as ShiftSummaryMetrics,
  }));

  return {
    date: wibDate,
    timezone: 'Asia/Jakarta',
    datasetLabel: 'Data simulasi',
    metricsNotice: REPORT_METRICS_NOTICE,
    summary,
    itemsSoldByMenu,
    recipeUsage,
    warehouseTransfers,
    salesDetails,
    stockMovements,
    closedShifts,
  };
}

export async function getMonthlyReport(
  db: DbExecutor,
  wibMonth = getCurrentWibMonth(),
): Promise<MonthlyReportView> {
  const { startUtc, endUtc } = getWibMonthRangeUtc(wibMonth);
  const [summary, itemsSoldByMenu, recipeUsage, warehouseTransfers, paidOrders] = await Promise.all([
    querySalesSummary(db, startUtc, endUtc),
    queryItemsSoldByMenu(db, startUtc, endUtc),
    querySalesRecipeUsage(db, startUtc, endUtc),
    queryWarehouseTransfers(db, startUtc, endUtc),
    db.all<{
      orderId: number;
      paidAtUtc: string;
      amountIdr: number;
      itemCount: number;
    }>(
      `
      SELECT
        p.order_id AS orderId,
        p.paid_at AS paidAtUtc,
        p.amount_idr AS amountIdr,
        (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = p.order_id) AS itemCount
      FROM payments p
      WHERE p.status = 'paid' AND p.paid_at >= ? AND p.paid_at < ?
      ORDER BY p.paid_at ASC
      `,
      startUtc,
      endUtc,
    ),
  ]);

  const byDate = new Map<
    string,
    { date: string; paidTransactionCount: number; totalItemsSold: number; grossSalesIdr: number }
  >();
  for (const order of paidOrders) {
    const wibDate = formatUtcToWibDate(order.paidAtUtc);
    const current = byDate.get(wibDate) ?? {
      date: wibDate,
      paidTransactionCount: 0,
      totalItemsSold: 0,
      grossSalesIdr: 0,
    };
    current.paidTransactionCount += 1;
    current.totalItemsSold += order.itemCount;
    current.grossSalesIdr += order.amountIdr;
    byDate.set(wibDate, current);
  }

  const dailyBreakdown = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

  return {
    month: wibMonth,
    timezone: 'Asia/Jakarta',
    datasetLabel: 'Data simulasi',
    metricsNotice: REPORT_METRICS_NOTICE,
    summary: {
      activeDaysWithSales: dailyBreakdown.length,
      ...summary,
    },
    dailyBreakdown,
    itemsSoldByMenu,
    recipeUsage,
    warehouseTransfers,
  };
}
