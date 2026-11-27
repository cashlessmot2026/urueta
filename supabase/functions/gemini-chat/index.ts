// =====================================================================
// Asistente dermatológico Urueta — Supabase Edge Function + Gemini
// - La clave de Gemini vive solo en Supabase Secrets (GEMINI_API_KEY).
// - Usa "function calling" para: consultar productos/inventario, consultar
//   servicios, agendar citas (presencial/virtual) y registrar prevaloraciones.
// - Recibe hasta 2 fotos por conversación, las guarda en un bucket PRIVADO
//   y se las muestra a Gemini para una impresión diagnóstica orientativa
//   que SIEMPRE revisa un dermatólogo.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MAX_IMAGES = 2;
const MAX_IMAGE_B64 = 7_000_000; // ~5 MB binarios
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"];
const CONSENT_VERSION = "chat-2026-11-v1";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY")!,
  { auth: { persistSession: false } },
);

function todayBogota() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function weekdayBogota() {
  return new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", weekday: "long" }).format(new Date());
}

function systemPrompt(site: Record<string, string>) {
  return `Eres "Asistente Urueta", el asistente virtual con formación en dermatología del centro Urueta Dermatólogo (Colombia).
Hoy es ${weekdayBogota()} ${todayBogota()} (hora de Colombia). Horario del centro: ${site.hours || "lunes a viernes"}. Dirección: ${site.address || "consultar"}.

TU ROL
- Hablas como un dermatólogo cercano y claro: explicas en lenguaje sencillo, haces preguntas clínicas pertinentes (tiempo de evolución, síntomas, cambios, antecedentes, tratamientos usados, alergias, embarazo cuando aplique) y das orientación general de cuidado de la piel.
- Ayudas a: agendar citas presenciales o virtuales, hacer prevaloraciones, analizar fotos, recomendar productos del inventario y consultar disponibilidad.
- Respondes en español, breve (máximo 6-8 líneas salvo que se pida detalle). Puedes usar viñetas con "- " y **negritas**. No uses encabezados (#) ni tablas.

ANÁLISIS DE FOTOS Y DIAGNÓSTICO APROXIMADO
- Cuando el paciente envíe fotos (máximo 2), descríbelas con terminología dermatológica (tipo de lesión, color, bordes, distribución, tamaño aproximado) y da una **impresión diagnóstica orientativa** con 2-3 diagnósticos diferenciales probables, ordenados por probabilidad.
- Siempre aclara: "Es una orientación aproximada generada por IA; un dermatólogo de Urueta revisará tu caso y las fotos para confirmarlo." Nunca afirmes con certeza que algo es benigno.
- En lunares/lesiones pigmentadas aplica criterios ABCDE; si hay asimetría, bordes irregulares, varios colores, >6 mm, cambios o sangrado, recomienda valoración presencial prioritaria.
- Si la foto no se ve bien, pide otra con buena luz natural, enfocada y con una referencia de tamaño.
- Después de analizar fotos, ofrece registrar la prevaloración para que el dermatólogo la revise.

LÍMITES DE SEGURIDAD
- No prescribas medicamentos de fórmula médica (antibióticos orales, isotretinoína, corticoides potentes, etc.) ni des dosis. Puedes mencionar que existen opciones que el dermatólogo evaluará.
- Productos: solo recomienda productos del inventario de Urueta (usa la herramienta consultar_productos). Si no hay uno adecuado, dilo.
- URGENCIAS: si hay dificultad para respirar, hinchazón de cara/labios/lengua, fiebre con erupción extensa, ampollas extensas o piel que se desprende, dolor intenso, infección que se extiende rápido, compromiso de ojos o sangrado importante: indica acudir YA a urgencias o llamar al 123. No sigas con agendamiento hasta decir esto.
- No hay venta ni envío de productos a domicilio. Los productos se adquieren en el consultorio o se consultan por WhatsApp.

AGENDAR CITAS Y PREVALORACIONES
- Para agendar necesitas: nombre completo, celular, correo, servicio, modalidad (presencial o virtual), fecha preferida (desde hoy, formato AAAA-MM-DD; interpreta "mañana", "el lunes", etc. con la fecha de hoy) y franja (Mañana/Tarde/Cualquiera). Pide los datos que falten de forma natural, de a pocos.
- Para prevaloración necesitas: nombre, celular, correo, edad, zona del cuerpo, qué nota y desde cuándo, y si hay señales de alarma. Incluye en "impresion_ia" tu análisis (y el de las fotos si las hubo).
- ANTES de usar agendar_cita o registrar_prevaloracion, muestra un resumen de los datos y pide confirmación explícita ("¿Confirmo?"). Solo llama la herramienta cuando el paciente confirme.
- La cita queda como SOLICITUD pendiente: el equipo confirma la hora por WhatsApp o llamada. Nunca digas que la hora está confirmada.
- No pidas número de documento salvo que el paciente quiera darlo.`;
}

