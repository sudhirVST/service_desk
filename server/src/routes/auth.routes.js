import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import { publicUser } from '../lib/serialize.js';
import {
  signAccessToken,
  issueRefreshToken,
  consumeRefreshToken,
  revokeRefreshToken,
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_OPTS,
} from '../lib/tokens.js';
import { requireAuth } from '../middleware/auth.js';

export const authRouter = Router();

authRouter.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password are required' });

  const user = db.prepare('SELECT * FROM rct_users WHERE email = ?').get(String(email).toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const accessToken = signAccessToken(user);
  const refreshToken = issueRefreshToken(user.id);
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, REFRESH_COOKIE_OPTS);
  res.json({ accessToken, tokenType: 'Bearer', user: publicUser(user) });
});

authRouter.post('/refresh', (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'No refresh token' });

  const row = consumeRefreshToken(token);
  if (!row) return res.status(401).json({ error: 'Refresh token invalid or expired' });

  const user = db.prepare('SELECT * FROM rct_users WHERE id = ?').get(row.user_id);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  // rotate refresh token
  revokeRefreshToken(token);
  const newRefreshToken = issueRefreshToken(user.id);
  res.cookie(REFRESH_COOKIE_NAME, newRefreshToken, REFRESH_COOKIE_OPTS);

  const accessToken = signAccessToken(user);
  res.json({ accessToken, tokenType: 'Bearer', user: publicUser(user) });
});

authRouter.post('/logout', (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (token) revokeRefreshToken(token);
  res.clearCookie(REFRESH_COOKIE_NAME, { path: REFRESH_COOKIE_OPTS.path });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});
