import { env } from '../config/env.js';
import { supabase } from './supabase.js';

const bucket = env.SUPABASE_STORAGE_BUCKET;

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

export async function deleteFiles(paths) {
  const { data, error } = await supabase.storage.from(bucket).remove(paths);
  if (error) throw error;
  return data;
}