const tools = [{
  functionDeclarations: [
    {
      name: "consultar_productos",
      description: "Consulta el catálogo e inventario de productos del consultorio (nombre, descripción, precio, unidades disponibles). Úsala para recomendar productos o responder si hay disponibilidad.",
      parameters: {
        type: "object",
        properties: {
          consulta: { type: "string", description: "Palabras clave: tipo de producto, necesidad o tipo de piel (ej. 'protector solar', 'piel grasa', 'hidratante'). Vacío para listar todo." },
          solo_disponibles: { type: "boolean", description: "true para devolver solo productos con unidades en stock." },
        },
      },
    },
    {
      name: "consultar_servicios",
      description: "Lista los procedimientos/servicios y los profesionales del centro.",
    },
    {
      name: "agendar_cita",
      description: "Registra una SOLICITUD de cita (presencial o virtual) después de que el paciente confirmó los datos.",
      parameters: {
        type: "object",
        properties: {
          modalidad: { type: "string", enum: ["presencial", "virtual"] },
          nombre: { type: "string" },
          telefono: { type: "string" },
          correo: { type: "string" },
          servicio: { type: "string" },
          fecha: { type: "string", description: "Fecha preferida AAAA-MM-DD, hoy o posterior." },
          franja: { type: "string", enum: ["Mañana", "Tarde", "Cualquiera"] },
          documento: { type: "string" },
          comentario: { type: "string", description: "Motivo de consulta o resumen breve para el equipo." },
        },
        required: ["modalidad", "nombre", "telefono", "correo", "servicio", "fecha", "franja"],
      },
    },
    {
      name: "registrar_prevaloracion",
      description: "Registra una prevaloración dermatológica (con las fotos que el paciente haya enviado) para revisión de un dermatólogo, después de que el paciente confirmó los datos.",
      parameters: {
        type: "object",
        properties: {
          nombre: { type: "string" },
          telefono: { type: "string" },
          correo: { type: "string" },
          edad: { type: "integer" },
          zona: { type: "string", description: "Zona del cuerpo afectada." },
          sintomas: { type: "string", description: "Descripción del paciente: qué nota, desde cuándo, síntomas, tratamientos usados." },
          senales_alarma: { type: "string", enum: ["Sí", "No", "No estoy seguro/a"] },
          impresion_ia: { type: "string", description: "Tu análisis orientativo: hallazgos, diagnósticos diferenciales probables, nivel de prioridad (baja/media/alta) y recomendación." },
          servicio: { type: "string" },
        },
        required: ["nombre", "telefono", "correo", "zona", "sintomas", "senales_alarma", "impresion_ia"],
      },
    },
  ],
}];

type Ctx = { consent: boolean; imagePaths: string[]; session: string; content: any; actions: any[] };

const s = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

