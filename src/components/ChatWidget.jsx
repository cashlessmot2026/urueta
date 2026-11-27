import React, { useEffect, useRef, useState } from "react";
import { MessageCircleMore, Send, X, CalendarDays, Video, Stethoscope } from "lucide-react";
import { hasSupabase, supabase } from "../supabase";
import { useEscape } from "../hooks";

const GREETING = {
  role: "model",
  text: "Hola, soy el asistente virtual de Urueta. Te oriento sobre nuestros servicios y te ayudo a pedir una cita. No reemplazo una consulta médica.",
};

export default function ChatWidget({ onAction, whatsappHref }) {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(() => {
    try { return localStorage.getItem("urueta-chat-consent") === "1"; } catch { return false; }
  });
  const [messages, setMessages] = useState([GREETING]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  useEscape(() => setOpen(false), open);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  function accept() {
    setConsent(true);
    try { localStorage.setItem("urueta-chat-consent", "1"); } catch { /* sin almacenamiento */ }
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  async function send(e, preset) {
    e?.preventDefault();
    const userText = (preset ?? text).trim();
    if (!userText || busy || !consent) return;
    setText("");
    const history = [...messages, { role: "user", text: userText }];
    setMessages(history);
    setBusy(true);
    try {
      if (!hasSupabase) throw new Error("sin conexión");
      const { data, error } = await supabase.functions.invoke("gemini-chat", {
        body: {
          message: userText,
          history: history.slice(1).slice(-8).map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
        },
      });
      if (error) throw error;
      setMessages((v) => [...v, { role: "model", text: data?.reply || "No pude generar una respuesta." }]);
    } catch {
      setMessages((v) => [...v, {
        role: "model",
        text: "Ahora no puedo responder. Puedes pedir tu cita con el botón Agendar o escribirnos por WhatsApp.",
        fallback: true,
      }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className={"fab fab--chat" + (open ? " is-hidden" : "")} onClick={() => setOpen(true)} aria-label="Abrir asistente virtual">
        <MessageCircleMore size={24} />
      </button>

      <section className={"chat" + (open ? " is-open" : "")} aria-label="Asistente virtual" aria-hidden={!open}>
        <header className="chat__head">
          <span className="chat__avatar" aria-hidden="true"><Stethoscope size={18} /></span>
          <span className="chat__title"><b>Asistente Urueta</b><small>{busy ? "Escribiendo…" : "Responde en segundos"}</small></span>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Cerrar asistente"><X size={20} /></button>
        </header>

        <div className="chat__list" ref={listRef}>
          {messages.map((m, i) => (
            <div key={i} className={"bubble bubble--" + m.role}>
              {m.text}
              {m.fallback && whatsappHref && <a className="bubble__link" href={whatsappHref} target="_blank" rel="noreferrer">Abrir WhatsApp</a>}
            </div>
          ))}
          {busy && <div className="bubble bubble--model bubble--typing" aria-label="Escribiendo"><i /><i /><i /></div>}
        </div>

        {!consent ? (
          <div className="chat__consent">
            <p>Para orientarte, tus mensajes se procesan con un servicio de inteligencia artificial (Google Gemini). No escribas tu nombre, documento ni datos de contacto. Si es una urgencia, acude a un servicio médico.</p>
            <button className="btn btn--primary btn--full" onClick={accept}>Entendido, continuar</button>
          </div>
        ) : (
          <>
            <div className="chat__quick">
              <button onClick={() => { setOpen(false); onAction("cita"); }}><CalendarDays size={16} /> Agendar cita</button>
              <button onClick={() => { setOpen(false); onAction("virtual"); }}><Video size={16} /> Valoración virtual</button>
              <button onClick={() => send(null, "¿Qué procedimientos ofrecen?")}>¿Qué procedimientos ofrecen?</button>
            </div>
            <form className="chat__input" onSubmit={send}>
              <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe tu pregunta" maxLength={1500} enterKeyHint="send" aria-label="Mensaje" />
              <button className="icon-btn icon-btn--solid" disabled={busy || !text.trim()} aria-label="Enviar"><Send size={18} /></button>
            </form>
          </>
        )}
      </section>
    </>
  );
}
