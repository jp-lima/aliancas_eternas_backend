import { env } from '../config/env.js';
import { supabase } from './supabase.js';

const bucket = env.SUPABASE_STORAGE_BUCKET;
const publicUrlPrefix = `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/`;

export async function uploadFile(path, file, { contentType, upsert = false } = {}) {
  const { data, error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType,
    upsert,
  });

  if (error) throw error;
  return data;
}

export function getPublicUrl(path) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

export function storagePathFromPublicUrl(url) {
  if (typeof url !== 'string' || !url.startsWith(publicUrlPrefix)) {
    throw new Error('URL de mídia inválida');
  }

  const rawPath = url.slice(publicUrlPrefix.length).split(/[?#]/)[0];

  if (!rawPath) {
    throw new Error('URL de mídia inválida');
  }

  const decoded = decodeURIComponent(rawPath);

  if (
    decoded.startsWith('/') ||
    decoded.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    throw new Error('URL de mídia inválida');
  }

  return decoded;
}

export async function deleteFiles(paths) {
  const { data, error } = await supabase.storage.from(bucket).remove(paths);
  if (error) throw error;
  return data;
}
