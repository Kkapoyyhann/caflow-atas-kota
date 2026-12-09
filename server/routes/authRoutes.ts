import express from 'express';
import type { DbClient } from '../db/connection.js';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  parseCookies,
  requireAuth,
  SESSION_COOKIE_NAME,
  shouldUseSecureCookie,
} from '../middleware/authMiddleware.js';
import type { LoginRateLimiter } from '../middleware/securityMiddleware.js';
import { authenticateUser, revokeSessionToken } from '../services/authService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isAppError } from '../utils/errors.js';

export function createAuthRouter(db: DbClient, loginRateLimiter: LoginRateLimiter): express.Router {
  const router = express.Router();

  router.post(
    '/login',
    loginRateLimiter.middleware,
    asyncHandler(async (req, res) => {
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      try {
        const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
        const { user, sessionToken } = await authenticateUser(db, username, password);
        loginRateLimiter.reset(ip);
        res.setHeader(
          'Set-Cookie',
          buildSessionCookieHeader(sessionToken, { secure: shouldUseSecureCookie(req) }),
        );
        res.json({ user });
      } catch (error) {
        if (isAppError(error) && error.code === 'INVALID_CREDENTIALS') {
          loginRateLimiter.recordFailure(ip);
        }
        throw error;
      }
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      const cookies = parseCookies(req.headers.cookie);
      await revokeSessionToken(db, cookies[SESSION_COOKIE_NAME]);
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(shouldUseSecureCookie(req)));
      res.json({ status: 'ok' });
    }),
  );

  router.get('/me', requireAuth(db), (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
