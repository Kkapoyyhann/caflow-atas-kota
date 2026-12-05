import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireRole } from '../middleware/authMiddleware.js';
import {
  listInventory,
  listStockMovements,
  recordWarehouseReceipt,
  transferWarehouseToOperations,
  type ReceiptInput,
  type TransferInput,
} from '../services/inventoryService.js';
import { parseOptionalPositiveIntQuery } from '../utils/validation.js';

export function createInventoryRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  router.get('/', requireRole('owner', 'cashier', 'kitchen', 'warehouse'), (_req, res) => {
    res.json({
      datasetLabel: 'Data simulasi',
      items: listInventory(db),
    });
  });

  router.get('/movements', requireRole('owner', 'cashier', 'kitchen', 'warehouse'), (req, res) => {
    const ingredientId = parseOptionalPositiveIntQuery(req.query.ingredientId, 'ingredientId');
    const movementType = typeof req.query.movementType === 'string' ? req.query.movementType : undefined;
    const limit = parseOptionalPositiveIntQuery(req.query.limit, 'limit') ?? 100;
    res.json({
      datasetLabel: 'Data simulasi',
      movements: listStockMovements(db, { ingredientId, movementType, limit }),
    });
  });

  router.post('/receipts', requireRole('owner', 'warehouse'), (req, res) => {
    const body = (req.body ?? {}) as Partial<ReceiptInput>;
    // Force actor identity from authenticated session (anti-spoofing).
    const result = recordWarehouseReceipt(db, {
      ...(body as ReceiptInput),
      recordedBy: req.user!.displayName,
    });
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  });

  router.post('/transfers', requireRole('owner', 'kitchen', 'warehouse'), (req, res) => {
    const body = (req.body ?? {}) as Partial<TransferInput>;
    const result = transferWarehouseToOperations(db, {
      ...(body as TransferInput),
      recordedBy: req.user!.displayName,
    });
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  });

  return router;
}
