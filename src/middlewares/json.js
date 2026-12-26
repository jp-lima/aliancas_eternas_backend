export function requireJson(req, res, next) {
  if (!req.is('application/json')) {
    return res.status(415).json({ error: 'Tipo de conteúdo não suportado' });
  }

  next();
}
