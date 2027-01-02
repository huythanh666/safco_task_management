import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { swaggerDocument } from './config/swagger';
import { errorHandler } from './middlewares/errorHandler';
import { apiRateLimiter } from './middlewares/rateLimiter';
import { requestIdMiddleware } from './middlewares/requestId';

import approvalsRoutes from './modules/approvals/approvals.routes';
import auditRoutes from './modules/audit/audit.routes';
import authRoutes from './modules/auth/auth.routes';
import commentsRoutes from './modules/comments/comments.routes';
import deadlinesRoutes from './modules/deadlines/deadlines.routes';
import departmentsRoutes from './modules/departments/departments.routes';
import filesRoutes from './modules/files/files.routes';
import handoverRoutes from './modules/handovers/handover.routes';
import notificationsRoutes from './modules/notifications/notifications.routes';
import realtimeRoutes from './modules/realtime/realtime.routes';
import reportsRoutes from './modules/reports/reports.routes';
import rolesRoutes from './modules/roles/roles.routes';
import settingsRoutes from './modules/settings/settings.routes';
import subtasksRoutes from './modules/subtasks/subtasks.routes';
import tasksRoutes from './modules/tasks/tasks.routes';
import usersRoutes from './modules/users/users.routes';
import zaloRoutes from './modules/zalo/zalo.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet());
  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const clean = origin.replace(/\/+$/, '');
        const matched = allowedOrigins.some((pattern) => {
          if (pattern === '*') return true;
          if (pattern.includes('*')) {
            const regex = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
            return regex.test(clean);
          }
          return pattern === clean;
        });
        return callback(null, matched);
      },
      credentials: true,
    })
  );
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  if (env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  // Ultra-fast keep-alive ping (no DB hit, ideal for Render anti-sleep & uptime monitors)
  app.get('/ping', (_req, res) => {
    res.status(200).json({
      success: true,
      pong: true,
      service: 'safco-giao-viec-backend',
      timestamp: new Date().toISOString(),
    });
  });

  // Healthcheck
  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({
        success: true,
        status: 'ok',
        service: 'safco-giao-viec-backend',
        redisEnabled: env.REDIS_ENABLED,
        timezone: env.APP_TIMEZONE,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ success: false, status: 'degraded', db: 'unreachable' });
    }
  });

  // Swagger API Docs
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

  // API v1 Routes
  const v1 = express.Router();
  // Mount SSE realtime stream before global rate limiter so long-lived streams / reconnects aren't throttled
  v1.use('/realtime', realtimeRoutes);
  v1.use(apiRateLimiter);
  v1.use('/auth', authRoutes);
  v1.use('/users', usersRoutes);
  v1.use('/departments', departmentsRoutes);
  v1.use('/', rolesRoutes);
  v1.use('/tasks', tasksRoutes);
  v1.use('/', subtasksRoutes);
  v1.use('/', handoverRoutes);
  v1.use('/', filesRoutes);
  v1.use('/', commentsRoutes);
  v1.use('/', approvalsRoutes);
  v1.use('/', deadlinesRoutes);
  v1.use('/notifications', notificationsRoutes);
  v1.use('/reports', reportsRoutes);
  v1.use('/audit-logs', auditRoutes);
  v1.use('/settings', settingsRoutes);
  v1.use('/', zaloRoutes);

  app.use('/api/v1', v1);

  // 404 handler
  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'Không tìm thấy đường dẫn API yêu cầu.',
      },
      meta: { requestId: res.locals.requestId },
    });
  });

  app.use(errorHandler);

  return app;
}
