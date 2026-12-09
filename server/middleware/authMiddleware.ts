import type express from 'express';
import type { DbClient } from '../db/connection.js';
import {
  getUserBySessionToken,
  SESSION_TTL_SECONDS,
  type AuthenticatedUser,
  type UserRole,
} from '../services/authService.js';
import { AppError } from '../utils/errors.js';

export const SESSION_COOKIE_NAME = 'caflow_session';

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

/**
 * Parses an HTTP Cookie header into a key/value map without external middleware.
 */
export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = Object.create(null);
  if (!cookieHeader) {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      // Ignore malformed percent-encoding instead of crashing with URIError.
    }
  }
  return cookies;
}

export function shouldUseSecureCookie(req: express.Request): boolean {
  if (process.env.CAFLOW_COOKIE_SECURE === 'true') {
    return true;
  }
  if (process.env.VERCEL === '1') {
    return true;
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https') {
    return true;
  }
  return process.env.NODE_ENV === 'production' && req.secure;
}

export function buildSessionCookieHeader(
  token: string,
  options: { maxAgeSeconds?: number; secure?: boolean } = {},
): string {
  const maxAge = options.maxAgeSeconds ?? SESSION_TTL_SECONDS;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAge}`,
  ];
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(secure = false): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

/**
 * Verifies the HttpOnly session cookie against SQLite/Turso and attaches req.user.
 */
export function requireAuth(db: DbClient): express.RequestHandler {
  return (req, _res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) {
      next(new AppError(401, 'Silakan login terlebih dahulu untuk mengakses fitur ini.', 'UNAUTHENTICATED'));
      return;
    }

    void getUserBySessionToken(db, token)
      .then((user) => {
        if (!user) {
          next(
            new AppError(
              401,
              'Sesi login Anda sudah berakhir atau tidak valid. Silakan login kembali.',
              'UNAUTHENTICATED',
            ),
          );
          return;
        }
        req.user = user;
        next();
      })
      .catch(next);
  };
}

/**
 * Enforces Role-Based Access Control (RBAC) after requireAuth.
 */
export function requireRole(...allowedRoles: UserRole[]): express.RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, 'Silakan login terlebih dahulu.', 'UNAUTHENTICATED'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          'Anda tidak memiliki izin untuk mengakses fitur atau tindakan ini.',
          'FORBIDDEN',
        ),
      );
      return;
    }
    next();
  };
}
