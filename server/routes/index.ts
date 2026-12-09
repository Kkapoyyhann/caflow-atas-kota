import express from 'express';
import type { DbClient } from '../db/connection.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import {
  createLoginRateLimiter,
  type LoginRateLimiterOptions,
} from '../middleware/securityMiddleware.js';
import { createAuthRouter } from './authRoutes.js';
import { createCashierRouter } from './cashierRoutes.js';
import { createInventoryRouter } from './inventoryRoutes.js';
import { createKitchenRouter } from './kitchenRoutes.js';
import { createReportRouter } from './reportRoutes.js';
import { createShiftRouter } from './shiftRoutes.js';
import { createSystemRouter } from './systemRoutes.js';

export interface ApiRouterOptions {
  loginRateLimit?: LoginRateLimiterOptions;
}

export function createApiRouter(
  db: DbClient,
  options: ApiRouterOptions = {},
): express.Router {
  const router = express.Router();
  const loginRateLimiter = createLoginRateLimiter(options.loginRateLimit);

  // Public & self-protected routes (/health, /demo/reset, /auth/*)
  router.use('/', createSystemRouter(db));
  router.use('/auth', createAuthRouter(db, loginRateLimiter));

  // All remaining domain API routes require a valid authenticated session.
  const protectedRouter = express.Router();
  protectedRouter.use(requireAuth(db));
  protectedRouter.use('/inventory', createInventoryRouter(db));
  protectedRouter.use('/shifts', createShiftRouter(db));
  protectedRouter.use('/', createCashierRouter(db));
  protectedRouter.use('/kitchen', createKitchenRouter(db));
  protectedRouter.use('/reports', createReportRouter(db));

  router.use('/', protectedRouter);

  return router;
}
