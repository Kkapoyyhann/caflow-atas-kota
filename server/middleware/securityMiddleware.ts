import type express from 'express';
import { AppError } from '../utils/errors.js';

/**
 * Applies baseline HTTP security headers to all responses.
 */
export function securityHeadersMiddleware(): express.RequestHandler {
  return (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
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

/**
 * Sliding-window in-memory rate limiter for failed login attempts per client IP.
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
      const active = pruneAndGet(ip, nowMs);
      active.push(nowMs);
      failuresByIp.set(ip, active);
    },
    reset: (ip: string) => {
      failuresByIp.delete(ip);
    },
  };
}
