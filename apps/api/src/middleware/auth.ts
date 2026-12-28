import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Errors } from '../utils/errors.js';

export type UserRole =
  | 'viewer'
  | 'content_editor'
  | 'media_ops'
  | 'subscription_support'
  | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
}

declare global {
  namespace Express {
    interface Locals {
      requestId?: string;
      user?: AuthUser;
    }
  }
}

export function signAccessToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.displayName,
      typ: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_TTL_SECONDS, algorithm: 'HS256' },
  );
}

export function verifyAccessToken(token: string): AuthUser {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
  }) as jwt.JwtPayload;

  if (payload.typ !== 'access' || typeof payload.sub !== 'string') {
    throw Errors.unauthorized('INVALID_TOKEN', 'Invalid access token');
  }
  return {
    id: payload.sub,
    email: String(payload.email ?? ''),
    role: payload.role as UserRole,
    displayName: String(payload.name ?? ''),
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    next(Errors.unauthorized('MISSING_TOKEN', 'Bearer authorization header required'));
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    res.locals.user = verifyAccessToken(token);
    next();
  } catch {
    next(Errors.unauthorized('INVALID_OR_EXPIRED_TOKEN', 'Access token is invalid or expired'));
  }
}

export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (header && header.startsWith('Bearer ')) {
    try {
      res.locals.user = verifyAccessToken(header.slice('Bearer '.length).trim());
    } catch {
      // Optional auth ignores invalid tokens on public catalog reads
    }
  }
  next();
}

export function requireRoles(...allowed: UserRole[]) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const user = res.locals.user;
    if (!user) {
      next(Errors.unauthorized());
      return;
    }
    if (user.role === 'admin' || allowed.includes(user.role)) {
      next();
      return;
    }
    next(
      Errors.forbidden('INSUFFICIENT_ROLE', `Requires one of roles: ${allowed.join(', ')}`),
    );
  };
}
