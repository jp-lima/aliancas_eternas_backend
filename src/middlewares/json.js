export function requireJson(req, res, next) {
  if (!req.is('application/json')) {
    return res.status(415).json({ error: 'Tipo de conteúdo não suportado' });
  }

  next();
}

export function requireJsonOrEmpty(req, res, next) {
  const contentType = req.headers['content-type'];
  const hasBody =
    Number(req.headers['content-length'] ?? 0) > 0 ||
    req.headers['transfer-encoding'] !== undefined;

  if ((contentType || hasBody) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Tipo de conteúdo não suportado' });
  }

  next();
}
