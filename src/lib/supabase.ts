import { createClient } from "@supabase/supabase-js";

// A publishable key is designed for browser use. Authorization is enforced by RLS.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)
  ?? "https://oronmephoakktmnuaaad.supabase.co";
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)
  ?? "sb_publishable_Adm_KucK9VkBFGvAHGgOaQ_wRnDgTeQ";

export const isSupabaseConfigured = Boolean(url && key);
export const supabase = isSupabaseConfigured ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
}) : null;
