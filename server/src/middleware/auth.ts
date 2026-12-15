import { NextFunction, Request, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { VerificationDatabase } from '../services/databaseService.js';

export interface AuthenticatedUser {
  id: string;
  email?: string;
  isAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export type TokenVerifier = (token: string) => Promise<{ id: string; email?: string } | null>;

export function createSupabaseTokenVerifier(): TokenVerifier {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return async () => null;
  }
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  return async (token: string) => {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email };
  };
}

export function createAuthMiddleware(db: VerificationDatabase, verifyToken: TokenVerifier) {
  const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'Invalid authorization token' });
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }

    const isAdmin = await db.isAdminUser(decoded.id);
    req.user = { id: decoded.id, email: decoded.email, isAdmin };
    next();
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!req.user.isAdmin) {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    next();
  };

  return { requireAuth, requireAdmin };
}
