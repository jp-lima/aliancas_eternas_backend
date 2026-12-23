import { rateLimit } from 'express-rate-limit';

const WINDOW_MS = 15 * 60 * 1000;

const tooManyRequests = (req, res) => {
  res.status(429).json({ error: 'Muitas requisições' });
};

export const authLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooManyRequests,
});

export const refreshLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooManyRequests,
});
