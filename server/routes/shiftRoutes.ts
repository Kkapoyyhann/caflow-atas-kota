import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireRole } from '../middleware/authMiddleware.js';
import { closeShift, getOpenShift, listShifts, openShift } from '../services/shiftService.js';
import { parsePositiveIntParam } from '../utils/validation.js';

export function createShiftRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  router.get('/', requireRole('owner', 'cashier'), (_req, res) => {
    res.json({
      activeShift: getOpenShift(db),
      shifts: listShifts(db),
    });
  });

  router.post('/open', requireRole('owner', 'cashier'), (req, res) => {
    const body = (req.body ?? {}) as { openingCashIdr?: unknown };
    const shift = openShift(db, {
      openingCashIdr: body.openingCashIdr,
      openedBy: req.user!.displayName,
      openedByUserId: req.user!.id,
    });
    res.status(201).json({ shift });
  });

  router.post('/:id/close', requireRole('owner', 'cashier'), (req, res) => {
    const shiftId = parsePositiveIntParam(req.params.id, 'shiftId');
    const body = (req.body ?? {}) as { actualCashIdr?: unknown; notes?: unknown };
    const shift = closeShift(db, shiftId, {
      actualCashIdr: body.actualCashIdr,
      notes: body.notes,
      closedBy: req.user!.displayName,
      closedByUserId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json({ shift });
  });

  return router;
}
