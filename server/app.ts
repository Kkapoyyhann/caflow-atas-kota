import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { DbClient } from './db/connection.js';
import {
  sameOriginMutationMiddleware,
  securityHeadersMiddleware,
  type LoginRateLimiterOptions,
} from './middleware/securityMiddleware.js';
import { createApiRouter } from './routes/index.js';
import { isAppError } from './utils/errors.js';

export interface CreateAppOptions {
  staticClientDir?: string;
  loginRateLimit?: LoginRateLimiterOptions;
  serveStaticClient?: boolean;
}

export function createApp(db: DbClient, options: CreateAppOptions = {}) {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware());
  app.use('/api', sameOriginMutationMiddleware());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter(db, { loginRateLimit: options.loginRateLimit }));

  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'Endpoint API tidak ditemukan.',
      code: 'NOT_FOUND',
    });
  });

  // Serve built client when present (local production build / single-process demo).
  if (options.serveStaticClient !== false) {
    const clientDir = options.staticClientDir ?? path.resolve(process.cwd(), 'dist/client');
    if (fs.existsSync(path.join(clientDir, 'index.html'))) {
      app.use(express.static(clientDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(clientDir, 'index.html'));
      });
    }
  }

  // Centralized error handler returning structured Indonesian error payloads.
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (isAppError(err)) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
        });
        return;
      }

      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({
          error: 'Format JSON permintaan tidak valid.',
          code: 'INVALID_JSON',
        });
        return;
      }

      console.error('Unhandled server error:', err);
      res.status(500).json({
        error: 'Terjadi kesalahan pada server. Silakan coba lagi.',
        code: 'INTERNAL_SERVER_ERROR',
      });
    },
  );

  return app;
}
