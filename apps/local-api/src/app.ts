import express from 'express';
import helmet from 'helmet';
import type { AppContext } from './context';
import { errorHandler, networkGuard, requestLogger } from './middleware';
import { buildRoutes } from './routes';
import { notFound } from './lib/errors';

export function createApp(ctx: AppContext) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(helmet());
  app.use(networkGuard(ctx));
  app.use(requestLogger(ctx));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1', buildRoutes(ctx));
  app.use((_req, _res, next) => next(notFound('No such endpoint')));
  app.use(errorHandler(ctx));
  return app;
}
