import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { Role } from '@pos/shared';
import type { AppContext } from '../context';
import { HttpError, forbidden, unauthorized } from '../lib/errors';
import { inAnyCidr, isLoopback, normaliseIp } from '../lib/ip';
import { verifyAccessToken, type AuthUser } from '../services/auth';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      network?: 'local' | 'vpn';
      user?: AuthUser;
    }
  }
}

/** Defence in depth on top of bind address + Windows Firewall: only loopback and the VPN subnet are served. */
export function networkGuard(ctx: AppContext) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const ip = normaliseIp(req.socket.remoteAddress);
    const o = ctx.config.networkOverride;
    if (o) {
      if (o === 'blocked') return next(forbidden('Connection not allowed from this network'));
      req.network = o;
      return next();
    }
    if (isLoopback(ip)) req.network = 'local';
    else if (inAnyCidr(ip, ctx.config.allowedRemoteCidrs)) req.network = 'vpn';
    else return next(forbidden('Connection not allowed from this network'));
    next();
  };
}

export const localOnly = (req: Request, _res: Response, next: NextFunction) =>
  req.network === 'local' ? next() : next(forbidden('This action is only available at the outlet computer'));

export function requireAuth(ctx: AppContext) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return next(unauthorized());
    try {
      req.user = verifyAccessToken(ctx, h.slice(7));
      // A phone session (device token) is read-only and only valid over the VPN or loopback.
      next();
    } catch (e) {
      next(e);
    }
  };
}

export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) =>
    req.user && roles.includes(req.user.role) ? next() : next(forbidden('Your role cannot do this'));

/** Phone sessions may only read. */
export const readOnlyForDevices = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.deviceId && req.method !== 'GET' ? next(forbidden('The phone app is read-only')) : next();

export function requestLogger(ctx: AppContext) {
  return (req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on('finish', () => ctx.logger.info({ m: req.method, p: req.path, s: res.statusCode, ms: Date.now() - start, n: req.network }, 'req'));
    next();
  };
}

export function errorHandler(ctx: AppContext) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return res.status(400).json({ error: 'validation', message: `${first.path.join('.') || 'input'}: ${first.message}` });
    }
    if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') {
      return res.status(413).json({ error: 'too_large', message: 'Request too large' });
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (/immutable|cannot be (deleted|edited)/.test(msg)) return res.status(409).json({ error: 'immutable', message: msg });
    ctx.logger.error({ p: req.path, e: err instanceof Error ? err.name : 'unknown' }, 'unhandled error');
    res.status(500).json({ error: 'server_error', message: 'Something went wrong' });
  };
}

export const asyncH =
  (fn: (req: Request, res: Response) => unknown) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res)).catch(next);
