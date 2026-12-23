import { randomUUID } from 'node:crypto';
import { HttpError } from '../../lib/http-error.js';
import {
  deleteFiles,
  getPublicUrl,
  storagePathFromPublicUrl,
  uploadFile,
} from '../../lib/storage.js';
import { ALLOWED_IMAGE_MIME_TYPES } from '../../middlewares/upload.js';

const PRODUCT_MEDIA_PREFIX = 'products';

export async function uploadProductFiles(productId, files = []) {
  const uploadedPaths = [];
  const uploadedMedia = [];

  try {
    for (const file of files) {
      const extension = ALLOWED_IMAGE_MIME_TYPES.get(file.mimetype);

      if (!extension) {
        throw new HttpError(415, 'Tipo de arquivo não suportado');
      }

      const path = `${PRODUCT_MEDIA_PREFIX}/${productId}/${randomUUID()}.${extension}`;
      try {
        await uploadFile(path, file.buffer, { contentType: file.mimetype });
      } catch (err) {
        console.error('Falha ao enviar arquivo ao Storage:', err);
        throw new HttpError(500, 'Erro interno do servidor');
      }
      uploadedPaths.push(path);
      uploadedMedia.push({ path, imageUrl: getPublicUrl(path) });
    }

    return uploadedMedia;
  } catch (err) {
    await deleteUploadedPaths(uploadedPaths);
    throw err;
  }
}

export async function deleteUploadedPaths(paths) {
  if (!paths || paths.length === 0) return;

  try {
    await deleteFiles(paths);
  } catch (err) {
    console.error('Falha ao remover arquivos enviados do Storage:', err);
  }
}

export async function deleteStoredMedia(imageUrls) {
  if (!imageUrls || imageUrls.length === 0) return;

  const paths = [];

  for (const url of imageUrls) {
    try {
      paths.push(storagePathFromPublicUrl(url));
    } catch {
      console.error('URL de mídia inválida ao remover do Storage:', url);
    }
  }

  if (paths.length === 0) return;

  try {
    await deleteFiles(paths);
  } catch (err) {
    console.error('Falha ao remover mídias antigas do Storage:', err);
  }
}
