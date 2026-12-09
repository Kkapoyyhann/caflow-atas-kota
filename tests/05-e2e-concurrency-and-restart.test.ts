import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { openDatabase } from '../server/db/connection.js';
import { getTodayWibDate } from '../server/utils/time.js';
import { createAuthenticatedClient, createTempDb, startTestServer } from './helpers.js';

test('Prompt 6: full HTTP scenario, concurrent last-portion checkout, and restart persistence', async () => {
  const ctx = await createTempDb();
  let srv: Awaited<ReturnType<typeof startTestServer>> | null = null;
  try {
    srv = await startTestServer(ctx.db);
    const owner = await createAuthenticatedClient(srv.baseUrl, 'owner', 'caflow-owner');

    // 1. Read catalog & inventory over HTTP
    const invRes = await owner.fetch('/api/inventory');
    const invJson = (await invRes.json()) as {
      items: Array<{ id: number; code: string; warehouseQuantity: number; operationsQuantity: number }>;
    };
    const beans = invJson.items.find((i) => i.code === 'ING-BEANS-01')!;
    const menuRes = await owner.fetch('/api/menus');
    const menuJson = (await menuRes.json()) as {
      menus: Array<{ id: number; code: string; priceIdr: number }>;
    };
    const americano = menuJson.menus.find((m) => m.code === 'MNU-AMERICANO-01')!;

    // 2. Transfer 1 kg of beans to Barista + verify rejected 1,001 g transfer
    const trf1 = await owner.postJson('/api/inventory/transfers', {
      ingredientId: beans.id,
      quantity: 1,
      unit: 'kg',
      receivingSection: 'Barista',
      requestId: 'http-trf-001',
    });
    assert.equal(trf1.status, 201);

    const trfOver = await owner.postJson('/api/inventory/transfers', {
      ingredientId: beans.id,
      quantity: 1001,
      unit: 'g',
      receivingSection: 'Barista',
      requestId: 'http-trf-over',
    });
    assert.equal(trfOver.status, 400);

    // 3. Open shift, checkout 2 Demo Americanos, confirm payment twice (idempotent), advance kitchen
    const shiftRes = await owner.postJson('/api/shifts/open', {
      openingCashIdr: 150000,
    });
    assert.equal(shiftRes.status, 201);
    const shiftId = (shiftRes.data.shift as { id: number }).id;

    const checkoutRes = await owner.postJson('/api/orders/checkout', {
      shiftId,
      items: [{ menuItemId: americano.id, quantity: 2 }],
    });
    assert.equal(checkoutRes.status, 201);
    const orderId = (checkoutRes.data.order as { id: number }).id;

    const confirm1 = await owner.postJson(`/api/payments/${orderId}/confirm`, {
      method: 'cash',
      cashReceivedIdr: 50000,
    });
    assert.equal(confirm1.status, 200);
    assert.equal(confirm1.data.idempotentReplay, false);

    const confirm2 = await owner.postJson(`/api/payments/${orderId}/confirm`, {
      method: 'cash',
      cashReceivedIdr: 50000,
    });
    assert.equal(confirm2.status, 200);
    assert.equal(confirm2.data.idempotentReplay, true);

    const ticketId = (
      (confirm1.data.order as { kitchenTicket: { id: number } }).kitchenTicket
    ).id;
    const adv = await owner.patchJson(`/api/kitchen/tickets/${ticketId}/advance`, {});
    assert.equal(adv.status, 200);

    // 4. Download daily summary Excel via HTTP and confirm cell totals
    const todayWib = getTodayWibDate();
    const xlsxRes = await owner.fetch(
      `/api/reports/daily/export/summary?date=${encodeURIComponent(todayWib)}`,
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
    const bulkCheckout = await owner.postJson('/api/orders/checkout', {
      shiftId,
      items: [{ menuItemId: americano.id, quantity: 52 }],
    });
    assert.equal(bulkCheckout.status, 201);

    const [raceA, raceB] = await Promise.all([
      owner.postJson('/api/orders/checkout', {
        shiftId,
        items: [{ menuItemId: americano.id, quantity: 1 }],
      }),
      owner.postJson('/api/orders/checkout', {
        shiftId,
        items: [{ menuItemId: americano.id, quantity: 1 }],
      }),
    ]);

    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409], 'Exactly one concurrent checkout may win the final portion');

    // Release pending orders so balances return to clean 964 g state before restart check
    const winnerId = (
      (raceA.status === 201 ? raceA.data.order : raceB.data.order) as { id: number }
    ).id;
    await owner.postJson(`/api/payments/${winnerId}/fail`, { reason: 'cancelled' });
    await owner.postJson(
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
      // Reuse the persisted owner session cookie across server restart!
      const afterRestartInv = (await (
        await fetch(`${srv.baseUrl}/api/inventory`, { headers: { Cookie: owner.cookieHeader } })
      ).json()) as {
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
        await fetch(`${srv.baseUrl}/api/reports/daily?date=${encodeURIComponent(todayWib)}`, {
          headers: { Cookie: owner.cookieHeader },
        })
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
