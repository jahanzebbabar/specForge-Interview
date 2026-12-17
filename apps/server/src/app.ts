// Express application factory (used by the server and by the API tests).
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { requireCsrfHeader, sessionMiddleware } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { LlmGateway } from './llm.js';
import { apiRouter } from './routes.js';

export function createApp(db: Db, cfg: Config, llm: LlmGateway) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], frameAncestors: ["'none'"]
      }
    }
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', requireCsrfHeader, sessionMiddleware(db), apiRouter(db, cfg, llm));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  if (cfg.webDist && existsSync(cfg.webDist)) {
    app.use(express.static(cfg.webDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(cfg.webDist!, 'index.html')));
  }

  // Errors never leak stack traces or SQL to the client.
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.type === 'entity.parse.failed') return void res.status(400).json({ error: 'Body is not valid JSON.' });
    if (err?.type === 'entity.too.large') return void res.status(413).json({ error: 'Request is too large.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side.' });
  });
  return app;
}
