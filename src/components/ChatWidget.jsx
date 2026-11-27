import React, { useEffect, useRef, useState } from "react";
import {
  MessageCircleMore, Send, X, CalendarDays, Video, Stethoscope, ImagePlus, Camera,
  Loader2, CheckCircle2, ClipboardCheck, ShoppingBag, RotateCcw,
} from "lucide-react";
import { hasSupabase, supabase } from "../supabase";
import { useEscape } from "../hooks";
import { money, uid, waLink } from "../content";

const MAX_IMAGES = 2;
const CONSENT_KEY = "urueta-chat-consent-v2";
const GREETING = {
  role: "model",
  text: "Hola, soy el asistente dermatológico de Urueta. Puedo:\n- Orientarte sobre lo que notas en tu piel\n- Valorar hasta **2 fotos** y darte una impresión aproximada (la revisa un dermatólogo)\n- Agendar tu cita presencial o virtual\n- Recomendarte productos y consultar disponibilidad\n\n¿En qué te ayudo?",
};

function newSession() {
  return uid().replace(/[^a-zA-Z0-9-]/g, "");
}

/** Reduce la foto en el teléfono (máx. 1280 px, JPEG) antes de enviarla. */
async function compressImage(file) {
  const bitmap = await (window.createImageBitmap
    ? createImageBitmap(file).catch(() => null)
    : Promise.resolve(null));
  const src = bitmap || await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
  const w = src.width, h = src.height;
  const scale = Math.min(1, 1280 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d").drawImage(src, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  return { mime: "image/jpeg", data: dataUrl.split(",")[1], preview: dataUrl };
}

/** Markdown mínimo y seguro: viñetas "- " y **negritas**. */
function RichText({ text }) {
  const lines = String(text || "").split("\n");
  const out = [];
  let list = [];
  const inline = (t, k) => t.split(/(\*\*[^*]+\*\*)/g).map((seg, i) =>
    seg.startsWith("**") && seg.endsWith("**") ? <b key={k + "-" + i}>{seg.slice(2, -2)}</b> : <React.Fragment key={k + "-" + i}>{seg}</React.Fragment>);
  const flush = (k) => { if (list.length) { out.push(<ul key={"ul" + k}>{list}</ul>); list = []; } };
  lines.forEach((line, i) => {
    const h = line.match(/^\s*#{1,6}\s+(.*)/);
    if (h) { flush(i); out.push(<p key={i}><b>{h[1].replace(/\*\*/g, "")}</b></p>); return; }
    const m = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (m) list.push(<li key={i}>{inline(m[1], i)}</li>);
    else { flush(i); if (line.trim()) out.push(<p key={i}>{inline(line, i)}</p>); }
  });
  flush("end");
  return <>{out}</>;
}

export default function ChatWidget({ onAction, whatsappHref, whatsapp, content }) {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(() => {
    try { return localStorage.getItem(CONSENT_KEY) === "1"; } catch { return false; }
  });
  const [agree, setAgree] = useState(false);
  const [messages, setMessages] = useState([GREETING]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState([]); // fotos listas para enviar
  const [imagePaths, setImagePaths] = useState([]); // fotos ya guardadas en el servidor
  const [session, setSession] = useState(newSession);
  const [error, setError] = useState("");
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const camRef = useRef(null);
  useEscape(() => setOpen(false), open);

  const used = imagePaths.length + pending.length;
  const canAttach = used < MAX_IMAGES && !busy;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open, pending.length]);

  // Permite abrir el chat desde otras partes del sitio
  useEffect(() => {
    const on = (e) => { setOpen(true); if (e.detail?.text) setText(e.detail.text); };
    window.addEventListener("urueta:chat", on);
    return () => window.removeEventListener("urueta:chat", on);
  }, []);

  function accept() {
    setConsent(true);
    try { localStorage.setItem(CONSENT_KEY, "1"); } catch { /* sin almacenamiento */ }
    setTimeout(() => inputRef.current?.focus(), 60);
  }

  function reset() {
    setMessages([GREETING]); setPending([]); setImagePaths([]); setSession(newSession()); setError("");
  }

  async function addFiles(fileList) {
    setError("");
    const files = [...(fileList || [])].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    const room = MAX_IMAGES - used;
    if (!files.length) return;
    if (files.length > room) setError(`Puedes enviar máximo ${MAX_IMAGES} fotos por conversación.`);
    try {
      const done = await Promise.all(files.slice(0, room).map(compressImage));
      setPending((p) => [...p, ...done].slice(0, MAX_IMAGES - imagePaths.length));
    } catch {
      setError("No se pudo leer la foto. Intenta con otra imagen (JPG o PNG).");
    }
  }

  function compactContent() {
    if (!content) return undefined;
    const pick = (list, keys) => (list || []).filter((x) => x.active !== false).map((x) => Object.fromEntries(keys.map((k) => [k, x[k]])));
    return {
      site: { hours: content.site?.hours, address: content.site?.address },
      products: pick(content.products, ["id", "name", "description", "price", "stock", "image"]),
      procedures: pick(content.procedures, ["name", "category", "description"]),
      doctors: pick(content.doctors, ["name", "specialty"]),
    };
  }

  async function send(e, preset) {
    e?.preventDefault();
    const userText = (preset ?? text).trim();
    if ((!userText && !pending.length) || busy || !consent) return;
    const imgs = pending;
    setText(""); setPending([]); setError("");
    const userMsg = { role: "user", text: userText || (imgs.length ? "Te envío mis fotos para que las valores." : ""), images: imgs.map((i) => i.preview) };
    const history = [...messages, userMsg];
    setMessages(history);
    setBusy(true);
    try {
      if (!hasSupabase) throw new Error("sin conexión");
      const call = supabase.functions.invoke("gemini-chat", {
        body: {
          message: userMsg.text,
          history: messages.slice(1).slice(-14).map((m) => ({ role: m.role, text: m.text })),
          images: imgs.map(({ mime, data }) => ({ mime, data })),
          image_paths: imagePaths,
          session_id: session,
          consent: true,
          fallback_content: compactContent(),
        },
      });
      // Nunca dejar al paciente esperando indefinidamente
      const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 120_000));
      const { data, error: err } = await Promise.race([call, timeout]);
      if (err) {
        let msg = "";
        try { msg = (await err.context?.json?.())?.error || ""; } catch { /* */ }
        throw new Error(msg || err.message);
      }
      if (Array.isArray(data?.image_paths)) setImagePaths(data.image_paths);
      setMessages((v) => [...v, { role: "model", text: data?.reply || "No pude generar una respuesta.", actions: data?.actions || [] }]);
    } catch (ex) {
      if (imgs.length) setPending(imgs); // devuelve las fotos para reintentar
      setMessages((v) => [...v, {
        role: "model",
        text: ex?.message === "timeout" ? "La respuesta está tardando demasiado. Intenta de nuevo en un momento, o pide tu cita con el botón **Agendar**." :
          (ex?.message && !/fetch|sin conexión|Function|non-2xx/i.test(ex.message) ? ex.message + "\n" : "") +
          "Ahora no puedo responder. Puedes pedir tu cita con el botón **Agendar** o escribirnos por WhatsApp.",
        fallback: true,
      }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className={"fab fab--chat" + (open ? " is-hidden" : "")} onClick={() => setOpen(true)} aria-label="Abrir asistente dermatológico">
        <MessageCircleMore size={24} />
      </button>

      <section className={"chat" + (open ? " is-open" : "")} aria-label="Asistente dermatológico" aria-hidden={!open}>
        <header className="chat__head">
          <span className="chat__avatar" aria-hidden="true"><Stethoscope size={18} /></span>
          <span className="chat__title"><b>Asistente dermatológico</b><small>{busy ? "Analizando…" : "Urueta, con revisión profesional"}</small></span>
          {messages.length > 1 && <button className="icon-btn" onClick={reset} aria-label="Nueva conversación" title="Nueva conversación"><RotateCcw size={18} /></button>}
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Cerrar asistente"><X size={20} /></button>
        </header>

        <div className="chat__list" ref={listRef}>
          {messages.map((m, i) => (
            <div key={i} className={"msg msg--" + m.role}>
              {m.images?.length > 0 && <div className="msg__imgs">{m.images.map((src, j) => <img key={j} src={src} alt={`Foto ${j + 1} enviada`} />)}</div>}
              {m.text && <div className={"bubble bubble--" + m.role}><RichText text={m.text} />
                {m.fallback && whatsappHref && <a className="bubble__link" href={whatsappHref} target="_blank" rel="noreferrer">Abrir WhatsApp</a>}
              </div>}
              {m.actions?.map((a, j) => <ActionCard key={j} action={a} whatsapp={whatsapp} />)}
            </div>
          ))}
          {busy && <div className="bubble bubble--model bubble--typing" aria-label="Escribiendo"><i /><i /><i /></div>}
        </div>

        {!consent ? (
          <div className="chat__consent">
            <p>Para orientarte, tus mensajes y fotos se procesan con inteligencia artificial (Google Gemini). Las fotos se guardan de forma privada y solo las ve el equipo médico de Urueta. La orientación de la IA es aproximada y <b>no reemplaza la consulta</b>. En una urgencia, acude a un servicio médico o llama al 123.</p>
            <label className="consent consent--chat">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>Autorizo a Urueta Dermatólogo a tratar mis datos personales, de salud y mis fotos para orientarme, agendar mi atención y que un dermatólogo revise mi caso (Ley 1581 de 2012).</span>
            </label>
            <button className="btn btn--primary btn--full" disabled={!agree} onClick={accept}>Aceptar y comenzar</button>
          </div>
        ) : (
          <>
            {messages.length <= 2 && !busy && (
              <div className="chat__quick">
                <button onClick={() => send(null, "Quiero agendar una cita presencial")}><CalendarDays size={16} /> Cita presencial</button>
                <button onClick={() => send(null, "Quiero agendar una cita virtual")}><Video size={16} /> Cita virtual</button>
                <button onClick={() => { send(null, "Quiero hacer una prevaloración con fotos de mi piel"); }}><ClipboardCheck size={16} /> Prevaloración con fotos</button>
                <button onClick={() => send(null, "¿Qué productos tienen disponibles y cuál me recomiendas?")}><ShoppingBag size={16} /> Productos</button>
              </div>
            )}

            {pending.length > 0 && (
              <div className="chat__pending">
                {pending.map((p, i) => (
                  <span key={i} className="thumb">
                    <img src={p.preview} alt={`Foto ${i + 1} por enviar`} />
                    <button onClick={() => setPending((v) => v.filter((_, j) => j !== i))} aria-label="Quitar foto"><X size={14} /></button>
                  </span>
                ))}
                <small>{used}/{MAX_IMAGES} fotos. Escribe qué notas y envía.</small>
              </div>
            )}
            {error && <p className="chat__error" role="alert">{error}</p>}

            <form className="chat__input" onSubmit={send}>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              <button type="button" className="icon-btn chat__attach" onClick={() => fileRef.current?.click()} disabled={!canAttach} aria-label="Adjuntar foto" title={canAttach ? "Adjuntar foto (máx. 2)" : "Máximo 2 fotos"}><ImagePlus size={20} /></button>
              <button type="button" className="icon-btn chat__attach chat__cam" onClick={() => camRef.current?.click()} disabled={!canAttach} aria-label="Tomar foto"><Camera size={20} /></button>
              <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={pending.length ? "Describe qué notas…" : "Escribe tu mensaje"} maxLength={1500} enterKeyHint="send" aria-label="Mensaje" />
              <button className="icon-btn icon-btn--solid" disabled={busy || (!text.trim() && !pending.length)} aria-label="Enviar">{busy ? <Loader2 size={18} className="spin" /> : <Send size={18} />}</button>
            </form>
            <p className="chat__foot">Orientación aproximada por IA. Un dermatólogo revisa cada caso.</p>
          </>
        )}
      </section>
    </>
  );
}

function ActionCard({ action, whatsapp }) {
  if (action.type === "appointment") {
    const date = action.date ? new Date(action.date + "T12:00:00").toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" }) : "";
    return (
      <div className="action action--ok">
        <CheckCircle2 size={20} />
        <div><b>Solicitud de cita {action.modality === "virtual" ? "virtual" : "presencial"} registrada</b>
          <small>{action.service} — {date}{action.time ? `, ${action.time.toLowerCase()}` : ""}. Te confirmaremos la hora por WhatsApp o llamada.</small></div>
      </div>
    );
  }
  if (action.type === "preassessment") {
    return (
      <div className="action action--ok">
        <ClipboardCheck size={20} />
        <div><b>Prevaloración enviada al dermatólogo</b>
          <small>{action.images ? `Con ${action.images} foto(s). ` : ""}Te contactaremos con la revisión profesional.</small></div>
      </div>
    );
  }
  if (action.type === "products" && action.items?.length) {
    return (
      <div className="action-products">
        {action.items.map((p) => (
          <a key={p.id || p.name} className="pcard" href={waLink(whatsapp, `Hola, quiero información sobre el producto: ${p.name}`)} target="_blank" rel="noreferrer">
            {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="pcard__ph" />}
            <b>{p.name}</b>
            {p.price ? <small>{money(p.price)}</small> : null}
            <em className={"avail avail--" + (p.availability || "consultar").replace(/\s/g, "-")}>{p.availability || "consultar"}</em>
          </a>
        ))}
      </div>
    );
  }
  return null;
}
