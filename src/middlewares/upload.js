import multer from 'multer';
import { HttpError } from '../lib/http-error.js';

const MAX_FILES = 3;
export const MAX_FILE_SIZE = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: MAX_FILES,
    fields: 50,
    fieldSize: 1024 * 1024,
  },
  fileFilter(req, file, cb) {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
      return cb(new HttpError(415, 'Tipo de arquivo não suportado'));
    }
    cb(null, true);
  },
}).array('files', MAX_FILES);

export function requireMultipart(req, res, next) {
  if (!req.is('multipart/form-data')) {
    return res.status(415).json({ error: 'Tipo de conteúdo não suportado' });
  }
  next();
}

export function uploadImages(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err instanceof HttpError) return next(err);

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new HttpError(413, 'Arquivo muito grande'));
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(new HttpError(400, 'Máximo de 3 arquivos por requisição'));
      }
      return next(new HttpError(400, 'Requisição multipart inválida'));
    }

    next(err);
  });
}
