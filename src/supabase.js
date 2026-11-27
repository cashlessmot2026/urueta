import { createClient } from "@supabase/supabase-js";

// La publishable key es pública por diseño: la seguridad la dan las políticas RLS del SQL.
const url = import.meta.env.VITE_SUPABASE_URL || "https://pkxnzpzeazvajsbfrjxy.supabase.co";
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || "sb_publishable_XSM8TRlzeiV__eOavlExww_taZ4_-MY";

export const hasSupabase = Boolean(url && key && !url.includes("TU-PROYECTO"));
export const supabase = hasSupabase
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

export const isAdminUser = (user) => user?.app_metadata?.role === "admin";
