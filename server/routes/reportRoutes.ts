import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireRole } from '../middleware/authMiddleware.js';
import {
  buildDailyDetailsWorkbook,
  buildDailySummaryWorkbook,
  buildMonthlyRecapWorkbook,
} from '../services/excelExportService.js';
import { getDailyReport, getMonthlyReport } from '../services/reportService.js';
import { getCurrentWibMonth, getTodayWibDate } from '../utils/time.js';
import { parseWibDateQuery, parseWibMonthQuery } from '../utils/validation.js';

const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function createReportRouter(db: DatabaseSync): express.Router {
  const router = express.Router();
  router.use(requireRole('owner'));

  router.get('/daily', (req, res) => {
    const date = parseWibDateQuery(req.query.date, getTodayWibDate());
    res.json(getDailyReport(db, date));
  });

  router.get('/monthly', (req, res) => {
    const month = parseWibMonthQuery(req.query.month, getCurrentWibMonth());
    res.json(getMonthlyReport(db, month));
  });

  router.get('/daily/export/details', async (req, res, next) => {
    try {
      const date = parseWibDateQuery(req.query.date, getTodayWibDate());
      const report = getDailyReport(db, date);
      const buffer = await buildDailyDetailsWorkbook(report);
      res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
      res.setHeader('Content-Disposition', `attachment; filename="caflow-penjualan-detail-${date}.xlsx"`);
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get('/daily/export/summary', async (req, res, next) => {
    try {
      const date = parseWibDateQuery(req.query.date, getTodayWibDate());
      const report = getDailyReport(db, date);
      const buffer = await buildDailySummaryWorkbook(report);
      res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
      res.setHeader('Content-Disposition', `attachment; filename="caflow-ringkasan-harian-${date}.xlsx"`);
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get('/monthly/export', async (req, res, next) => {
    try {
      const month = parseWibMonthQuery(req.query.month, getCurrentWibMonth());
      const report = getMonthlyReport(db, month);
      const buffer = await buildMonthlyRecapWorkbook(report);
      res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
      res.setHeader('Content-Disposition', `attachment; filename="caflow-rekap-bulanan-${month}.xlsx"`);
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
