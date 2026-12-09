import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { listInventory, transferWarehouseToOperations } from '../server/services/inventoryService.js';
import { openShift } from '../server/services/shiftService.js';
import {
  checkoutOrder,
  confirmSimulatedPayment,
  listMenuCatalog,
} from '../server/services/cashierService.js';
import { getDailyReport, getMonthlyReport } from '../server/services/reportService.js';
import {
  buildDailyDetailsWorkbook,
  buildDailySummaryWorkbook,
  buildMonthlyRecapWorkbook,
} from '../server/services/excelExportService.js';
import { createTempDb } from './helpers.js';

test('Prompt 4: WIB daily report, midnight boundary, separation of transfers vs sales usage, and Excel cell verification', async () => {
  const ctx = await createTempDb();
  try {
    const beans = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    const americano = (await listMenuCatalog(ctx.db)).find((m) => m.code === 'MNU-AMERICANO-01')!;

    // All timestamps chosen on WIB date 2026-11-20:
    // 2026-11-20 08:00:00 WIB = 2026-11-20T01:00:00.000Z
    await transferWarehouseToOperations(
      ctx.db,
      {
        ingredientId: beans.id,
        quantity: 1,
        unit: 'kg',
        recordedBy: 'Gudang - Dimas',
        receivingSection: 'Barista',
        requestId: 'req-p4-trf-1',
      },
      '2026-11-20T01:00:00.000Z',
    );

    const shift = await openShift(
      ctx.db,
      { openedBy: 'Kasir - Nadia', openingCashIdr: 100000 },
      '2026-11-20T01:05:00.000Z',
    );

    // Two-cup Demo Americano sale paid at 2026-11-20 09:30:00 WIB (02:30:00Z)
    const order1 = await checkoutOrder(
      ctx.db,
      {
        shiftId: shift.id,
        cashierAlias: 'Kasir - Nadia',
        items: [{ menuItemId: americano.id, quantity: 2 }],
      },
      '2026-11-20T02:29:00.000Z',
    );
    await confirmSimulatedPayment(
      ctx.db,
      order1.id,
      { method: 'qris' },
      '2026-11-20T02:30:00.000Z',
    );

    // Payment just after midnight WIB: 2026-11-21 00:05:00 WIB = 2026-11-20T17:05:00.000Z
    const orderMidnight = await checkoutOrder(
      ctx.db,
      {
        shiftId: shift.id,
        cashierAlias: 'Kasir - Nadia',
        items: [{ menuItemId: americano.id, quantity: 1 }],
      },
      '2026-11-20T17:04:00.000Z',
    );
    await confirmSimulatedPayment(
      ctx.db,
      orderMidnight.id,
      { method: 'transfer' },
      '2026-11-20T17:05:00.000Z',
    );

    // 1. Check 2026-11-20 WIB report (must ONLY include the 2-cup sale, NOT the midnight sale)
    const dayReport = await getDailyReport(ctx.db, '2026-11-20');
    assert.equal(dayReport.summary.paidTransactionCount, 1);
    assert.equal(dayReport.summary.totalItemsSold, 2);
    assert.equal(dayReport.summary.grossSalesIdr, 30000);
    assert.equal(dayReport.itemsSoldByMenu.length, 1);
    assert.equal(dayReport.itemsSoldByMenu[0].quantitySold, 2);

    // Recipe usage must be 36 g ONLY; 1,000 g transfer contributes 0 to recipeUsage
    assert.equal(dayReport.recipeUsage.length, 1);
    assert.equal(dayReport.recipeUsage[0].ingredientCode, 'ING-BEANS-01');
    assert.equal(dayReport.recipeUsage[0].usedQuantityBase, 36);

    assert.equal(dayReport.warehouseTransfers.length, 1);
    assert.equal(dayReport.warehouseTransfers[0].transferredQuantityBase, 1000);

    // 2. Check midnight WIB payment landed on 2026-11-21
    const nextDayReport = await getDailyReport(ctx.db, '2026-11-21');
    assert.equal(nextDayReport.summary.paidTransactionCount, 1);
    assert.equal(nextDayReport.summary.totalItemsSold, 1);
    assert.equal(nextDayReport.summary.grossSalesIdr, 15000);
    assert.equal(nextDayReport.recipeUsage[0].usedQuantityBase, 18);

    // 3. Check empty day returns zero totals cleanly
    const emptyDayReport = await getDailyReport(ctx.db, '2026-11-19');
    assert.equal(emptyDayReport.summary.paidTransactionCount, 0);
    assert.equal(emptyDayReport.summary.totalItemsSold, 0);
    assert.equal(emptyDayReport.summary.grossSalesIdr, 0);

    // 4. Generate Excel workbooks and read them back with ExcelJS to verify exact cells
    const summaryBuf = await buildDailySummaryWorkbook(dayReport);
    const summaryWb = new ExcelJS.Workbook();
    await summaryWb.xlsx.load(summaryBuf as unknown as ArrayBuffer);

    const summarySheet = summaryWb.getWorksheet('Ringkasan Harian')!;
    const summaryMap = new Map<string, ExcelJS.CellValue>();
    summarySheet.eachRow((row) => {
      const k = row.getCell(1).value;
      if (typeof k === 'string') {
        summaryMap.set(k, row.getCell(2).value);
      }
    });
    assert.equal(summaryMap.get('Transaksi Lunas'), dayReport.summary.paidTransactionCount);
    assert.equal(summaryMap.get('Total Item Terjual'), dayReport.summary.totalItemsSold);
    assert.equal(summaryMap.get('Penjualan Kotor (Rp)'), dayReport.summary.grossSalesIdr);

    const usageSheet = summaryWb.getWorksheet('Pemakaian Bahan')!;
    assert.equal(usageSheet.getRow(5).getCell(1).value, 'ING-BEANS-01');
    assert.equal(usageSheet.getRow(5).getCell(3).value, 36);

    const transferSheet = summaryWb.getWorksheet('Transfer Gudang')!;
    assert.equal(transferSheet.getRow(5).getCell(1).value, 'ING-BEANS-01');
    assert.equal(transferSheet.getRow(5).getCell(3).value, 1000);

    const detailBuf = await buildDailyDetailsWorkbook(dayReport);
    const detailWb = new ExcelJS.Workbook();
    await detailWb.xlsx.load(detailBuf as unknown as ArrayBuffer);
    const detailSheet = detailWb.getWorksheet('Detail Penjualan')!;
    assert.equal(detailSheet.getRow(5).getCell(1).value, order1.receiptNumber);
    assert.equal(detailSheet.getRow(5).getCell(7).value, 2);
    assert.equal(detailSheet.getRow(5).getCell(9).value, 30000);

    // 5. Verify monthly recap combines both WIB days (Rp45,000, 3 cups, 54 g usage)
    const monthlyReport = await getMonthlyReport(ctx.db, '2026-11');
    assert.equal(monthlyReport.summary.activeDaysWithSales, 2);
    assert.equal(monthlyReport.summary.paidTransactionCount, 2);
    assert.equal(monthlyReport.summary.totalItemsSold, 3);
    assert.equal(monthlyReport.summary.grossSalesIdr, 45000);
    assert.equal(monthlyReport.recipeUsage[0].usedQuantityBase, 54);

    const monthlyBuf = await buildMonthlyRecapWorkbook(monthlyReport);
    const monthlyWb = new ExcelJS.Workbook();
    await monthlyWb.xlsx.load(monthlyBuf as unknown as ArrayBuffer);
    const recapSheet = monthlyWb.getWorksheet('Rekap Bulanan')!;
    const recapMap = new Map<string, ExcelJS.CellValue>();
    recapSheet.eachRow((row) => {
      const k = row.getCell(1).value;
      if (typeof k === 'string') {
        recapMap.set(k, row.getCell(2).value);
      }
    });
    assert.equal(recapMap.get('Penjualan Kotor (Rp)'), 45000);
    assert.equal(recapMap.get('Total Item Terjual'), 3);
  } finally {
    ctx.cleanup();
  }
});