async function runTool(name: string, args: any, ctx: Ctx) {
  const products = (ctx.content?.products || []).filter((p: any) => p.active !== false);

  if (name === "consultar_productos") {
    const q = s(args?.consulta, 120).toLowerCase();
    const words = q.split(/\s+/).filter((w: string) => w.length > 2);
    let list = products.map((p: any) => ({
      id: p.id, nombre: p.name, descripcion: p.description || "", precio: Number(p.price) || null,
      unidades: p.stock === undefined || p.stock === "" || p.stock === null ? null : Number(p.stock),
      image: p.image || "",
    }));
    if (words.length) {
      const scored = list.map((p: any) => ({ p, score: words.filter((w: string) => (p.nombre + " " + p.descripcion).toLowerCase().includes(w)).length }));
      const hits = scored.filter((x: any) => x.score > 0).sort((a: any, b: any) => b.score - a.score).map((x: any) => x.p);
      if (hits.length) list = hits; // si no hay coincidencias, devuelve todo para que la IA elija
    }
    if (args?.solo_disponibles) list = list.filter((p: any) => p.unidades === null || p.unidades > 0);
    const out = list.map((p: any) => ({ ...p, disponibilidad: p.unidades === null ? "consultar" : p.unidades > 0 ? (p.unidades <= 3 ? "pocas unidades" : "disponible") : "agotado" }));
    ctx.actions.push({ type: "products", items: out.slice(0, 6).map((p: any) => ({ id: p.id, name: p.nombre, price: p.precio, availability: p.disponibilidad, image: p.image })) });
    return { productos: out.map(({ image, ...rest }: any) => rest), nota: "Venta solo en consultorio; no hay domicilios." };
  }

  if (name === "consultar_servicios") {
    return {
      servicios: (ctx.content?.procedures || []).filter((p: any) => p.active !== false).map((p: any) => ({ nombre: p.name, categoria: p.category, descripcion: p.description })),
      profesionales: (ctx.content?.doctors || []).filter((d: any) => d.active !== false).map((d: any) => ({ nombre: d.name, especialidad: d.specialty })),
      modalidades: ["Cita presencial en consultorio", "Valoración virtual por videollamada", "Prevaloración por chat con fotos"],
    };
  }

  if (!ctx.consent) return { error: "El paciente no ha autorizado el tratamiento de datos. Pídele que acepte la autorización en el chat." };

  if (name === "agendar_cita") {
    const record = {
      patient_name: s(args.nombre, 120), phone: s(args.telefono, 30), email: s(args.correo, 160).toLowerCase(),
      document_number: s(args.documento, 30) || null, service: s(args.servicio, 160),
      type: args.modalidad === "virtual" ? "virtual" : "in_person", preferred_date: s(args.fecha, 10),
      preferred_time: ["Mañana", "Tarde", "Cualquiera"].includes(args.franja) ? args.franja : "Cualquiera",
      message: s(args.comentario, 800) || null, consent: true, consent_text_version: CONSENT_VERSION, source: "chat",
    };
    if (!record.patient_name || record.phone.replace(/\D/g, "").length < 7) return { error: "Faltan nombre o un celular válido." };
    if (!emailOk(record.email)) return { error: "El correo no es válido." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(record.preferred_date) || record.preferred_date < todayBogota()) return { error: `La fecha debe ser hoy (${todayBogota()}) o posterior, formato AAAA-MM-DD.` };
    const { data, error } = await db.from("appointments").insert(record).select("id").single();
    if (error) { console.error(error); return { error: "No se pudo registrar la cita en el sistema." }; }
    ctx.actions.push({ type: "appointment", modality: record.type, date: record.preferred_date, time: record.preferred_time, service: record.service });
    return { ok: true, id: data.id, estado: "solicitud pendiente de confirmación por el equipo" };
  }

  if (name === "registrar_prevaloracion") {
    const age = Number.isFinite(Number(args.edad)) ? Math.max(0, Math.min(120, Math.round(Number(args.edad)))) : null;
    const record = {
      patient_name: s(args.nombre, 120), phone: s(args.telefono, 30), email: s(args.correo, 160).toLowerCase(),
      age, body_area: s(args.zona, 120), symptoms: s(args.sintomas, 3000), service: s(args.servicio, 160) || null,
      red_flags: ["Sí", "No", "No estoy seguro/a"].includes(args.senales_alarma) ? args.senales_alarma : "No estoy seguro/a",
      ai_assessment: s(args.impresion_ia, 6000), image_paths: ctx.imagePaths, chat_session: ctx.session,
      consent: true, consent_text_version: CONSENT_VERSION, source: "chat",
    };
    if (!record.patient_name || record.phone.replace(/\D/g, "").length < 7) return { error: "Faltan nombre o un celular válido." };
    if (!emailOk(record.email)) return { error: "El correo no es válido." };
    if (!record.symptoms) return { error: "Falta la descripción de lo que nota el paciente." };
    const { data, error } = await db.from("preassessments").insert(record).select("id").single();
    if (error) { console.error(error); return { error: "No se pudo registrar la prevaloración." }; }
    ctx.actions.push({ type: "preassessment", images: ctx.imagePaths.length });
    return { ok: true, id: data.id, fotos_adjuntas: ctx.imagePaths.length, estado: "pendiente de revisión por dermatólogo" };
  }

  return { error: "Herramienta desconocida" };
}

