const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { sanitize } = require('./utils/sanitize');
const { globalLimiter } = require('./middleware/security');
const { errorHandler, notFound } = require('./middleware/errorHandler');
const { uploadDir } = require('./middleware/upload');
const routes = require('./routes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
  }));

  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      req.get('access-control-request-headers') || 'Content-Type, Authorization, Accept, Origin, X-Requested-With'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use((req, _res, next) => {
    if (req.body && typeof req.body === 'object') req.body = sanitize(req.body);
    next();
  });

  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      const pathOnly = req.originalUrl.split('?')[0];
      console.log(`${req.method} ${pathOnly} ${res.statusCode} ${Date.now() - started}ms`);
    });
    next();
  });

  app.use('/uploads', express.static(uploadDir, {
    dotfiles: 'deny',
    index: false,
    fallthrough: false,
    maxAge: '7d',
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('Content-Disposition', 'inline');
    },
  }));

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', globalLimiter);
  app.use('/api/v1', routes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
