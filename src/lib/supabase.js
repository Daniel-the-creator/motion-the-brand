import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://ubdnxxkbgpisgigadcnk.supabase.co';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_pnn1dvMyvAiuBFFtXSXWfA_QuXqZ2hf';

/** True when Supabase env vars are present. Otherwise the app runs in local demo mode. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// Clear any previously cached browser auth tokens so Admin always requires a password on a new visit.
if (typeof window !== 'undefined') {
  try {
    for (const store of [window.localStorage, window.sessionStorage]) {
      if (!store) continue;
      for (let i = store.length - 1; i >= 0; i--) {
        const key = store.key(i);
        if (key && /^sb-.*-auth-token/i.test(key)) {
          store.removeItem(key);
        }
      }
    }
  } catch { /* ignore storage restrictions */ }
}

// Only the public anon key is ever used in the browser. Security is enforced by RLS (see supabase/schema.sql).
// persistSession: false ensures Admin sessions stay in memory only and always require credentials again next visit.
export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null;

export const STORAGE_BUCKET = 'motion-media';

