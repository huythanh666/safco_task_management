import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header('x-request-id');
  const requestId = incoming && incoming.trim().length > 0 ? incoming.trim() : `req_${crypto.randomUUID()}`;
  res.locals.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
}
