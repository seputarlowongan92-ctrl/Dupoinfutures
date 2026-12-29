import { createClient } from '@supabase/supabase-js';

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};

/**
 * Kredensial Proyek Supabase Anda (Cloud)
 */
export const SUPABASE_URL = env.VITE_SUPABASE_URL || 'https://jlpthxzpiqaexjpdzcsl.supabase.co';
export const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmeHV5Z2RydWxxaGdkY3ZxbnR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjY2MjgzNzMsImV4cCI6MjA4MjIwNDM3M30.KPddJd_xsE7zDLpz-X3Bd25fE8tWnnGEYeceFfhpt8Q';

const extractProjectRefFromUrl = (url: string): string | null => {
  try {
    const hostname = new URL(url).hostname;
    const match = hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
};

const extractProjectRefFromAnonKey = (key: string): string | null => {
  try {
    const parts = key.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return typeof payload?.ref === 'string' ? payload.ref : null;
  } catch {
    return null;
  }
};

export const getSupabaseConfigIssue = (): string | null => {
  const urlRef = extractProjectRefFromUrl(SUPABASE_URL);
  const keyRef = extractProjectRefFromAnonKey(SUPABASE_ANON_KEY);

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return 'VITE_SUPABASE_URL atau VITE_SUPABASE_ANON_KEY belum diisi.';
  }
  if (urlRef && keyRef && urlRef !== keyRef) {
    return `URL Supabase (${urlRef}) tidak cocok dengan Anon Key (${keyRef}). Samakan keduanya dari satu proyek Supabase (Settings -> API) di file .env / Vercel Environment Variables.`;
  }
  return null;
};

// Inisialisasi client Supabase
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
