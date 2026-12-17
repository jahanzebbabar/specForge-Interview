// Accounts and sessions. Passwords: scrypt with a per-user salt. Sessions:
// 256-bit random reference tokens in an HttpOnly cookie; only their SHA-256 is
// stored, so a database leak does not leak live sessions (ASVS 7.2.3).
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from './db.js';
import type { Config } from './config.js';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const COOKIE = 'sf_session';

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, s, k] = stored.split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const expected = Buffer.from(k, 'base64');
  const got = await scrypt(pw, Buffer.from(s, 'base64'), expected.length, SCRYPT);
  return timingSafeEqual(expected, got);
}

// A fixed hash so that unknown emails take as long as wrong passwords.
let DUMMY_HASH: string | null = null;
export async function dummyVerify(pw: string): Promise<void> {
  DUMMY_HASH ||= await hashPassword('not-a-real-password');
  await verifyPassword(pw, DUMMY_HASH);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest();

export async function createSession(db: Db, cfg: Config, res: Response, userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + cfg.sessionDays * 864e5);
  await db.query('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [sha256(token), userId, expires]);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: cfg.cookieSecure, expires, path: '/' });
}

export async function destroySession(db: Db, req: Request, res: Response): Promise<void> {
  const token = req.cookies?.[COOKIE];
  if (typeof token === 'string') await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  res.clearCookie(COOKIE, { path: '/' });
}

export interface AuthedUser { id: string; email: string; name: string }
declare global { namespace Express { interface Request { user?: AuthedUser } } }

/** Resolves the session on every request; never trusts anything but the server-side session row. */
export function sessionMiddleware(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[COOKIE];
    if (typeof token === 'string' && token.length <= 100) {
      const r = await db.query<AuthedUser>(
        `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
      if (r.rows[0]) req.user = r.rows[0];
    }
    next();
  };
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: 'Sign in first.' });
  next();
}

/**
 * CSRF defence in depth on top of SameSite=Strict: state-changing requests
 * must carry a custom header that a cross-site form cannot set.
 */
export function requireCsrfHeader(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-specforge') !== '1') return void res.status(403).json({ error: 'Missing request header.' });
  next();
}
