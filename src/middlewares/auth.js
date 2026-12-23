import { ACCESS_COOKIE } from '../lib/cookies.js';
import { verifyAccessToken } from '../lib/tokens.js';

export async function requireAuth(req, res, next) {
  const token = req.cookies?.[ACCESS_COOKIE];

  if (!token) {
    return res.status(401).json({ error: 'Não autorizado' });
  }

  const user = await verifyAccessToken(token);

  if (!user) {
    return res.status(401).json({ error: 'Não autorizado' });
  }

  req.user = user;
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Não autorizado' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Acesso negado' });
    }

    next();
  };
}
