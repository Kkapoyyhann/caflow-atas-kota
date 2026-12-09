import express from 'express';
import type { DbClient } from '../db/connection.js';
import { resetDemoDatabase } from '../db/seed.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { formatUtcToWibDateTime, getNowUtcIso, getTodayWibDate } from '../utils/time.js';

export function createSystemRouter(db: DbClient): express.Router {
  const router = express.Router();

  // Public health probe for local monitoring, Vercel checks, and CI.
  router.get(
    '/health',
    asyncHandler(async (_req, res) => {
      const row = await db.get<{ ok: number }>('SELECT 1 AS ok');
      const nowUtc = getNowUtcIso();
      res.json({
        status: row?.ok === 1 ? 'ok' : 'error',
        database: db.isRemote ? 'connected (turso)' : 'connected',
        datasetLabel: 'Data simulasi',
        timezone: 'Asia/Jakarta',
        serverTimeUtc: nowUtc,
        serverTimeWib: formatUtcToWibDateTime(nowUtc),
        todayWib: getTodayWibDate(),
      });
    }),
  );

  router.post(
    '/demo/reset',
    requireAuth(db),
    requireRole('owner'),
    asyncHandler(async (_req, res) => {
      const summary = await resetDemoDatabase(db);
      res.json({
        status: 'ok',
        message:
          'Data simulasi berhasil dikembalikan ke kondisi awal (Biji Kopi House Blend 2.000 g Gudang / 0 g Operasional).',
        ...summary,
      });
    }),
  );

  return router;
}
