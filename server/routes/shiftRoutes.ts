import express from 'express';
import type { DbClient } from '../db/connection.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { closeShift, getOpenShift, listShifts, openShift } from '../services/shiftService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePositiveIntParam } from '../utils/validation.js';

export function createShiftRouter(db: DbClient): express.Router {
  const router = express.Router();

  router.get(
    '/',
    requireRole('owner', 'cashier'),
    asyncHandler(async (_req, res) => {
      const [activeShift, shifts] = await Promise.all([getOpenShift(db), listShifts(db)]);
      res.json({ activeShift, shifts });
    }),
  );

  router.post(
    '/open',
    requireRole('owner', 'cashier'),
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as { openingCashIdr?: unknown };
      const shift = await openShift(db, {
        openingCashIdr: body.openingCashIdr,
        openedBy: req.user!.displayName,
        openedByUserId: req.user!.id,
      });
      res.status(201).json({ shift });
    }),
  );

  router.post(
    '/:id/close',
    requireRole('owner', 'cashier'),
    asyncHandler(async (req, res) => {
      const shiftId = parsePositiveIntParam(req.params.id, 'shiftId');
      const body = (req.body ?? {}) as { actualCashIdr?: unknown; notes?: unknown };
      const shift = await closeShift(db, shiftId, {
        actualCashIdr: body.actualCashIdr,
        notes: body.notes,
        closedBy: req.user!.displayName,
        closedByUserId: req.user!.id,
        actorRole: req.user!.role,
      });
      res.json({ shift });
    }),
  );

  return router;
}
