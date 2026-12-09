import test from 'node:test';
import assert from 'node:assert/strict';
import { listInventory, transferWarehouseToOperations } from '../server/services/inventoryService.js';
import { closeShift, getShiftById, openShift } from '../server/services/shiftService.js';
import {
  cancelOrFailPayment,
  checkoutOrder,
  confirmSimulatedPayment,
  listMenuCatalog,
  listPendingOrders,
} from '../server/services/cashierService.js';
import { advanceKitchenTicket, listKitchenTickets } from '../server/services/kitchenService.js';
import { AppError } from '../server/utils/errors.js';
import { createTempDb } from './helpers.js';

test('Prompt 3: cashier reservation, simulated payment idempotency, kitchen transitions, and failed payment release', async () => {
  const ctx = await createTempDb();
  try {
    const beans = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    const americano = (await listMenuCatalog(ctx.db)).find((m) => m.code === 'MNU-AMERICANO-01')!;

    // Transfer 1 kg of beans to Barista -> 1,000 g warehouse / 1,000 g operations
    await transferWarehouseToOperations(ctx.db, {
      ingredientId: beans.id,
      quantity: 1,
      unit: 'kg',
      recordedBy: 'Gudang - Dimas',
      receivingSection: 'Barista',
      requestId: 'req-p3-trf-1',
    });

    // Open shift
    const shift = await openShift(ctx.db, { openedBy: 'Kasir - Nadia', openingCashIdr: 200000 });

    // Checkout 2 Demo Americanos
    const order = await checkoutOrder(ctx.db, {
      shiftId: shift.id,
      cashierAlias: 'Kasir - Nadia',
      items: [{ menuItemId: americano.id, quantity: 2, notes: 'Less ice' }],
    });
    assert.equal(order.totalIdr, 30000);
    assert.equal(order.status, 'pending_payment');
    assert.equal((await listPendingOrders(ctx.db, shift.id)).length, 1);

    // Before payment: 36 g reserved, 964 g available, 1,000 g on hand in operations
    const beansPending = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    assert.equal(beansPending.reservedQuantity, 36);
    assert.equal(beansPending.availableOperationsQuantity, 964);
    assert.equal(beansPending.operationsQuantity, 1000);
    assert.equal(beansPending.warehouseQuantity, 1000);

    // Cannot close shift while payment is pending
    await assert.rejects(
      () => closeShift(ctx.db, shift.id, { closedBy: 'Kasir - Nadia' }),
      (err: unknown) => err instanceof AppError && err.code === 'PENDING_PAYMENTS_EXIST',
    );

    // Insufficient cash rejected
    await assert.rejects(
      () =>
        confirmSimulatedPayment(ctx.db, order.id, {
          method: 'cash',
          cashReceivedIdr: 25000,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'INSUFFICIENT_CASH',
    );

    // Confirm simulated cash payment (Rp50,000 -> Rp20,000 change)
    const paid = await confirmSimulatedPayment(ctx.db, order.id, {
      method: 'cash',
      cashReceivedIdr: 50000,
    });
    assert.equal(paid.idempotentReplay, false);
    assert.equal(paid.order.status, 'paid');
    assert.equal(paid.order.payment.changeIdr, 20000);
    assert.ok(paid.order.kitchenTicket);
    assert.equal(paid.order.kitchenTicket.status, 'waiting');

    // After payment: 0 g reserved, 964 g on hand in operations, 1,000 g warehouse, 1 ticket
    const beansPaid = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    assert.equal(beansPaid.reservedQuantity, 0);
    assert.equal(beansPaid.operationsQuantity, 964);
    assert.equal(beansPaid.availableOperationsQuantity, 964);
    assert.equal(beansPaid.warehouseQuantity, 1000);
    assert.equal((await listKitchenTickets(ctx.db)).length, 1);

    // Repeat payment confirmation -> idempotent, zero extra usage or tickets
    const paidReplay = await confirmSimulatedPayment(ctx.db, order.id, {
      method: 'cash',
      cashReceivedIdr: 50000,
    });
    assert.equal(paidReplay.idempotentReplay, true);
    assert.equal((await listKitchenTickets(ctx.db)).length, 1);
    assert.equal(
      (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!.operationsQuantity,
      964,
    );

    // Advance kitchen ticket strictly Menunggu -> Diproses -> Siap -> Selesai
    const ticketId = paid.order.kitchenTicket.id;
    await assert.rejects(
      () => advanceKitchenTicket(ctx.db, ticketId, { actedBy: 'Barista - Raka', targetStatus: 'ready' }),
      (err: unknown) => err instanceof AppError && err.code === 'INVALID_STATUS_TRANSITION',
    );

    const t1 = await advanceKitchenTicket(ctx.db, ticketId, { actedBy: 'Barista - Raka' });
    assert.equal(t1.status, 'preparing');
    assert.equal(t1.transitions.preparingBy, 'Barista - Raka');

    const t2 = await advanceKitchenTicket(ctx.db, ticketId, { actedBy: 'Barista - Raka' });
    assert.equal(t2.status, 'ready');
    assert.equal(t2.transitions.readyBy, 'Barista - Raka');

    const t3 = await advanceKitchenTicket(ctx.db, ticketId, { actedBy: 'Kasir - Nadia' });
    assert.equal(t3.status, 'completed');
    assert.equal(t3.transitions.completedBy, 'Kasir - Nadia');

    // Stock remains completely untouched by kitchen updates
    const beansAfterKitchen = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    assert.equal(beansAfterKitchen.operationsQuantity, 964);
    assert.equal(beansAfterKitchen.warehouseQuantity, 1000);

    // Failed payment releases reservation and creates zero revenue & zero tickets
    const failedOrder = await checkoutOrder(ctx.db, {
      shiftId: shift.id,
      cashierAlias: 'Kasir - Nadia',
      items: [{ menuItemId: americano.id, quantity: 1 }],
    });
    assert.equal((await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!.reservedQuantity, 18);

    const released = await cancelOrFailPayment(ctx.db, failedOrder.id, { reason: 'failed' });
    assert.equal(released.order.status, 'failed');
    const beansAfterRelease = (await listInventory(ctx.db)).find((i) => i.code === 'ING-BEANS-01')!;
    assert.equal(beansAfterRelease.reservedQuantity, 0);
    assert.equal(beansAfterRelease.availableOperationsQuantity, 964);
    assert.equal(beansAfterRelease.operationsQuantity, 964);
    assert.equal((await listKitchenTickets(ctx.db)).length, 1);

    // Close shift and verify stored closing summary snapshot
    const closedShift = await closeShift(ctx.db, shift.id, {
      closedBy: 'Kasir - Nadia',
      actualCashIdr: 230000,
      notes: 'Tutup shift demo',
    });
    assert.equal(closedShift.status, 'closed');
    assert.equal(closedShift.summary.paidOrderCount, 1);
    assert.equal(closedShift.summary.totalItemsSold, 2);
    assert.equal(closedShift.summary.grossSalesIdr, 30000);
    assert.equal(closedShift.summary.expectedCashIdr, 230000);
    assert.equal(closedShift.summary.cashDifferenceIdr, 0);

    const reopenedView = (await getShiftById(ctx.db, shift.id))!;
    assert.deepEqual(reopenedView.summary, closedShift.summary);
  } finally {
    ctx.cleanup();
  }
});
