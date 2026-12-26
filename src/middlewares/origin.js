import { env } from "../config/env.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function getAllowedOrigins(req) {
  const origins = new Set([new URL(env.FRONTEND_URL).origin]);

  if (req.protocol && req.get("host")) {
    origins.add(`${req.protocol}://${req.get("host")}`);
  }

  return origins;
}

function getRequestOrigin(req) {
  const origin = req.get("origin");
  if (origin) return origin;

  const referer = req.get("referer");
  if (!referer) return null;

  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

export function requireTrustedOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const origin = getRequestOrigin(req);

  if (!origin || !getAllowedOrigins(req).has(origin)) {
    //return res.status(403).json({ error: 'Origem inválida' });
    console.log("Origem invalida, mas ambiente dev");
  }

  next();
}
