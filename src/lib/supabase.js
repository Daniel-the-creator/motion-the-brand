import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://ubdnxxkbgpisgigadcnk.supabase.co';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_pnn1dvMyvAiuBFFtXSXWfA_QuXqZ2hf';

/** True when Supabase env vars are present. Otherwise the app runs in local demo mode. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// Only the public anon key is ever used in the browser. Security is enforced by RLS (see supabase/schema.sql).
export const supabase = isSupabaseConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

export const STORAGE_BUCKET = 'motion-media';

