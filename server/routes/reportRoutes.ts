import express from 'express';
import type { DbClient } from '../db/connection.js';
import { requireRole } from '../middleware/authMiddleware.js';
import {
  buildDailyDetailsWorkbook,
  buildDailySummaryWorkbook,
  buildMonthlyRecapWorkbook,
} from '../services/excelExportService.js';
import { getDailyReport, getMonthlyReport } from '../services/reportService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getCurrentWibMonth, getTodayWibDate } from '../utils/time.js';
import { parseWibDateQuery, parseWibMonthQuery } from '../utils/validation.js';

const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function createReportRouter(db: DbClient): express.Router {
  const router = express.Router();
  router.use(requireRole('owner'));

  router.get(
    '/daily',
    asyncHandler(async (req, res) => {
      const date = parseWibDateQuery(req.query.date, getTodayWibDate());
      res.json(await getDailyReport(db, date));
    }),
  );

  router.get(
    '/monthly',
    asyncHandler(async (req, res) => {
      const month = parseWibMonthQuery(req.query.month, getCurrentWibMonth());
      res.json(await getMonthlyReport(db, month));
    }),
  );

  router.get(
    '/daily/export/details',
    asyncHandler(async (req, res) => {
      const date = parseWibDateQuery(req.query.date, getTodayWibDate());
      const report = await getDailyReport(db, date);
      const buffer = await buildDailyDetailsWorkbook(report);
      res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
      res.setHeader('Content-Disposition', `attachment; filename="caflow-penjualan-detail-${date}.xlsx"`);
      res.send(buffer);
    }),
  );

  router.get(
    '/daily/export/summary',
    asyncHandler(async (req, res) => {
      const date = parseWibDateQuery(req.query.date, getTodayWibDate());
      const report = await getDailyReport(db, date);
      const buffer = await buildDailySummaryWorkbook(report);
      res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
      res.setHeader('Content-Disposition', `attachment; filename="caflow-ringkasan-harian-${date}.xlsx"`);
      res.send(buffer);
    }),
  );

  router.get(
    '/monthly/export',
    asyncHandler(async (req, res) => {
      const month = parseWibMonthQuery(req.query.month, getCurrentWibMonth());
      const report = await getMonthlyReport(db, month);
      const buffer = await buildMonthlyRecapWorkbook(report);
      res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
      res.setHeader('Content-Disposition', `attachment; filename="caflow-rekap-bulanan-${month}.xlsx"`);
      res.send(buffer);
    }),
  );

  return router;
}
