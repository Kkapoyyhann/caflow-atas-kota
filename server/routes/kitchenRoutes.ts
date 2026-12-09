import express from 'express';
import type { DbClient } from '../db/connection.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { advanceKitchenTicket, listKitchenTickets } from '../services/kitchenService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePositiveIntParam } from '../utils/validation.js';

export function createKitchenRouter(db: DbClient): express.Router {
  const router = express.Router();

  router.get(
    '/tickets',
    requireRole('owner', 'cashier', 'kitchen'),
    asyncHandler(async (req, res) => {
      const includeCompleted = req.query.includeCompleted !== 'false';
      res.json({
        tickets: await listKitchenTickets(db, { includeCompleted }),
      });
    }),
  );

  router.patch(
    '/tickets/:id/advance',
    requireRole('owner', 'kitchen'),
    asyncHandler(async (req, res) => {
      const ticketId = parsePositiveIntParam(req.params.id, 'ticketId');
      const body = (req.body ?? {}) as { targetStatus?: unknown };
      const ticket = await advanceKitchenTicket(db, ticketId, {
        actedBy: req.user!.displayName,
        targetStatus: body.targetStatus,
      });
      res.json({ ticket });
    }),
  );

  return router;
}
