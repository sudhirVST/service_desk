import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { env } from './env.js';
import { db } from '../db/index.js';

export function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, name: user.name, email: user.email },
    env.jwtSecret,
    { expiresIn: `${env.accessTokenTtlMin}m` }
  );
}

export function issueRefreshToken(userId) {
  const token = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + env.refreshTokenTtlDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO rct_refresh_tokens (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expiresAt
  );
  return token;
}

export function consumeRefreshToken(token) {
  const row = db.prepare('SELECT * FROM rct_refresh_tokens WHERE token = ?').get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM rct_refresh_tokens WHERE token = ?').run(token);
    return null;
  }
  return row;
}

export function revokeRefreshToken(token) {
  db.prepare('DELETE FROM rct_refresh_tokens WHERE token = ?').run(token);
}

export const REFRESH_COOKIE_NAME = 'rct_refresh';
export const REFRESH_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: env.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  path: '/api/rct/auth',
};
