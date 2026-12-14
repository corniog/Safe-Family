import { createClient } from "@supabase/supabase-js";

// Limpia la URL por si se pego con "/" final, "/rest/v1", espacios, etc.
function cleanUrl(raw: string | undefined): string {
  const v = (raw ?? "").trim().replace(/^["']|["']$/g, "");
  try { return new URL(v).origin; } catch { return ""; }
}

const url = cleanUrl(import.meta.env.VITE_SUPABASE_URL as string);
const key = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string) ?? "").trim().replace(/^["']|["']$/g, "");

export const configured = Boolean(url && key && !url.includes("TU-PROYECTO"));
export const supabaseUrl = url;
export const supabaseAnonKey = key;

export const supabase = createClient(url || "https://placeholder.supabase.co", key || "placeholder", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
