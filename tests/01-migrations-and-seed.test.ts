import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/db/connection.js';
import { runMigrations } from '../server/db/migrate.js';
import { seedDemoData } from '../server/db/seed.js';
import { listInventory } from '../server/services/inventoryService.js';
import { listMenuCatalog } from '../server/services/cashierService.js';
import { createTempDb, startTestServer } from './helpers.js';

test('Prompt 1: migrations and demo seed are idempotent and survive restart', async () => {
  const ctx = createTempDb({ seed: false });
  try {
    // Run migrations and seed twice
    const secondMigrate = runMigrations(ctx.db);
    assert.equal(secondMigrate.length, 0);

    const firstSeed = seedDemoData(ctx.db);
    assert.ok(firstSeed.ingredientsSeeded >= 1);
    assert.ok(firstSeed.menusSeeded >= 1);

    const secondSeed = seedDemoData(ctx.db);
    assert.equal(secondSeed.ingredientsSeeded, 0);
    assert.equal(secondSeed.menusSeeded, 0);

    const inventory = listInventory(ctx.db);
    const beans = inventory.find((item) => item.code === 'ING-BEANS-01');
    assert.ok(beans, 'Acceptance fixture coffee beans must exist');
    assert.equal(beans.warehouseQuantity, 2000);
    assert.equal(beans.operationsQuantity, 0);
    assert.equal(beans.baseUnit, 'g');

    const menus = listMenuCatalog(ctx.db);
    const americano = menus.find((m) => m.code === 'MNU-AMERICANO-01');
    assert.ok(americano, 'Acceptance fixture Demo Americano must exist');
    assert.equal(americano.priceIdr, 15000);
    assert.equal(americano.recipe.length, 1);
    assert.equal(americano.recipe[0].ingredientCode, 'ING-BEANS-01');
    assert.equal(americano.recipe[0].quantityBase, 18);

    // Verify HTTP health + inventory before and after simulated server restart
    const srv1 = await startTestServer(ctx.db);
    try {
      const healthRes = await fetch(`${srv1.baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = (await healthRes.json()) as { status: string; datasetLabel: string };
      assert.equal(health.status, 'ok');
      assert.equal(health.datasetLabel, 'Data simulasi');
    } finally {
      await srv1.close();
    }
    ctx.db.close();

    // Reopen same database file from disk
    const reopenedDb = openDatabase(ctx.dbPath);
    try {
      const srv2 = await startTestServer(reopenedDb);
      try {
        const invRes = await fetch(`${srv2.baseUrl}/api/inventory`);
        assert.equal(invRes.status, 200);
        const payload = (await invRes.json()) as {
          datasetLabel: string;
          items: Array<{ code: string; warehouseQuantity: number; operationsQuantity: number }>;
        };
        assert.equal(payload.datasetLabel, 'Data simulasi');
        const reloadedBeans = payload.items.find((i) => i.code === 'ING-BEANS-01');
        assert.ok(reloadedBeans);
        assert.equal(reloadedBeans.warehouseQuantity, 2000);
        assert.equal(reloadedBeans.operationsQuantity, 0);

        // Verify demo reset endpoint restores initial balances after a stock change
        const transferRes = await fetch(`${srv2.baseUrl}/api/inventory/transfers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ingredientId: beans.id,
            quantity: 500,
            unit: 'g',
            recordedBy: 'Gudang - Dimas',
            receivingSection: 'Barista',
            requestId: 'req-reset-check',
          }),
        });
        assert.equal(transferRes.status, 201);

        const resetRes = await fetch(`${srv2.baseUrl}/api/demo/reset`, { method: 'POST' });
        assert.equal(resetRes.status, 200);

        const afterResetInv = (await (await fetch(`${srv2.baseUrl}/api/inventory`)).json()) as {
          items: Array<{ code: string; warehouseQuantity: number; operationsQuantity: number }>;
        };
        const resetBeans = afterResetInv.items.find((i) => i.code === 'ING-BEANS-01')!;
        assert.equal(resetBeans.warehouseQuantity, 2000);
        assert.equal(resetBeans.operationsQuantity, 0);
      } finally {
        await srv2.close();
      }
    } finally {
      reopenedDb.close();
    }
  } finally {
    ctx.cleanup();
  }
});
