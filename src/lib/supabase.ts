import { createClient } from "@supabase/supabase-js";
import { offlineAwareFetch } from "./offlineCache";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// The app remains buildable before credentials are configured; auth actions explain the missing setup.
// Only explicitly public, RLS-filtered listing GETs use the local IndexedDB cache.
// Authentication, payments, private profiles, messages, RPCs and writes always use the network.
export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      global: { fetch: offlineAwareFetch }
    })
  : null;
