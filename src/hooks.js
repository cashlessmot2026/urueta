import { useCallback, useEffect, useRef, useState } from "react";
import { hasSupabase, supabase } from "./supabase";
import { mergeContent, seed } from "./content";

const CACHE_KEY = "urueta-content-v2";

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? mergeContent(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
function writeCache(content) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(content)); } catch { /* modo privado */ }
}

/**
 * Contenido del sitio: pinta al instante desde caché, luego trae Supabase
 * y escucha cambios en tiempo real (lo que edita el personal aparece sin recargar).
 */
export function useSiteContent() {
  const [content, setContent] = useState(() => readCache() || seed);
  const [synced, setSynced] = useState(!hasSupabase);

  useEffect(() => {
    if (!hasSupabase) return;
    let alive = true;
    supabase
      .from("site_content")
      .select("content")
      .eq("id", "main")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return;
        if (!error && data?.content?.site) {
          const next = mergeContent(data.content);
          setContent(next);
          writeCache(next);
        }
        setSynced(true);
      });

    const channel = supabase
      .channel("site-content")
      .on("postgres_changes", { event: "*", schema: "public", table: "site_content", filter: "id=eq.main" }, (payload) => {
        const next = payload.new?.content;
        if (next?.site) {
          const merged = mergeContent(next);
          setContent(merged);
          writeCache(merged);
        }
      })
      .subscribe();

    return () => { alive = false; supabase.removeChannel(channel); };
  }, []);

  const save = useCallback(async (next) => {
    setContent(next);
    writeCache(next);
    if (!hasSupabase) return { error: null };
    const { error } = await supabase
      .from("site_content")
      .upsert({ id: "main", content: next, updated_at: new Date().toISOString() });
    return { error };
  }, []);

  return { content, save, synced };
}

export function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef();
  const show = useCallback((text, tone = "ok") => {
    clearTimeout(timer.current);
    setToast({ text, tone, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), 4200);
  }, []);
  const hide = useCallback(() => setToast(null), []);
  return { toast, show, hide };
}

export function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

/** Bloquea el scroll del body mientras hay un modal abierto (importante en iOS). */
export function useLockBody(locked) {
  useEffect(() => {
    if (!locked) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [locked]);
}

/** Cierra con Escape. */
export function useEscape(onClose, active = true) {
  useEffect(() => {
    if (!active) return;
    const on = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose, active]);
}
