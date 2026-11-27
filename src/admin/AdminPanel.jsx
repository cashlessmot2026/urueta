import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  LayoutDashboard, Home, Megaphone, Stethoscope, Package, Users, CalendarDays, ClipboardList,
  LogOut, Plus, Pencil, Trash2, Save, Upload, Loader2, LockKeyhole, ArrowLeft, RefreshCw,
  Eye, EyeOff, ShieldCheck, Phone, Mail, Menu, Bot,
} from "lucide-react";
import { hasSupabase, isAdminUser, supabase } from "../supabase";
import { money, uid } from "../content";
import { useToast } from "../hooks";
import { Brand, Img, Modal, Toast } from "../components/ui";
import "./admin.css";

const TABS = [
  ["resumen", "Resumen", LayoutDashboard],
  ["appointments", "Citas", CalendarDays],
  ["preassessments", "Prevaloraciones", ClipboardList],
  ["site", "Página principal", Home],
  ["banners", "Promociones", Megaphone],
  ["procedures", "Procedimientos", Stethoscope],
  ["doctors", "Equipo", Users],
  ["products", "Productos", Package],
];

// Campos editables por sección: [clave, etiqueta, tipo]
const FIELDS = {
  banners: [["title", "Título"], ["subtitle", "Texto", "textarea"], ["button", "Texto del botón"], ["action", "Acción del botón", "action"], ["image", "Imagen", "image"]],
  procedures: [["name", "Nombre"], ["category", "Categoría"], ["description", "Descripción", "textarea"], ["image", "Imagen", "image"]],
  doctors: [["name", "Nombre"], ["specialty", "Especialidad"], ["credential", "Registro profesional"], ["bio", "Descripción breve", "textarea"], ["image", "Foto", "image"]],
  products: [["name", "Nombre"], ["description", "Descripción", "textarea"], ["price", "Precio (COP, 0 para ocultar)", "number"], ["stock", "Unidades en inventario", "stock"], ["image", "Imagen", "image"]],
};
const SITE_FIELDS = [
  ["heroTitle", "Título principal"], ["tagline", "Frase sobre el título"], ["heroText", "Descripción principal", "textarea"],
  ["heroButton", "Texto del botón principal"], ["heroImage", "Imagen principal", "image"],
  ["phone", "Teléfono"], ["whatsapp", "WhatsApp (con indicativo, ej. 573001234567)"], ["email", "Correo"],
  ["address", "Dirección"], ["mapUrl", "Enlace de Google Maps"], ["hours", "Horario"], ["footer", "Frase del pie de página"],
];
const ACTIONS = [["cita", "Abrir cita presencial"], ["virtual", "Abrir valoración virtual"], ["prevaloracion", "Abrir prevaloración"], ["servicios", "Ir a servicios"], ["productos", "Ir a productos"], ["whatsapp", "Abrir WhatsApp"], ["chat", "Abrir asistente dermatológico"]];

const APPT_STATUS = [["pendiente", "Pendiente"], ["confirmada", "Confirmada"], ["atendida", "Atendida"], ["cancelada", "Cancelada"]];
const PRE_STATUS = [["pendiente", "Pendiente"], ["en_revision", "En revisión"], ["requiere_cita", "Requiere cita"], ["cerrada", "Cerrada"]];

const fmtDate = (d) => (d ? new Date(d).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" }) : "");
const fmtDay = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("es-CO", { dateStyle: "medium" }) : "");

export default function AdminPanel({ content, save }) {
  const [session, setSession] = useState(undefined); // undefined = comprobando
  const { toast, show, hide } = useToast();

  useEffect(() => {
    if (!hasSupabase) { setSession(null); return; }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const isAdmin = isAdminUser(session?.user);

  if (session === undefined) return <div className="admin-loading"><Loader2 className="spin" /> Comprobando sesión…</div>;
  if (!session || !isAdmin) return <><Login session={session} notify={show} /><Toast toast={toast} onClose={hide} /></>;
  return <><Dashboard content={content} save={save} notify={show} user={session.user} /><Toast toast={toast} onClose={hide} /></>;
}

function Login({ session, notify }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!hasSupabase) return notify("Supabase no está configurado.", "error");
    setBusy(true);
    // "admin" (sin @) equivale al correo admin@urueta.co
    const login = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({ email: login.includes("@") ? login : `${login}@urueta.co`, password });
    setBusy(false);
    if (error) return notify("No se pudo iniciar sesión: " + (error.message === "Invalid login credentials" ? "usuario o contraseña incorrectos." : error.message), "error");
    if (!isAdminUser(data.user)) {
      await supabase.auth.signOut();
      notify("Esta cuenta no tiene permisos de administrador.", "error");
    }
  }

  return (
    <div className="login">
      <form className="login__card" onSubmit={submit}>
        <a href="#inicio" className="login__back"><ArrowLeft size={16} /> Volver al sitio</a>
        <Brand />
        <span className="login__icon"><LockKeyhole size={22} /></span>
        <h1>Acceso del personal</h1>
        <p>Ingresa con tu cuenta autorizada.</p>
        {session && !isAdminUser(session.user) && <p className="alert">Tu cuenta inició sesión pero no tiene rol de administrador.</p>}
        <label className="field">Usuario o correo<input type="text" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="admin" /></label>
        <label className="field">Contraseña<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
        <button className="btn btn--primary btn--full" disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : <LockKeyhole size={18} />} Ingresar</button>
      </form>
    </div>
  );
}

