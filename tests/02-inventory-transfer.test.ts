import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listInventory,
  listStockMovements,
  recordWarehouseReceipt,
  transferWarehouseToOperations,
} from '../server/services/inventoryService.js';
import { AppError } from '../server/utils/errors.js';
import { createTempDb } from './helpers.js';

test('Prompt 2: warehouse transfer 1 kg to Barista, idempotent retry, and rejected 1,001 g', async () => {
  const ctx = await createTempDb();
  try {
    const beans = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    assert.equal(beans.warehouseQuantity, 2000);
    assert.equal(beans.operationsQuantity, 0);

    // 1. Transfer 1 kg -> Barista
    const transferRequestId = 'req-transfer-demo-001';
    const transfer = await transferWarehouseToOperations(ctx.db, {
      ingredientId: beans.id,
      quantity: 1,
      unit: 'kg',
      recordedBy: 'Gudang - Dimas',
      receivingSection: 'Barista',
      notes: 'Restock pagi bar',
      requestId: transferRequestId,
    });

    assert.equal(transfer.idempotentReplay, false);
    assert.equal(transfer.quantityBase, 1000);
    assert.equal(transfer.balances.warehouseQuantity, 1000);
    assert.equal(transfer.balances.operationsQuantity, 1000);
    assert.match(transfer.referenceCode, /^TRF-\d{8}-0001$/);
    assert.equal(transfer.movements.length, 2);

    const outMove = transfer.movements.find((m) => m.movementType === 'transfer_out')!;
    const inMove = transfer.movements.find((m) => m.movementType === 'transfer_in')!;
    assert.equal(outMove.referenceCode, transfer.referenceCode);
    assert.equal(inMove.referenceCode, transfer.referenceCode);
    assert.equal(outMove.deltaQuantity, -1000);
    assert.equal(outMove.balanceAfter, 1000);
    assert.equal(inMove.deltaQuantity, 1000);
    assert.equal(inMove.balanceAfter, 1000);
    assert.equal(outMove.receivingSection, 'Barista');
    assert.equal(inMove.receivingSection, 'Barista');
    assert.equal(outMove.recordedBy, 'Gudang - Dimas');

    // 2. Retry same requestId -> no double posting
    const movementCountBeforeRetry = (await listStockMovements(ctx.db)).length;
    const retry = await transferWarehouseToOperations(ctx.db, {
      ingredientId: beans.id,
      quantity: 1,
      unit: 'kg',
      recordedBy: 'Gudang - Dimas',
      receivingSection: 'Barista',
      requestId: transferRequestId,
    });
    assert.equal(retry.idempotentReplay, true);
    assert.equal(retry.referenceCode, transfer.referenceCode);
    assert.equal(retry.balances.warehouseQuantity, 1000);
    assert.equal(retry.balances.operationsQuantity, 1000);
    assert.equal((await listStockMovements(ctx.db)).length, movementCountBeforeRetry);

    // 3. Attempt to transfer 1,001 g -> rejected, balances and movement count unchanged
    await assert.rejects(
      () =>
        transferWarehouseToOperations(ctx.db, {
          ingredientId: beans.id,
          quantity: 1001,
          unit: 'g',
          recordedBy: 'Gudang - Dimas',
          receivingSection: 'Barista',
          requestId: 'req-transfer-overdraw-002',
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'INSUFFICIENT_WAREHOUSE_STOCK');
        assert.ok(err.fieldErrors?.quantity);
        return true;
      },
    );

    const beansAfterRejected = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    assert.equal(beansAfterRejected.warehouseQuantity, 1000);
    assert.equal(beansAfterRejected.operationsQuantity, 1000);
    assert.equal((await listStockMovements(ctx.db)).length, movementCountBeforeRetry);
  } finally {
    ctx.cleanup();
  }
});

test('Prompt 2: warehouse receipt, unit conversion, and invalid unit/fractional pcs rejection', async () => {
  const ctx = await createTempDb();
  try {
    const items = await listInventory(ctx.db);
    const beans = items.find((i) => i.code === 'ING-BEANS-01')!;
    const milk = items.find((i) => i.code === 'ING-MILK-01')!;
    const cup = items.find((i) => i.code === 'ING-CUP-01')!;

    // Receipt in liters converted once to ml
    const rcv = await recordWarehouseReceipt(ctx.db, {
      ingredientId: milk.id,
      quantity: 2.5,
      unit: 'L',
      recordedBy: 'Gudang - Dimas',
      requestId: 'req-rcv-milk-001',
    });
    assert.equal(rcv.quantityBase, 2500);
    assert.equal(rcv.balances.warehouseQuantity, 7500);

    // Retry same receipt requestId -> idempotent
    const rcvReplay = await recordWarehouseReceipt(ctx.db, {
      ingredientId: milk.id,
      quantity: 2.5,
      unit: 'L',
      recordedBy: 'Gudang - Dimas',
      requestId: 'req-rcv-milk-001',
    });
    assert.equal(rcvReplay.idempotentReplay, true);
    assert.equal(rcvReplay.balances.warehouseQuantity, 7500);

    // Incompatible unit (liter for gram ingredient)
    await assert.rejects(
      () =>
        transferWarehouseToOperations(ctx.db, {
          ingredientId: beans.id,
          quantity: 1,
          unit: 'l',
          recordedBy: 'Gudang - Dimas',
          receivingSection: 'Barista',
        }),
      (err: unknown) => err instanceof AppError && err.code === 'INCOMPATIBLE_UNIT',
    );

    // Fractional pieces rejected
    await assert.rejects(
      () =>
        transferWarehouseToOperations(ctx.db, {
          ingredientId: cup.id,
          quantity: 1.5,
          unit: 'pcs',
          recordedBy: 'Gudang - Dimas',
          receivingSection: 'Barista',
        }),
      (err: unknown) => err instanceof AppError && err.code === 'FRACTIONAL_PCS',
    );
  } finally {
    ctx.cleanup();
  }
});
