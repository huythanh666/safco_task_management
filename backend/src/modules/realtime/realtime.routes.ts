import { NextFunction, Request, Response, Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { RealtimeHub } from './realtime.service';

const router = Router();

/**
 * Browser EventSource cannot send custom Authorization headers, so allow ?token=<accessToken>
 * and normalize it into Authorization Bearer before running the standard authenticate middleware.
 */
function promoteQueryToken(req: Request, _res: Response, next: NextFunction) {
  if (!req.headers.authorization && typeof req.query.token === 'string' && req.query.token.trim()) {
    req.headers.authorization = `Bearer ${req.query.token.trim()}`;
  }
  next();
}

router.get('/stream', promoteQueryToken, authenticate, (req: Request, res: Response) => {
  RealtimeHub.addClient(req.user!, req, res);
});

router.get('/status', authenticate, (_req: Request, res: Response) => {
  res.json({ success: true, data: RealtimeHub.getStats() });
});

export default router;
