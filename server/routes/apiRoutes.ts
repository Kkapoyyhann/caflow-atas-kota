import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { resetDemoDatabase } from '../db/seed.js';
import {
  listInventory,
  listStockMovements,
  recordWarehouseReceipt,
  transferWarehouseToOperations,
} from '../services/inventoryService.js';
import { closeShift, getOpenShift, listShifts, openShift } from '../services/shiftService.js';
import {
  cancelOrFailPayment,
  checkoutOrder,
  confirmSimulatedPayment,
  getOrderDetail,
  listMenuCatalog,
  listPendingOrders,
} from '../services/cashierService.js';
import { advanceKitchenTicket, listKitchenTickets } from '../services/kitchenService.js';
import { getDailyReport, getMonthlyReport } from '../services/reportService.js';
import {
  buildDailyDetailsWorkbook,
  buildDailySummaryWorkbook,
  buildMonthlyRecapWorkbook,
} from '../services/excelExportService.js';
import { AppError } from '../utils/errors.js';
import { formatUtcToWibDateTime, getCurrentWibMonth, getNowUtcIso, getTodayWibDate } from '../utils/time.js';

function parsePositiveIntParam(raw: string, label: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, `Parameter ${label} tidak valid.`, 'INVALID_PARAM');
  }
  return num;
}

export function createApiRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    const row = db.prepare('SELECT 1 AS ok').get() as { ok: number };
    const nowUtc = getNowUtcIso();
    res.json({
      status: row.ok === 1 ? 'ok' : 'error',
      database: 'connected',
      datasetLabel: 'Data simulasi',
      timezone: 'Asia/Jakarta',
      serverTimeUtc: nowUtc,
      serverTimeWib: formatUtcToWibDateTime(nowUtc),
      todayWib: getTodayWibDate(),
    });
  });

  router.post('/demo/reset', (_req, res) => {
    const summary = resetDemoDatabase(db);
    res.json({
      status: 'ok',
      message:
        'Data simulasi berhasil dikembalikan ke kondisi awal (Biji Kopi House Blend 2.000 g Gudang / 0 g Operasional).',
      ...summary,
    });
  });

  // --- Inventory & Stock Movements ---
  router.get('/inventory', (_req, res) => {
    res.json({
      datasetLabel: 'Data simulasi',
      items: listInventory(db),
    });
  });

  router.get('/inventory/movements', (req, res) => {
    const ingredientId = req.query.ingredientId ? Number(req.query.ingredientId) : undefined;
    const movementType = typeof req.query.movementType === 'string' ? req.query.movementType : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    res.json({
      datasetLabel: 'Data simulasi',
      movements: listStockMovements(db, { ingredientId, movementType, limit }),
    });
  });

  router.post('/inventory/receipts', (req, res) => {
    const result = recordWarehouseReceipt(db, req.body ?? {});
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  });

  router.post('/inventory/transfers', (req, res) => {
    const result = transferWarehouseToOperations(db, req.body ?? {});
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  });

  // --- Shifts ---
  router.get('/shifts', (_req, res) => {
    res.json({
      activeShift: getOpenShift(db),
      shifts: listShifts(db),
    });
  });

  router.post('/shifts/open', (req, res) => {
    const shift = openShift(db, req.body ?? {});
    res.status(201).json({ shift });
  });

  router.post('/shifts/:id/close', (req, res) => {
    const shiftId = parsePositiveIntParam(req.params.id, 'shiftId');
    const shift = closeShift(db, shiftId, req.body ?? {});
    res.json({ shift });
  });

  // --- Menu Catalog, Checkout & Simulated Payments ---
  router.get('/menus', (_req, res) => {
    res.json({
      datasetLabel: 'Data simulasi',
      menus: listMenuCatalog(db),
    });
  });

  router.get('/orders/pending', (req, res) => {
    const shiftId = req.query.shiftId ? Number(req.query.shiftId) : undefined;
    res.json({ orders: listPendingOrders(db, shiftId) });
  });

  router.get('/orders/:id', (req, res) => {
    const orderId = parsePositiveIntParam(req.params.id, 'orderId');
    const order = getOrderDetail(db, orderId);
    if (!order) {
      throw new AppError(404, 'Pesanan tidak ditemukan.', 'ORDER_NOT_FOUND');
    }
    res.json({ order });
  });

  router.post('/orders/checkout', (req, res) => {
    const order = checkoutOrder(db, req.body ?? {});
    res.status(201).json({ order });
  });

  router.post('/payments/:orderId/confirm', (req, res) => {
    const orderId = parsePositiveIntParam(req.params.orderId, 'orderId');
    const result = confirmSimulatedPayment(db, orderId, req.body ?? {});
    res.status(200).json(result);
  });

  router.post('/payments/:orderId/fail', (req, res) => {
    const orderId = parsePositiveIntParam(req.params.orderId, 'orderId');
    const result = cancelOrFailPayment(db, orderId, req.body ?? {});
    res.status(200).json(result);
  });

  // --- Kitchen Queue ---
  router.get('/kitchen/tickets', (req, res) => {
    const includeCompleted = req.query.includeCompleted !== 'false';
    res.json({
      tickets: listKitchenTickets(db, { includeCompleted }),
    });
  });

  router.patch('/kitchen/tickets/:id/advance', (req, res) => {
    const ticketId = parsePositiveIntParam(req.params.id, 'ticketId');
    const ticket = advanceKitchenTicket(db, ticketId, req.body ?? {});
    res.json({ ticket });
  });

  // --- Owner Reports & Excel Downloads ---
  router.get('/reports/daily', (req, res) => {
    const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : getTodayWibDate();
    res.json(getDailyReport(db, date));
  });

  router.get('/reports/monthly', (req, res) => {
    const month =
      typeof req.query.month === 'string' && req.query.month ? req.query.month : getCurrentWibMonth();
    res.json(getMonthlyReport(db, month));
  });

  router.get('/reports/daily/export/details', async (req, res, next) => {
    try {
      const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : getTodayWibDate();
      const report = getDailyReport(db, date);
      const buffer = await buildDailyDetailsWorkbook(report);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="caflow-penjualan-detail-${date}.xlsx"`,
      );
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get('/reports/daily/export/summary', async (req, res, next) => {
    try {
      const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : getTodayWibDate();
      const report = getDailyReport(db, date);
      const buffer = await buildDailySummaryWorkbook(report);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="caflow-ringkasan-harian-${date}.xlsx"`,
      );
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get('/reports/monthly/export', async (req, res, next) => {
    try {
      const month =
        typeof req.query.month === 'string' && req.query.month ? req.query.month : getCurrentWibMonth();
      const report = getMonthlyReport(db, month);
      const buffer = await buildMonthlyRecapWorkbook(report);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="caflow-rekap-bulanan-${month}.xlsx"`,
      );
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
