const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { randomUUID } = require('crypto');
require('dotenv').config();

const db = require('./config/database');
const { captureMonitoringEvent } = require('./utils/monitoring');

const app = express();
const appEnvironment = process.env.APP_ENV || process.env.NODE_ENV || 'development';
const appVersion = process.env.APP_VERSION || '1.0.0';
const appStartedAt = new Date();
const allowedOriginPatterns = [
  /^http:\/\/localhost(?::\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(?::\d+)?$/i,
  /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}(?::\d+)?$/i,
  /^http:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d+)?$/i,
  /^http:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}(?::\d+)?$/i
];

const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  if (process.env.FRONTEND_URL && origin === process.env.FRONTEND_URL) return true;
  return ['development', 'test'].includes(appEnvironment)
    && allowedOriginPatterns.some((pattern) => pattern.test(origin));
};

const shouldTrustProxy = (() => {
  const normalized = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }

  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }

  return appEnvironment !== 'development';
})();

if (shouldTrustProxy) {
  app.set('trust proxy', 1);
}

app.use(helmet());
app.use(compression());

app.use((req, res, next) => {
  // Only accept short opaque ids from proxies: the value is written into audit logs.
  const forwardedRequestId = String(req.headers['x-request-id'] || '').trim();
  req.requestId = /^[A-Za-z0-9._:-]{1,64}$/.test(forwardedRequestId) ? forwardedRequestId : randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});

app.use(cors({
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }

    const error = new Error('Origin is not allowed');
    error.statusCode = 403;
    return callback(error);
  },
  credentials: true
}));

// A whole classroom often shares one campus NAT address, so the limit is configurable.
const configuredApiLimit = Number(process.env.API_RATE_LIMIT_MAX);
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test'
    ? 1000
    : (Number.isInteger(configuredApiLimit) && configuredApiLimit > 0 ? configuredApiLimit : 600),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a few minutes and try again.' }
});
app.use('/api/', limiter);

app.use(express.json({ limit: '512kb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Cookie-authenticated writes need an explicit trusted browser origin.
app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)
    && req.cookies?.campusos_session
    && !/^Bearer\s+\S+$/i.test(req.headers.authorization || '')
    && (!req.headers.origin || !isAllowedOrigin(req.headers.origin))) {
    return res.status(403).json({ error: 'Trusted Origin is required for session changes' });
  }
  next();
});

app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 10,
  skipSuccessfulRequests: true,
  message: { error: 'Too many login attempts. Try again later.' }
}));

app.use('/api', (req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode === 403 && req.user) {
      require('./utils/platformOps').logSystemAudit({
        entityType: 'security', action: 'access-denied',
        summary: 'An authenticated request was denied',
        changedBy: req.user.id, requestId: req.requestId,
        details: { method: req.method, path: req.path }
      }).catch(error => console.error('Security audit failed:', error.message));
    }
  });
  next();
});

morgan.token('request-id', (req) => req.requestId || '-');
morgan.token('user-id', (req) => String(req.user?.id || 'guest'));

const accessLogFormat = process.env.NODE_ENV === 'development'
  ? 'dev'
  : ':date[iso] :request-id :method :url :status :res[content-length] - :response-time ms user=:user-id';

app.use(morgan(accessLogFormat, {
  skip: (req) => req.path === '/health'
}));