function Dashboard({ content, save, notify, user }) {
  const [tab, setTab] = useState("resumen");
  const [nav, setNav] = useState(false);
  const [rows, setRows] = useState({ appointments: [], preassessments: [] });
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [a, p] = await Promise.all([
      supabase.from("appointments").select("*").order("created_at", { ascending: false }).limit(300),
      supabase.from("preassessments").select("*").order("created_at", { ascending: false }).limit(300),
    ]);
    setLoading(false);
    if (a.error || p.error) notify("Error cargando solicitudes: " + (a.error || p.error).message, "error");
    setRows({ appointments: a.data || [], preassessments: p.data || [] });
  }, [notify]);

  useEffect(() => {
    load();
    // Nuevas solicitudes en tiempo real
    const ch = supabase
      .channel("admin-requests")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "appointments" }, (pl) => {
        setRows((r) => ({ ...r, appointments: [pl.new, ...r.appointments] }));
        notify("Nueva solicitud de cita de " + (pl.new.patient_name || "un paciente"));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "preassessments" }, (pl) => {
        setRows((r) => ({ ...r, preassessments: [pl.new, ...r.preassessments] }));
        notify("Nueva prevaloración recibida");
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [load, notify]);

  async function persist(next, msg = "Cambios publicados en el sitio.") {
    const { error } = await save(next);
    if (error) notify("No se pudo guardar: " + error.message, "error");
    else notify(msg);
    return !error;
  }

  async function updateRow(table, id, patch) {
    const { error } = await supabase.from(table).update(patch).eq("id", id);
    if (error) return notify("No se pudo actualizar: " + error.message, "error");
    setRows((r) => ({ ...r, [table]: r[table].map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    notify("Solicitud actualizada.");
  }

  const pendingA = rows.appointments.filter((x) => x.status === "pendiente").length;
  const pendingP = rows.preassessments.filter((x) => x.status === "pendiente").length;
  const badges = { appointments: pendingA, preassessments: pendingP };
  const current = TABS.find((t) => t[0] === tab);

  return (
    <div className="admin">
      <aside className={"admin__side" + (nav ? " is-open" : "")}>
        <div className="admin__brand"><Brand light /></div>
        <nav className="admin__nav">
          {TABS.map(([id, label, Icon]) => (
            <button key={id} className={tab === id ? "is-active" : ""} onClick={() => { setTab(id); setNav(false); }}>
              <Icon size={18} /> <span>{label}</span>{badges[id] > 0 && <em>{badges[id]}</em>}
            </button>
          ))}
        </nav>
        <div className="admin__user">
          <small>{user.email}</small>
          <a href="#inicio" className="admin__link"><Eye size={16} /> Ver sitio</a>
          <button className="admin__link" onClick={() => supabase.auth.signOut()}><LogOut size={16} /> Cerrar sesión</button>
        </div>
      </aside>
      {nav && <div className="admin__scrim" onClick={() => setNav(false)} />}

      <main className="admin__main">
        <header className="admin__top">
          <button className="icon-btn admin__menu" onClick={() => setNav(true)} aria-label="Menú"><Menu size={22} /></button>
          <h1>{current[1]}</h1>
          {(tab === "appointments" || tab === "preassessments" || tab === "resumen") && (
            <button className="btn btn--outline btn--sm" onClick={load} disabled={loading}><RefreshCw size={16} className={loading ? "spin" : ""} /> Actualizar</button>
          )}
        </header>

        {tab === "resumen" && (
          <>
            <div className="stats">
              <Stat label="Citas pendientes" value={pendingA} onClick={() => setTab("appointments")} />
              <Stat label="Prevaloraciones pendientes" value={pendingP} onClick={() => setTab("preassessments")} />
              <Stat label="Citas totales" value={rows.appointments.length} />
              <Stat label="Procedimientos publicados" value={content.procedures.filter((x) => x.active !== false).length} />
            </div>
            <section className="panel">
              <h2>Últimas solicitudes</h2>
              {rows.appointments.length === 0 ? <p className="empty">Aún no hay solicitudes. Las nuevas aparecen aquí en tiempo real.</p> :
                rows.appointments.slice(0, 5).map((r) => <AppointmentRow key={r.id} row={r} onUpdate={updateRow} compact />)}
            </section>
          </>
        )}

        {tab === "appointments" && (
          <section className="panel">
            {rows.appointments.length === 0 ? <p className="empty">Aún no hay solicitudes de citas.</p> :
              rows.appointments.map((r) => <AppointmentRow key={r.id} row={r} onUpdate={updateRow} />)}
          </section>
        )}

        {tab === "preassessments" && (
          <section className="panel">
            <p className="notice"><ShieldCheck size={18} /> Información de salud confidencial. Solo personal autorizado.</p>
            {rows.preassessments.length === 0 ? <p className="empty">Aún no hay prevaloraciones.</p> :
              rows.preassessments.map((r) => <PreassessmentCard key={r.id} row={r} onUpdate={updateRow} />)}
          </section>
        )}

        {tab === "site" && <SiteEditor site={content.site} onSave={(site) => persist({ ...content, site })} notify={notify} />}

        {FIELDS[tab] && <CollectionEditor section={tab} items={content[tab] || []} onSave={(items, msg) => persist({ ...content, [tab]: items }, msg)} notify={notify} />}
      </main>
    </div>
  );
}

function Stat({ label, value, onClick }) {
  const Tag = onClick ? "button" : "div";
  return <Tag className="stat" onClick={onClick}><b>{value}</b><small>{label}</small></Tag>;
}

function StatusSelect({ value, options, onChange }) {
  return (
    <select className={"status status--" + value} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

function AppointmentRow({ row, onUpdate, compact }) {
  return (
    <article className="req">
      <div className="req__main">
        <b>{row.patient_name}{row.source === "chat" && <span className="src-tag">Chat IA</span>}</b>
        <span className="req__meta">{row.type === "virtual" ? "Virtual" : "Presencial"} — {row.service || "Sin servicio"}</span>
        <span className="req__meta">Prefiere {fmtDay(row.preferred_date)}{row.preferred_time ? `, ${row.preferred_time.toLowerCase()}` : ""}</span>
        {!compact && row.message && <p className="req__msg">{row.message}</p>}
        <small>Recibida {fmtDate(row.created_at)}</small>
      </div>
      <div className="req__side">
        <a href={"tel:" + row.phone} className="icon-btn" aria-label="Llamar"><Phone size={17} /></a>
        <a href={"https://wa.me/" + String(row.phone || "").replace(/\D/g, "").replace(/^(?!57)(3\d{9})$/, "57$1")} target="_blank" rel="noreferrer" className="icon-btn" aria-label="WhatsApp">WA</a>
        <a href={"mailto:" + row.email} className="icon-btn" aria-label="Correo"><Mail size={17} /></a>
        <StatusSelect value={row.status || "pendiente"} options={APPT_STATUS} onChange={(s) => onUpdate("appointments", row.id, { status: s })} />
      </div>
    </article>
  );
}

function PreassessmentCard({ row, onUpdate }) {
  const [status, setStatus] = useState(row.status || "pendiente");
  const [notes, setNotes] = useState(row.doctor_notes || "");
  const dirty = status !== (row.status || "pendiente") || notes !== (row.doctor_notes || "");
  return (
    <article className={"pre" + (row.red_flags === "Sí" ? " pre--urgent" : "")}>
      <header>
        <div><b>{row.patient_name}{row.source === "chat" && <span className="src-tag">Chat IA</span>}</b><small>{row.email} — {row.phone}</small></div>
        <small>{fmtDate(row.created_at)}</small>
      </header>
      {row.red_flags === "Sí" && <p className="alert">El paciente reporta señales de alarma.</p>}
      <dl>
        <div><dt>Edad</dt><dd>{row.age ?? "—"}</dd></div>
        <div><dt>Zona</dt><dd>{row.body_area}</dd></div>
        {row.service && <div><dt>Servicio</dt><dd>{row.service}</dd></div>}
        <div><dt>Señales de alarma</dt><dd>{row.red_flags}</dd></div>
      </dl>
      <p className="pre__text">{row.symptoms}</p>
      <ClinicalImages paths={row.image_paths} />
      {row.ai_assessment && (
        <div className="pre__ai">
          <b><Bot size={16} /> Impresión orientativa de la IA (requiere tu revisión)</b>
          <p>{row.ai_assessment}</p>
        </div>
      )}
      <div className="pre__review">
        <label className="field">Estado<StatusSelect value={status} options={PRE_STATUS} onChange={setStatus} /></label>
        <label className="field field--wide">Notas del profesional<textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas internas" /></label>
        <button className="btn btn--primary btn--sm" disabled={!dirty} onClick={() => onUpdate("preassessments", row.id, { status, doctor_notes: notes })}><Save size={16} /> Guardar revisión</button>
      </div>
    </article>
  );
}

/** Fotos clínicas: bucket privado, se muestran con enlaces firmados de 1 hora. */
function ClinicalImages({ paths }) {
  const [urls, setUrls] = useState([]);
  useEffect(() => {
    if (!paths?.length) return;
    let alive = true;
    supabase.storage.from("clinical-images").createSignedUrls(paths, 3600).then(({ data }) => {
      if (alive) setUrls((data || []).map((d) => d.signedUrl).filter(Boolean));
    });
    return () => { alive = false; };
  }, [paths]);
  if (!paths?.length) return null;
  return (
    <div className="pre__imgs">
      {urls.length === 0 ? <small>Cargando {paths.length} foto(s)…</small> :
        urls.map((u, i) => <a key={i} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Foto clínica ${i + 1}`} /></a>)}
    </div>
  );
}

async function uploadImage(file, notify) {
  if (!file) return null;
  if (file.size > 5 * 1024 * 1024) { notify("La imagen supera 5 MB.", "error"); return null; }
  const path = `marketing/${Date.now()}-${file.name.toLowerCase().replace(/[^a-z0-9.-]/g, "-")}`;
  const { error } = await supabase.storage.from("site-media").upload(path, file, { upsert: true, cacheControl: "31536000" });
  if (error) { notify("Error subiendo imagen: " + error.message, "error"); return null; }
  return supabase.storage.from("site-media").getPublicUrl(path).data.publicUrl;
}

function Field({ def, value, onChange, notify }) {
  const [key, label, type] = def;
  const [busy, setBusy] = useState(false);
  if (type === "textarea") return <label className="field field--wide">{label}<textarea rows={3} value={value ?? ""} onChange={(e) => onChange(key, e.target.value)} /></label>;
  if (type === "number") return <label className="field">{label}<input type="number" min="0" step="100" value={value ?? 0} onChange={(e) => onChange(key, Number(e.target.value))} /></label>;
  if (type === "stock") return (
    <label className="field">{label}
      <input type="number" min="0" step="1" value={value ?? ""} placeholder="Vacío = no mostrar" onChange={(e) => onChange(key, e.target.value === "" ? "" : Math.max(0, Math.round(Number(e.target.value))))} />
    </label>
  );
  if (type === "action") return (
    <label className="field">{label}
      <select value={value || "cita"} onChange={(e) => onChange(key, e.target.value)}>{ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </label>
  );
  if (type === "image") return (
    <div className="field field--wide image-field">
      <span>{label}</span>
      <div className="image-field__row">
        {value ? <Img src={value} alt="" /> : <span className="image-field__empty">Sin imagen</span>}
        <div className="image-field__ctrl">
          <label className="btn btn--outline btn--sm">
            {busy ? <Loader2 size={16} className="spin" /> : <Upload size={16} />} Subir imagen
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async (e) => {
              setBusy(true);
              const url = await uploadImage(e.target.files?.[0], notify);
              setBusy(false);
              if (url) onChange(key, url);
              e.target.value = "";
            }} />
          </label>
          <input value={value ?? ""} onChange={(e) => onChange(key, e.target.value)} placeholder="o pega la URL de la imagen" />
        </div>
      </div>
    </div>
  );
  return <label className="field">{label}<input value={value ?? ""} onChange={(e) => onChange(key, e.target.value)} /></label>;
}

function SiteEditor({ site, onSave, notify }) {
  const [form, setForm] = useState(site);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(site), [site]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <form className="panel" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(form); setBusy(false); }}>
      <div className="form-grid">{SITE_FIELDS.map((d) => <Field key={d[0]} def={d} value={form[d[0]]} onChange={set} notify={notify} />)}</div>
      <div className="panel__actions"><button className="btn btn--primary" disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : <Save size={18} />} Publicar cambios</button></div>
    </form>
  );
}

function CollectionEditor({ section, items, onSave, notify }) {
  const [editing, setEditing] = useState(null);
  const fields = FIELDS[section];
  const title = (x) => x.name || x.title || "Sin título";

  async function saveItem(item) {
    const exists = items.some((x) => x.id === item.id);
    const next = exists ? items.map((x) => (x.id === item.id ? item : x)) : [...items, item];
    if (await onSave(next, exists ? "Cambios publicados." : "Elemento agregado y publicado.")) setEditing(null);
  }
  const toggle = (item) => onSave(items.map((x) => (x.id === item.id ? { ...x, active: x.active === false } : x)), item.active === false ? "Ahora es visible en el sitio." : "Oculto del sitio.");
  const remove = (item) => { if (window.confirm(`¿Eliminar "${title(item)}"? No se puede deshacer.`)) onSave(items.filter((x) => x.id !== item.id), "Elemento eliminado."); };
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= items.length) return; const n = [...items]; [n[i], n[j]] = [n[j], n[i]]; onSave(n, "Orden actualizado."); };

  return (
    <section className="panel">
      <div className="panel__head">
        <p>Los cambios se publican en el sitio al instante.</p>
        <button className="btn btn--primary btn--sm" onClick={() => setEditing({ id: uid(), active: true, ...(section === "products" ? { price: 0 } : {}), ...(section === "banners" ? { action: "cita" } : {}) })}><Plus size={16} /> Agregar</button>
      </div>
      {items.length === 0 && <p className="empty">No hay elementos. Agrega el primero.</p>}
      <ul className="manage">
        {items.map((item, i) => (
          <li key={item.id} className={item.active === false ? "is-hidden" : ""}>
            <div className="manage__order">
              <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir">▲</button>
              <button onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Bajar">▼</button>
            </div>
            {item.image ? <Img src={item.image} alt="" /> : <span className="manage__noimg" />}
            <div className="manage__txt">
              <b>{title(item)}</b>
              <small>{item.specialty || item.category || item.subtitle || item.description || ""}</small>
              {section === "products" && (Number(item.price) > 0 || item.stock !== undefined) && <small>{Number(item.price) > 0 ? money(item.price) : ""}{item.stock !== undefined && item.stock !== "" ? `${Number(item.price) > 0 ? " — " : ""}${item.stock} en inventario` : ""}</small>}
            </div>
            <button className="icon-btn" onClick={() => toggle(item)} aria-label={item.active === false ? "Mostrar" : "Ocultar"} title={item.active === false ? "Mostrar" : "Ocultar"}>{item.active === false ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            <button className="icon-btn" onClick={() => setEditing({ ...item })} aria-label="Editar"><Pencil size={17} /></button>
            <button className="icon-btn icon-btn--danger" onClick={() => remove(item)} aria-label="Eliminar"><Trash2 size={17} /></button>
          </li>
        ))}
      </ul>
      {editing && <ItemModal item={editing} fields={fields} onClose={() => setEditing(null)} onSave={saveItem} notify={notify} />}
    </section>
  );
}

function ItemModal({ item, fields, onClose, onSave, notify }) {
  const [form, setForm] = useState(item);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const valid = useMemo(() => Boolean((form.name || form.title || "").trim()), [form]);
  return (
    <Modal open onClose={onClose} title={item.name || item.title ? "Editar" : "Agregar"} wide>
      <form className="form" onSubmit={async (e) => { e.preventDefault(); if (!valid) return; setBusy(true); await onSave(form); setBusy(false); }}>
        <div className="form-grid">
          {fields.map((d) => <Field key={d[0]} def={d} value={form[d[0]]} onChange={set} notify={notify} />)}
          <label className="check field--wide"><input type="checkbox" checked={form.active !== false} onChange={(e) => set("active", e.target.checked)} /> Visible en el sitio</label>
        </div>
        <button className="btn btn--primary btn--full" disabled={busy || !valid}>{busy ? <Loader2 size={18} className="spin" /> : <Save size={18} />} Guardar y publicar</button>
      </form>
    </Modal>
  );
}
