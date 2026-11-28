import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { openDatabase } from '../server/db/connection.js';
import { getTodayWibDate } from '../server/utils/time.js';
import { createTempDb, startTestServer } from './helpers.js';

async function postJson(baseUrl: string, pathname: string, body: unknown) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

test('Prompt 6: full HTTP scenario, concurrent last-portion checkout, and restart persistence', async () => {
  const ctx = createTempDb();
  let srv: Awaited<ReturnType<typeof startTestServer>> | null = null;
  try {
    srv = await startTestServer(ctx.db);
    // 1. Read catalog & inventory over HTTP
    const invRes = await fetch(`${srv.baseUrl}/api/inventory`);
    const invJson = (await invRes.json()) as {
      items: Array<{ id: number; code: string; warehouseQuantity: number; operationsQuantity: number }>;
    };
    const beans = invJson.items.find((i) => i.code === 'ING-BEANS-01')!;
    const menuRes = await fetch(`${srv.baseUrl}/api/menus`);
    const menuJson = (await menuRes.json()) as {
      menus: Array<{ id: number; code: string; priceIdr: number }>;
    };
    const americano = menuJson.menus.find((m) => m.code === 'MNU-AMERICANO-01')!;

    // 2. Transfer 1 kg of beans to Barista + verify rejected 1,001 g transfer
    const trf1 = await postJson(srv.baseUrl, '/api/inventory/transfers', {
      ingredientId: beans.id,
      quantity: 1,
      unit: 'kg',
      recordedBy: 'Gudang - Dimas',
      receivingSection: 'Barista',
      requestId: 'http-trf-001',
    });
    assert.equal(trf1.status, 201);

    const trfOver = await postJson(srv.baseUrl, '/api/inventory/transfers', {
      ingredientId: beans.id,
      quantity: 1001,
      unit: 'g',
      recordedBy: 'Gudang - Dimas',
      receivingSection: 'Barista',
      requestId: 'http-trf-over',
    });
    assert.equal(trfOver.status, 400);

    // 3. Open shift, checkout 2 Demo Americanos, confirm payment twice (idempotent), advance kitchen
    const shiftRes = await postJson(srv.baseUrl, '/api/shifts/open', {
      openedBy: 'Kasir - Nadia',
      openingCashIdr: 150000,
    });
    assert.equal(shiftRes.status, 201);
    const shiftId = (shiftRes.data.shift as { id: number }).id;

    const checkoutRes = await postJson(srv.baseUrl, '/api/orders/checkout', {
      shiftId,
      cashierAlias: 'Kasir - Nadia',
      items: [{ menuItemId: americano.id, quantity: 2 }],
    });
    assert.equal(checkoutRes.status, 201);
    const orderId = (checkoutRes.data.order as { id: number }).id;

    const confirm1 = await postJson(srv.baseUrl, `/api/payments/${orderId}/confirm`, {
      method: 'cash',
      cashReceivedIdr: 50000,
    });
    assert.equal(confirm1.status, 200);
    assert.equal(confirm1.data.idempotentReplay, false);

    const confirm2 = await postJson(srv.baseUrl, `/api/payments/${orderId}/confirm`, {
      method: 'cash',
      cashReceivedIdr: 50000,
    });
    assert.equal(confirm2.status, 200);
    assert.equal(confirm2.data.idempotentReplay, true);

    const ticketId = (
      (confirm1.data.order as { kitchenTicket: { id: number } }).kitchenTicket
    ).id;
    const adv = await fetch(`${srv.baseUrl}/api/kitchen/tickets/${ticketId}/advance`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actedBy: 'Barista - Raka' }),
    });
    assert.equal(adv.status, 200);

    // 4. Download daily summary Excel via HTTP and confirm cell totals
    const todayWib = getTodayWibDate();
    const xlsxRes = await fetch(
      `${srv.baseUrl}/api/reports/daily/export/summary?date=${encodeURIComponent(todayWib)}`,
    );
    assert.equal(xlsxRes.status, 200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
    const summarySheet = wb.getWorksheet('Ringkasan Harian')!;
    let grossFromExcel: unknown;
    summarySheet.eachRow((row) => {
      if (row.getCell(1).value === 'Penjualan Kotor (Rp)') {
        grossFromExcel = row.getCell(2).value;
      }
    });
    assert.equal(grossFromExcel, 30000);

    // 5. Concurrent checkout race for the LAST available portion (18 g remaining)
    // Reserve 53 cups first (53 * 18 = 954 g) -> wait: 964 g on hand -> 53 cups = 954 g leaves 10 g (<18 g)!
    // So reserve 52 cups (52 * 18 = 936 g), leaving 28 g available = EXACTLY 1 Americano portion left!
    const bulkCheckout = await postJson(srv.baseUrl, '/api/orders/checkout', {
      shiftId,
      cashierAlias: 'Kasir - Nadia',
      items: [{ menuItemId: americano.id, quantity: 52 }],
    });
    assert.equal(bulkCheckout.status, 201);

    const [raceA, raceB] = await Promise.all([
      postJson(srv.baseUrl, '/api/orders/checkout', {
        shiftId,
        cashierAlias: 'Kasir - A',
        items: [{ menuItemId: americano.id, quantity: 1 }],
      }),
      postJson(srv.baseUrl, '/api/orders/checkout', {
        shiftId,
        cashierAlias: 'Kasir - B',
        items: [{ menuItemId: americano.id, quantity: 1 }],
      }),
    ]);

    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409], 'Exactly one concurrent checkout may win the final portion');

    // Release pending orders so balances return to clean 964 g state before restart check
    const winnerId = (
      (raceA.status === 201 ? raceA.data.order : raceB.data.order) as { id: number }
    ).id;
    await postJson(srv.baseUrl, `/api/payments/${winnerId}/fail`, { reason: 'cancelled' });
    await postJson(
      srv.baseUrl,
      `/api/payments/${(bulkCheckout.data.order as { id: number }).id}/fail`,
      { reason: 'cancelled' },
    );

    // 6. Restart server + reopen SQLite file and confirm persistence
    await srv.close();
    srv = null;
    ctx.db.close();

    const reopenedDb = openDatabase(ctx.dbPath);
    try {
      srv = await startTestServer(reopenedDb);
      const afterRestartInv = (await (await fetch(`${srv.baseUrl}/api/inventory`)).json()) as {
        items: Array<{
          code: string;
          warehouseQuantity: number;
          operationsQuantity: number;
          reservedQuantity: number;
        }>;
      };
      const reloadedBeans = afterRestartInv.items.find((i) => i.code === 'ING-BEANS-01')!;
      assert.equal(reloadedBeans.warehouseQuantity, 1000);
      assert.equal(reloadedBeans.operationsQuantity, 964);
      assert.equal(reloadedBeans.reservedQuantity, 0);

      const afterRestartReport = (await (
        await fetch(`${srv.baseUrl}/api/reports/daily?date=${encodeURIComponent(todayWib)}`)
      ).json()) as {
        summary: { paidTransactionCount: number; totalItemsSold: number; grossSalesIdr: number };
        recipeUsage: Array<{ ingredientCode: string; usedQuantityBase: number }>;
      };
      assert.equal(afterRestartReport.summary.paidTransactionCount, 1);
      assert.equal(afterRestartReport.summary.totalItemsSold, 2);
      assert.equal(afterRestartReport.summary.grossSalesIdr, 30000);
      assert.equal(afterRestartReport.recipeUsage[0].usedQuantityBase, 36);
    } finally {
      if (srv) {
        await srv.close();
        srv = null;
      }
      reopenedDb.close();
    }
  } finally {
    if (srv) {
      await srv.close();
    }
    ctx.cleanup();
  }
});
