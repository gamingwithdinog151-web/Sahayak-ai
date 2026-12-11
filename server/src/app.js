import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { config } from './config.js';
import { db } from './db/index.js';
import { requireAuth, requireShop } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { orderRoutes } from './routes/orders.js';
import { productRoutes } from './routes/products.js';
import { scanRoutes } from './routes/scans.js';
import { shopRoutes } from './routes/shops.js';
import { otpMode } from './services/otp.js';
import { aiHealth } from './services/vision.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  const allowedConnectSrc = ["'self'", ...config.clientOrigins];

  app.use(helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', ...config.clientOrigins],
        mediaSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        connectSrc: allowedConnectSrc,
        workerSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
  }));
  app.use(compression());
  app.use(cors((req, cb) => {
    const origin = req.header('Origin');
    if (!origin) return cb(null, { origin: true });
    const normalized = origin.replace(/\/+$/, '');
    const reqHost = req.get('host');
    const sameHostOrigin = reqHost ? `${req.protocol}://${reqHost}` : '';
    if (config.clientOrigins.includes(normalized) || normalized === sameHostOrigin) {
      return cb(null, { origin: true, credentials: true });
    }
    return cb(Object.assign(new Error('Origin not allowed by CORS'), { status: 403 }));
  }));
  app.use(express.json({ limit: '200kb' }));
  app.use('/api', rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  }));

  app.get('/api/health', async (_req, res) => {
    let dbOk = false;
    let dbKind = null;
    try {
      const adapter = db();
      dbKind = adapter.kind;
      await adapter.query('SELECT 1');
      dbOk = true;
    } catch (err) {
      console.error('[health] Database probe failed:', err.message);
    }
    const ai = await aiHealth({ timeoutMs: 3500, retries: 0 });
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      service: 'sahayak-api',
      db: { ok: dbOk, kind: dbKind },
      otpMode: otpMode(),
      ai: { reachable: ai.reachable, mode: ai.mode || null },
    });
  });

  // Ensure product uploads directory exists so express.static resolves cleanly
  const productsMediaDir = path.resolve(config.uploadDir, 'products');
  try {
    fs.mkdirSync(productsMediaDir, { recursive: true });
  } catch (err) {
    console.warn('[storage] Could not pre-create product media dir:', err.message);
  }

  // Product photos (random file names, non-sensitive)
  app.use('/api/media/products', express.static(productsMediaDir, {
    fallthrough: false, index: false, dotfiles: 'deny', maxAge: '7d',
  }));

  app.use('/api/auth', authRoutes());
  app.use('/api', requireAuth, shopRoutes());
  app.use('/api', requireAuth, requireShop, productRoutes());
  app.use('/api', requireAuth, requireShop, scanRoutes());
  app.use('/api', requireAuth, requireShop, orderRoutes());
  app.use('/api', requireAuth, requireShop, dashboardRoutes());
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  const dist = path.resolve(config.clientDist);
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Each photo must be under 10 MB'
          : err.code === 'LIMIT_FILE_COUNT'
            ? 'Too many photos (max 8)'
            : 'Upload failed';
      return res.status(400).json({ error: msg });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      console.error(`[error] ${req.method} ${req.originalUrl} -> ${status}:`, err.message);
    }
    res.status(status).json({
      error: status >= 500 && config.isProd ? 'Something went wrong. Please try again.' : err.message,
    });
  });

  return app;
}
