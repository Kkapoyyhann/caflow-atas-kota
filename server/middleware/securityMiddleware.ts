import type express from 'express';
import { AppError } from '../utils/errors.js';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/**
 * Applies strict HTTP security headers (CSP, HSTS, clickjacking, MIME sniffing,
 * cross-origin isolation, and no-store caching for API responses).
 */
export function securityHeadersMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);

    const forwardedProto = req.headers['x-forwarded-proto'];
    const isHttps =
      req.secure ||
      process.env.VERCEL === '1' ||
      (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https');
    if (isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
    }

    next();
  };
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Verifies that browser state-changing API requests originate from the same host
 * to defend cookie-authenticated endpoints against Cross-Site Request Forgery (CSRF).
 */
export function sameOriginMutationMiddleware(): express.RequestHandler {
  return (req, _res, next) => {
    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const originHeader = req.headers.origin;
    if (!originHeader) {
      next();
      return;
    }

    const rawHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : undefined) ?? req.headers.host;

    if (!rawHost) {
      next(new AppError(403, 'Permintaan lintas origin ditolak.', 'CSRF_ORIGIN_DENIED'));
      return;
    }

    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (originHost !== rawHost.toLowerCase()) {
        next(new AppError(403, 'Permintaan lintas origin ditolak.', 'CSRF_ORIGIN_DENIED'));
        return;
      }
    } catch {
      next(new AppError(403, 'Header Origin tidak valid.', 'CSRF_ORIGIN_DENIED'));
      return;
    }

    next();
  };
}

export interface LoginRateLimiterOptions {
  maxAttempts?: number;
  windowMs?: number;
}

export interface LoginRateLimiter {
  middleware: express.RequestHandler;
  recordFailure: (ip: string) => void;
  reset: (ip: string) => void;
}

const MAX_TRACKED_IPS = 5000;

/**
 * Sliding-window in-memory rate limiter for failed login attempts per client IP
 * with bounded map size to prevent memory exhaustion under spoofed IP floods.
 */
export function createLoginRateLimiter(options: LoginRateLimiterOptions = {}): LoginRateLimiter {
  const maxAttempts = options.maxAttempts ?? 10;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const failuresByIp = new Map<string, number[]>();

  function pruneAndGet(ip: string, nowMs: number): number[] {
    const cutoff = nowMs - windowMs;
    const active = (failuresByIp.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (active.length === 0) {
      failuresByIp.delete(ip);
    } else {
      failuresByIp.set(ip, active);
    }
    return active;
  }

  function evictIfNeeded(nowMs: number): void {
    if (failuresByIp.size < MAX_TRACKED_IPS) return;
    const cutoff = nowMs - windowMs;
    for (const [key, list] of failuresByIp.entries()) {
      if (list.every((ts) => ts <= cutoff)) {
        failuresByIp.delete(key);
      }
    }
    if (failuresByIp.size >= MAX_TRACKED_IPS) {
      const oldestKey = failuresByIp.keys().next().value;
      if (oldestKey !== undefined) {
        failuresByIp.delete(oldestKey);
      }
    }
  }

  return {
    middleware: (req, res, next) => {
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const nowMs = Date.now();
      const active = pruneAndGet(ip, nowMs);
      if (active.length >= maxAttempts) {
        const retryAfterSec = Math.max(1, Math.ceil((active[0] + windowMs - nowMs) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        next(
          new AppError(
            429,
            'Terlalu banyak percobaan login gagal. Silakan tunggu beberapa menit lalu coba lagi.',
            'TOO_MANY_REQUESTS',
          ),
        );
        return;
      }
      next();
    },
    recordFailure: (ip: string) => {
      const nowMs = Date.now();
      evictIfNeeded(nowMs);
      const active = pruneAndGet(ip, nowMs);
      active.push(nowMs);
      failuresByIp.set(ip, active);
    },
    reset: (ip: string) => {
      failuresByIp.delete(ip);
    },
  };
}
