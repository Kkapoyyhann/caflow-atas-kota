import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireRole } from '../middleware/authMiddleware.js';
import {
  cancelOrFailPayment,
  checkoutOrder,
  confirmSimulatedPayment,
  getOrderDetail,
  listMenuCatalog,
  listPendingOrders,
} from '../services/cashierService.js';
import { AppError } from '../utils/errors.js';
import { parseOptionalPositiveIntQuery, parsePositiveIntParam } from '../utils/validation.js';

export function createCashierRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  router.get('/menus', requireRole('owner', 'cashier', 'kitchen'), (_req, res) => {
    res.json({
      datasetLabel: 'Data simulasi',
      menus: listMenuCatalog(db),
    });
  });

  router.get('/orders/pending', requireRole('owner', 'cashier'), (req, res) => {
    const shiftId = parseOptionalPositiveIntQuery(req.query.shiftId, 'shiftId');
    const actor = { userId: req.user!.id, role: req.user!.role };
    res.json({ orders: listPendingOrders(db, shiftId, actor) });
  });

  router.get('/orders/:id', requireRole('owner', 'cashier'), (req, res) => {
    const orderId = parsePositiveIntParam(req.params.id, 'orderId');
    const actor = { userId: req.user!.id, role: req.user!.role };
    const order = getOrderDetail(db, orderId, actor);
    if (!order) {
      throw new AppError(404, 'Pesanan tidak ditemukan.', 'ORDER_NOT_FOUND');
    }
    res.json({ order });
  });

  router.post('/orders/checkout', requireRole('owner', 'cashier'), (req, res) => {
    const body = (req.body ?? {}) as {
      shiftId?: number;
      items?: Array<{ menuItemId: unknown; quantity: unknown; notes?: unknown }>;
    };
    const order = checkoutOrder(db, {
      shiftId: body.shiftId,
      items: body.items ?? [],
      cashierAlias: req.user!.displayName,
      createdByUserId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.status(201).json({ order });
  });

  router.post('/payments/:orderId/confirm', requireRole('owner', 'cashier'), (req, res) => {
    const orderId = parsePositiveIntParam(req.params.orderId, 'orderId');
    const actor = { userId: req.user!.id, role: req.user!.role };
    const result = confirmSimulatedPayment(db, orderId, req.body ?? {}, undefined, actor);
    res.status(200).json(result);
  });

  router.post('/payments/:orderId/fail', requireRole('owner', 'cashier'), (req, res) => {
    const orderId = parsePositiveIntParam(req.params.orderId, 'orderId');
    const actor = { userId: req.user!.id, role: req.user!.role };
    const result = cancelOrFailPayment(db, orderId, req.body ?? {}, undefined, actor);
    res.status(200).json(result);
  });

  return router;
}
