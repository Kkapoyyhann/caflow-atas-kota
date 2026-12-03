import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { resetDemoDatabase } from '../db/seed.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { formatUtcToWibDateTime, getNowUtcIso, getTodayWibDate } from '../utils/time.js';

export function createSystemRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  // Public health probe for local monitoring and CI checks.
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

  router.post('/demo/reset', requireAuth(db), requireRole('owner'), (_req, res) => {
    const summary = resetDemoDatabase(db);
    res.json({
      status: 'ok',
      message:
        'Data simulasi berhasil dikembalikan ke kondisi awal (Biji Kopi House Blend 2.000 g Gudang / 0 g Operasional).',
      ...summary,
    });
  });

  return router;
}
