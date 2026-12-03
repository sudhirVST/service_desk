import rateLimit from 'express-rate-limit';

// A ~100-employee org generates modest API traffic — these are generous
// enough to never bother a real user, tight enough to blunt a brute-force
// or scraping burst. In-memory store is fine at this scale (no Redis needed,
// and there's only ever one backend process here).
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
});

// Login is the actual brute-force target — a real user mistyping a password
// a few times in a minute should never hit this; a script guessing passwords will.
export const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait a minute and try again.' },
});