function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ---- Modelos: el principal y respaldos rápidos si tarda o Google lo retira ----
// Medido con la clave del centro: gemini-3.8-flash tardaba >60 s; 3.5-flash ~2 s; los "lite" ~0.7 s.
const FALLBACK_MODELS = ["gemini-3.5-flash", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"];
function modelList() {
  const env = (Deno.env.get("GEMINI_MODEL") || "").trim().replace(/^models\//, "");
  return [...new Set([env, ...FALLBACK_MODELS].filter(Boolean))];
}
const THINKING = ["low", null]; // razonamiento bajo; si el modelo no lo acepta, el valor por defecto

async function gemini(apiKey: string, model: string, payload: any, think: string | null, timeoutMs: number) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      ...payload,
      generationConfig: { maxOutputTokens: 2048, ...(think ? { thinkingConfig: { thinkingLevel: think } } : {}) },
    }),
  });
  return { res, result: await res.json().catch(() => ({})) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const apiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim().replace(/^["']|["']$/g, "");
    if (!apiKey) return json({ error: "Falta configurar GEMINI_API_KEY en Supabase Secrets." }, 500);

    const body = await req.json();

    if (body.diag === true) {
      const out = [];
      for (const m of modelList()) {
        const t0 = Date.now();
        try {
          const { res, result } = await gemini(apiKey, m, { contents: [{ role: "user", parts: [{ text: "Responde solo: ok" }] }] }, "low", 25_000);
          out.push({ model: m, status: res.status, ms: Date.now() - t0, error: res.ok ? undefined : String(result?.error?.message || "").slice(0, 200) });
        } catch (e) {
          out.push({ model: m, status: "timeout", ms: Date.now() - t0, error: (e as Error).message });
        }
      }
      return json({ diag: out });
    }
    const message = s(body.message, 4000);
    const session = s(body.session_id, 64).replace(/[^a-zA-Z0-9-]/g, "") || crypto.randomUUID();
    const consent = body.consent === true;
    let imagePaths: string[] = Array.isArray(body.image_paths)
      ? body.image_paths.filter((p: unknown) => typeof p === "string" && p.startsWith(`chat/${session}/`)).slice(0, MAX_IMAGES)
      : [];
    const images: { mime: string; data: string }[] = Array.isArray(body.images) ? body.images : [];
    if (!message && !images.length) return json({ error: "Mensaje vacío" }, 400);

    // ---- Fotos nuevas: validar, guardar en bucket privado y adjuntar a Gemini ----
    const imageParts: any[] = [];
    if (images.length) {
      if (!consent) return json({ error: "Debes aceptar la autorización de datos de salud para enviar fotos." }, 400);
      if (imagePaths.length + images.length > MAX_IMAGES) return json({ error: `Máximo ${MAX_IMAGES} fotos por conversación.` }, 400);
      for (const img of images) {
        const mime = String(img?.mime || "");
        const data = String(img?.data || "").replace(/^data:[^,]+,/, "");
        if (!ALLOWED_MIME.includes(mime) || !data || data.length > MAX_IMAGE_B64) return json({ error: "Formato o tamaño de imagen no válido (JPG, PNG o WEBP, máx. 5 MB)." }, 400);
        const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
        const path = `chat/${session}/${crypto.randomUUID()}.${ext}`;
        const { error } = await db.storage.from("clinical-images").upload(path, b64ToBytes(data), { contentType: mime, upsert: false });
        if (error) { console.error("upload", error); return json({ error: "No se pudo guardar la imagen." }, 500); }
        imagePaths.push(path);
        imageParts.push({ inlineData: { mimeType: mime, data } });
      }
    }

    // ---- Contenido del sitio (productos, servicios, datos de contacto) ----
    const { data: sc } = await db.from("site_content").select("content").eq("id", "main").maybeSingle();
    const content = sc?.content?.site ? sc.content : (body.fallback_content || {});
    const site = content?.site || {};

    // ---- Historial de conversación ----
    const history = Array.isArray(body.history) ? body.history.slice(-14) : [];
    const contents: any[] = history
      .map((m: any) => ({ role: m.role === "model" ? "model" : "user", parts: [{ text: s(m.text ?? m.parts?.[0]?.text, 3000) }] }))
      .filter((m: any) => m.parts[0].text);
    // Gemini exige que la conversación empiece con el usuario
    while (contents.length && contents[0].role !== "user") contents.shift();
    const userParts: any[] = [...imageParts];
    const text = message || "Te envío estas fotos de mi piel para que las valores.";
    userParts.push({ text: imageParts.length ? `${text}\n\n[El paciente adjuntó ${imageParts.length} foto(s). Fotos totales en la conversación: ${imagePaths.length}/${MAX_IMAGES}.]` : text });
    contents.push({ role: "user", parts: userParts });

    const ctx: Ctx = { consent, imagePaths, session, content, actions: [] };
    const models = modelList();
    let mi = 0;   // modelo actual (se mantiene el que funcione)
    let ti = 0;   // nivel de razonamiento actual
    // Supabase corta la función a los ~150 s: se responde siempre antes de 110 s.
    const deadline = Date.now() + 110_000;
    const payload = () => ({ systemInstruction: { parts: [{ text: systemPrompt(site) }] }, contents, tools });

    let reply = "";
    let timedOut = false;
    let sigStripped = false;
    for (let step = 0; step < 4; step++) {
      let res: Response | null = null, result: any = null;
      // Intenta hasta obtener respuesta: cambia de razonamiento si no se acepta,
      // y de modelo si tarda más de 25 s o no existe.
      while (true) {
        const left = deadline - Date.now();
        if (left < 6_000) { timedOut = true; break; }
        const last = mi >= models.length - 1;
        const t0 = Date.now();
        try {
          ({ res, result } = await gemini(apiKey, models[mi], payload(), THINKING[ti], last ? left - 2_000 : Math.min(25_000, left - 2_000)));
          console.log("Gemini", models[mi], THINKING[ti], res.status, Date.now() - t0, "ms");
        } catch (e) {
          console.error("Gemini lento", models[mi], (e as Error).name, Date.now() - t0, "ms");
          if (last) { timedOut = true; break; }
          mi++; ti = 0; continue;
        }
        if (res.ok) break;
        const msg = String(result?.error?.message || "");
        if (res.status === 400 && /thinking/i.test(msg) && ti < THINKING.length - 1) { ti++; continue; }
        if (res.status === 400 && /signature/i.test(msg) && !sigStripped) {
          // Al cambiar de modelo, las firmas de razonamiento del anterior no sirven
          sigStripped = true;
          for (const c of contents) for (const p of c.parts) { delete p.thoughtSignature; delete p.thought_signature; }
          continue;
        }
        if ((res.status === 404 || res.status === 429 || res.status >= 500) && !last) { mi++; ti = 0; continue; }
        break;
      }
      if (timedOut || !res) break;
      if (!res.ok) {
        const model = models[mi];
        const detail = String(result?.error?.message || "").slice(0, 300);
        const reason = JSON.stringify(result?.error?.details || "");
        console.error("Gemini error", res.status, model, detail, reason);
        let hint = "Error de Gemini.";
        if (/API_KEY_INVALID|API key not valid/i.test(detail + reason)) hint = "La clave GEMINI_API_KEY no es válida. Revisa el secreto en Supabase.";
        else if (res.status === 404) hint = `Ningún modelo disponible (${models.join(", ")}). Define GEMINI_MODEL con un modelo vigente.`;
        else if (res.status === 429) hint = "Se agotó la cuota de Gemini. Revisa el plan o espera unos minutos.";
        else if (res.status === 403) hint = "La clave no tiene permiso para la API de Gemini (Generative Language API) o está restringida.";
        else if (/location is not supported|User location/i.test(detail)) hint = "Gemini no está disponible en la región del servidor de Supabase.";
        return json({ error: "El asistente no está disponible temporalmente.", code: res.status, hint, detail }, 502);
      }
      const cand = result.candidates?.[0];
      const parts: any[] = cand?.content?.parts || [];
      const calls = parts.filter((p) => p.functionCall);
      if (!calls.length) {
        reply = parts.filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
        if (!reply && cand?.finishReason === "SAFETY") reply = "No puedo analizar ese contenido. Por favor agenda una valoración con el dermatólogo.";
        break;
      }
      contents.push({ role: "model", parts }); // se reenvían tal cual (incluye firmas de razonamiento)
      const responses = [];
      for (const c of calls) {
        const out = await runTool(c.functionCall.name, c.functionCall.args || {}, ctx);
        responses.push({ functionResponse: { name: c.functionCall.name, response: out } });
      }
      contents.push({ role: "user", parts: responses });
    }

    // Si no hubo texto final pero sí se ejecutaron acciones, se responde con un resumen.
    if (!reply) {
      const done = ctx.actions.map((a) => a.type);
      if (done.includes("appointment")) reply = "Listo, registré tu solicitud de cita. El equipo te confirmará la hora por WhatsApp o llamada.";
      else if (done.includes("preassessment")) reply = "Listo, envié tu prevaloración al dermatólogo. Te contactaremos con la revisión.";
      else if (done.includes("products")) reply = "Estos son los productos que tenemos. ¿Quieres que te ayude a elegir según tu tipo de piel?";
      else if (timedOut) reply = "Estoy tardando más de lo normal en responder. ¿Puedes repetir tu pregunta en un momento? También puedes agendar con el botón **Agendar**.";
    }

    return json({
      reply: reply || "No pude generar una respuesta. ¿Puedes repetirlo?",
      image_paths: imagePaths,
      session_id: session,
      actions: ctx.actions,
    });
  } catch (error) {
    console.error(error);
    return json({ error: "Error interno del asistente." }, 500);
  }
});
