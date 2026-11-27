import React, { useState } from "react";
import { AlertTriangle, Loader2, Send } from "lucide-react";
import { Modal } from "./ui";
import { hasSupabase, supabase } from "../supabase";

export const CONSENT_VERSION = "2026-11-v2";

const CONFIG = {
  cita: {
    title: "Agendar cita presencial",
    intro: "Elige el servicio y una fecha. Te contactamos para confirmar la hora.",
    table: "appointments",
  },
  virtual: {
    title: "Solicitar valoración virtual",
    intro: "Atención por videollamada. Te enviamos el enlace cuando confirmemos.",
    table: "appointments",
  },
  prevaloracion: {
    title: "Contarnos sobre tu piel",
    intro: "Un dermatólogo revisa tu caso y te indica el siguiente paso. Esto no es un diagnóstico.",
    table: "preassessments",
  },
};

const SERVICES = ["Consulta dermatológica", "Control", "Procedimiento estético", "Evaluación de lunares", "Otro"];

export default function RequestModal({ kind, service, procedures, onClose, onDone, notify }) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [redFlag, setRedFlag] = useState("No");
  const cfg = CONFIG[kind];
  if (!cfg) return null;

  const serviceOptions = [...new Set([...SERVICES, ...procedures.map((p) => p.name)])];
  const today = new Date();
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  const minDate = today.toISOString().slice(0, 10);

  async function submit(e) {
    e.preventDefault();
    if (!consent) { notify("Marca la autorización de datos para enviar la solicitud.", "error"); return; }
    const fd = new FormData(e.currentTarget);
    const clean = (k) => String(fd.get(k) || "").trim() || null;
    const base = {
      patient_name: clean("patient_name"),
      document_number: clean("document_number"),
      email: clean("email"),
      phone: clean("phone"),
      consent: true,
      consent_text_version: CONSENT_VERSION,
    };
    const record = kind === "prevaloracion"
      ? { ...base, age: Number(fd.get("age")) || null, body_area: clean("body_area"), symptoms: clean("symptoms"), red_flags: clean("red_flags"), service: service || null, source: "web" }
      : { ...base, type: kind === "virtual" ? "virtual" : "in_person", service: clean("service"), preferred_date: clean("preferred_date"), preferred_time: clean("preferred_time"), message: clean("message") };

    setBusy(true);
    try {
      if (!hasSupabase) throw new Error("La base de datos no está configurada.");
      const { error } = await supabase.from(cfg.table).insert(record);
      if (error) throw error;
      onDone(kind, record);
    } catch (err) {
      notify("No se pudo enviar la solicitud. Revisa tu conexión o escríbenos por WhatsApp. (" + (err.message || "error") + ")", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={cfg.title}>
      <p className="sheet__intro">{cfg.intro}</p>
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <label className="field">Nombre completo<input name="patient_name" required maxLength={120} autoComplete="name" placeholder="Nombre y apellidos" /></label>
          <label className="field"><span>Documento <span className="opt">(opcional)</span></span><input name="document_number" maxLength={30} inputMode="numeric" placeholder="Número de documento" /></label>
          <label className="field">Correo electrónico<input name="email" type="email" required maxLength={160} autoComplete="email" inputMode="email" placeholder="tu@correo.com" /></label>
          <label className="field">Celular o WhatsApp<input name="phone" type="tel" required maxLength={30} autoComplete="tel" inputMode="tel" placeholder="300 000 0000" /></label>

          {kind !== "prevaloracion" && <>
            <label className="field">Servicio
              <select name="service" required defaultValue={service || ""}>
                <option value="" disabled>Selecciona un servicio</option>
                {serviceOptions.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label className="field">Fecha preferida<input name="preferred_date" type="date" required min={minDate} /></label>
            <label className="field">Franja horaria
              <select name="preferred_time" defaultValue="Mañana">
                <option>Mañana</option><option>Tarde</option><option>Cualquiera</option>
              </select>
            </label>
            <label className="field field--wide"><span>Comentario <span className="opt">(opcional)</span></span><textarea name="message" rows={2} maxLength={800} placeholder="Algo que debamos saber antes de la cita" /></label>
          </>}

          {kind === "prevaloracion" && <>
            {service && <p className="field--wide chip-line">Servicio de interés: <b>{service}</b></p>}
            <label className="field">Edad<input name="age" type="number" min="0" max="120" required inputMode="numeric" /></label>
            <label className="field">Zona de la piel<input name="body_area" required maxLength={120} placeholder="Rostro, espalda, manos…" /></label>
            <label className="field field--wide">¿Qué notas y desde cuándo?<textarea name="symptoms" required rows={4} maxLength={3000} placeholder="Cambios, molestias, tiempo de evolución y tratamientos que has usado." /></label>
            <label className="field field--wide">¿Tienes dolor intenso, fiebre, ampollas extensas o empeora muy rápido?
              <select name="red_flags" value={redFlag} onChange={(e) => setRedFlag(e.target.value)}>
                <option>No</option><option>Sí</option><option>No estoy seguro/a</option>
              </select>
            </label>
            {redFlag === "Sí" && (
              <p className="field--wide alert" role="alert"><AlertTriangle size={18} /> Con estos síntomas acude hoy a un servicio de urgencias. Igual puedes enviarnos la solicitud para hacer seguimiento.</p>
            )}
          </>}
        </div>

        <label className="consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>Autorizo a Urueta Dermatólogo a tratar mis datos personales y de salud para gestionar esta solicitud y mi atención, según la política de tratamiento de datos (Ley 1581 de 2012). Puedo conocer, actualizar o suprimir mis datos cuando lo pida. No se usarán con fines publicitarios sin mi autorización.</span>
        </label>

        <button className="btn btn--primary btn--full" disabled={busy}>
          {busy ? <Loader2 size={18} className="spin" /> : <Send size={18} />}
          {busy ? "Enviando…" : "Enviar solicitud"}
        </button>
        <p className="fineprint">La solicitud queda pendiente hasta que la confirmemos por teléfono o WhatsApp.</p>
      </form>
    </Modal>
  );
}
