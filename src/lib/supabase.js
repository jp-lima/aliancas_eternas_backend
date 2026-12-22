import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

// Usa a service role key porque este client roda no servidor.
// Nunca exponha essa chave para o frontend.
export const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});
