import type express from 'express';

/**
 * Wraps an async Express 4 route handler so rejected promises automatically
 * forward to the centralized error-handling middleware.
 */
export function asyncHandler(
  handler: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<void>,
): express.RequestHandler {
  return (req, res, next) => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };
}
