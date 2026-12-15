import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { createSupabaseTokenVerifier, TokenVerifier } from './middleware/auth.js';
import { createVerificationRouter } from './routes/verificationRoutes.js';
import { createDatabase, VerificationDatabase } from './services/databaseService.js';
import { AIClientFn, callPythonAIService, VerificationJobQueue } from './services/jobQueue.js';
import { StorageService, storageService } from './services/storageService.js';

export interface AppDependencies {
  db?: VerificationDatabase;
  storage?: StorageService;
  aiClient?: AIClientFn;
  verifyToken?: TokenVerifier;
  disableRateLimit?: boolean;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();
  app.set('trust proxy', 1);
  const db = deps.db ?? createDatabase();
  const storage = deps.storage ?? storageService;
  const aiClient = deps.aiClient ?? callPythonAIService;
  const verifyToken = deps.verifyToken ?? createSupabaseTokenVerifier();
  const queue = new VerificationJobQueue(db, storage, aiClient);

  const allowedOrigins = env.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, cb) {
        if (
          !origin ||
          allowedOrigins.includes(origin) ||
          /^https:\/\/aalo-dating[a-z0-9-]*\.vercel\.app$/.test(origin)
        ) {
          return cb(null, true);
        }
        return cb(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  if (!deps.disableRateLimit) {
    app.use(
      '/api/verification',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 60,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: 'Too many verification requests. Please try again later.' },
      })
    );
  }

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'aalo-verification-server' });
  });

  app.use(
    '/api/verification',
    createVerificationRouter({ db, storage, queue, verifyToken })
  );

  // Centralized error handler (never leaks stack traces in production)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[server] unhandled error:', message);
    res.status(500).json({
      error: env.NODE_ENV === 'production' ? 'Internal server error' : message,
    });
  });

  return { app, db, storage, queue };
}