app.use('/uploads', express.static('uploads'));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/courses', require('./routes/courses'));
app.use('/api/exams', require('./routes/exams'));
app.use('/api/schedule', require('./routes/schedule'));
app.use('/api/grades', require('./routes/grades'));
app.use('/api/assignments', require('./routes/assignments'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/announcements', require('./routes/announcements'));
app.use('/api/integrations', require('./routes/integrations'));
app.use('/api/ops', require('./routes/ops'));
app.use('/api/monitoring', require('./routes/monitoring'));

const buildServiceStatusPayload = (requestId, status, details = {}) => ({
  service: 'CampusOS API',
  version: appVersion,
  environment: appEnvironment,
  status,
  timestamp: new Date().toISOString(),
  startedAt: appStartedAt.toISOString(),
  uptimeSeconds: Math.round(process.uptime()),
  requestId,
  ...details
});

const checkDatabaseReadiness = async () => {
  await db.get('SELECT 1 AS ready');
  return {
    client: db.client,
    status: 'ready'
  };
};

app.get('/health', (req, res) => {
  res.json({
    ...buildServiceStatusPayload(req.requestId, 'ok'),
    database: {
      client: db.client,
      status: 'configured'
    }
  });
});

app.get('/ready', async (req, res) => {
  try {
    const database = await checkDatabaseReadiness();

    res.json({
      ...buildServiceStatusPayload(req.requestId, 'ready'),
      database
    });
  } catch (error) {
    res.status(503).json({
      ...buildServiceStatusPayload(req.requestId, 'degraded'),
      database: {
        client: db.client,
        status: 'unavailable',
        error: 'Database connection failed'
      }
    });
  }
});

app.get('/api', (req, res) => {
  res.json({
    name: 'CampusOS API',
    version: appVersion,
    environment: appEnvironment,
    status: 'online',
    health: '/health',
    readiness: '/ready',
    resources: [
      '/api/auth',
      '/api/users',
      '/api/courses',
      '/api/exams',
      '/api/schedule',
      '/api/grades',
      '/api/assignments',
      '/api/attendance',
      '/api/announcements',
      '/api/integrations'
    ]
  });
});

app.get('/', (req, res) => {
  res.json({
    message: 'CampusOS API',
    version: appVersion,
    environment: appEnvironment,
    status: 'online',
    api: '/api',
    health: '/health',
    readiness: '/ready'
  });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  captureMonitoringEvent({
    source: 'backend',
    message: err.message || 'Unhandled backend error',
    requestId: req.requestId,
    details: {
      path: req.originalUrl,
      method: req.method,
      statusCode: err.statusCode || err.status || 500
    }
  }).catch(() => {});

  const status = err.statusCode || err.status || 500;
  // Internal error text (SQL, file paths) must not reach the client.
  const message = status < 500 && err.expose !== false
    ? (err.message || 'Request failed')
    : 'Internal Server Error';
  res.status(status).json({
    error: {
      message,
      status,
      requestId: req.requestId
    },
    requestId: req.requestId
  });
});

app.use((req, res) => {
  res.status(404).json({
    error: 'CampusOS API route not found',
    requestId: req.requestId
  });
});

const PORT = process.env.PORT || 5000;

async function startServer(port = PORT, host) {
  try {
    await db.migrate();
    await require('./security/mfaConfig').validateMfaStartup(db);

    return await new Promise((resolve, reject) => {
      const server = app.listen({ port, ...(host === undefined ? {} : { host }) }, () => {
        const resolvedPort = server.address()?.port || port;
        console.log(`CampusOS API running on port ${resolvedPort}`);
        resolve(server);
      });

      server.on('error', reject);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    throw error;
  }
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Failed to start server:', error);
    captureMonitoringEvent({
      source: 'backend',
      message: error.message || 'Failed to start CampusOS API',
      details: {
        stage: 'startup'
      }
    }).catch(() => {});
    process.exit(1);
  });
}

process.on('unhandledRejection', (error) => {
  console.error('Unhandled promise rejection:', error);
  captureMonitoringEvent({
    source: 'backend',
    message: error?.message || 'Unhandled promise rejection',
    details: {
      kind: 'unhandledRejection'
    }
  }).catch(() => {});
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
  // The process state is unknown after an uncaught exception: report, then let the host restart it.
  const exit = () => process.exit(1);
  const timer = setTimeout(exit, 2000);
  timer.unref();
  captureMonitoringEvent({
    source: 'backend',
    message: error?.message || 'Uncaught exception',
    details: {
      kind: 'uncaughtException'
    }
  }).catch(() => {}).finally(exit);
});

module.exports = { app, startServer };
