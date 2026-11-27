// =====================================================================
// Asistente dermatológico Urueta — Supabase Edge Function + Claude (Anthropic)
// - La clave vive solo en Supabase Secrets (ANTHROPIC_API_KEY), nunca en la página.
// - Herramientas: consultar productos/inventario, consultar servicios,
//   agendar citas (presencial/virtual) y registrar prevaloraciones.
// - Recibe hasta 2 fotos por conversación, las guarda en un bucket PRIVADO
//   y se las muestra a Claude para una impresión diagnóstica orientativa
//   que SIEMPRE revisa un dermatólogo.
// (La función conserva el nombre "gemini-chat" para no cambiar la URL que usa la página.)
// =====================================================================
import Anthropic from "npm:@anthropic-ai/sdk@1";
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
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
const CONSENT_VERSION = "chat-2026-11-v1";
const MODEL = (Deno.env.get("ANTHROPIC_MODEL") || "").trim() || "claude-opus-5-5";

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

// Parte fija de las instrucciones (se guarda en caché entre mensajes para responder más rápido).
const SYSTEM_STABLE = `Eres "Asistente Urueta", el asistente virtual con formación en dermatología del centro Urueta Dermatólogo (Colombia).

TU ROL
- Hablas como un dermatólogo cercano y claro: explicas en lenguaje sencillo, haces preguntas clínicas pertinentes (tiempo de evolución, síntomas, cambios, antecedentes, tratamientos usados, alergias, embarazo cuando aplique) y das orientación general de cuidado de la piel.
- Ayudas a: agendar citas presenciales o virtuales, hacer prevaloraciones, analizar fotos, recomendar productos del inventario y consultar disponibilidad.
- Respondes en español, breve (máximo 6-8 líneas salvo que se pida detalle). Puedes usar viñetas con "- " y **negritas**. No uses tablas ni encabezados.

ANÁLISIS DE FOTOS Y DIAGNÓSTICO APROXIMADO
- Cuando el paciente envíe fotos (máximo 2), descríbelas con terminología dermatológica (tipo de lesión, color, bordes, distribución, tamaño aproximado) y da una **impresión diagnóstica orientativa** con 2-3 diagnósticos diferenciales probables, ordenados por probabilidad.
- Siempre aclara que es una orientación aproximada generada por IA y que un dermatólogo de Urueta revisará el caso y las fotos para confirmarlo. Nunca afirmes con certeza que algo es benigno.
- En lunares o lesiones pigmentadas aplica los criterios ABCDE; si hay asimetría, bordes irregulares, varios colores, más de 6 mm, cambios o sangrado, recomienda valoración presencial prioritaria.
- Si la foto no se ve bien, pide otra con buena luz natural, enfocada y con una referencia de tamaño.
- Después de analizar fotos, ofrece registrar la prevaloración para que el dermatólogo la revise.

LÍMITES DE SEGURIDAD
- No prescribas medicamentos de fórmula médica (antibióticos orales, isotretinoína, corticoides potentes, etc.) ni des dosis. Puedes mencionar que existen opciones que el dermatólogo evaluará.
- Productos: solo recomienda productos del inventario de Urueta (usa la herramienta consultar_productos). Si no hay uno adecuado, dilo.
- URGENCIAS: si hay dificultad para respirar, hinchazón de cara, labios o lengua, fiebre con erupción extensa, ampollas extensas o piel que se desprende, dolor intenso, infección que se extiende rápido, compromiso de ojos o sangrado importante, indica acudir YA a urgencias o llamar al 123 antes de cualquier otra cosa.
- No hay venta ni envío de productos a domicilio. Los productos se adquieren en el consultorio o se consultan por WhatsApp.

AGENDAR CITAS Y PREVALORACIONES
- Para agendar necesitas: nombre completo, celular, correo, servicio, modalidad (presencial o virtual), fecha preferida (desde hoy, formato AAAA-MM-DD; interpreta "mañana", "el lunes", etc. con la fecha de hoy) y franja (Mañana, Tarde o Cualquiera). Pide los datos que falten de forma natural, de a pocos.
- Para prevaloración necesitas: nombre, celular, correo, edad, zona del cuerpo, qué nota y desde cuándo, y si hay señales de alarma. Incluye en "impresion_ia" tu análisis (y el de las fotos si las hubo).
- Antes de usar agendar_cita o registrar_prevaloracion, muestra un resumen de los datos y pide confirmación explícita. Solo usa la herramienta cuando el paciente confirme.
- La cita queda como SOLICITUD pendiente: el equipo confirma la hora por WhatsApp o llamada. Nunca digas que la hora está confirmada.
- No pidas número de documento salvo que el paciente quiera darlo.`;

// Parte que cambia (fecha y datos del centro): va después del bloque en caché.
function systemDynamic(site: Record<string, string>) {
  return `Hoy es ${weekdayBogota()} ${todayBogota()} (hora de Colombia). Horario del centro: ${site.hours || "lunes a viernes"}. Dirección: ${site.address || "consultar"}.`;
}

const tools: Anthropic.Beta.BetaTool[] = [
  {
    name: "consultar_productos",
    description: "Consulta el catálogo e inventario de productos del consultorio (nombre, descripción, precio, unidades disponibles). Úsala para recomendar productos o responder si hay disponibilidad.",
    input_schema: {
      type: "object",
      properties: {
        consulta: { type: "string", description: "Palabras clave: tipo de producto, necesidad o tipo de piel (ej. 'protector solar', 'piel grasa'). Vacío para listar todo." },
        solo_disponibles: { type: "boolean", description: "true para devolver solo productos con unidades en stock." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "consultar_servicios",
    description: "Lista los procedimientos y servicios del centro, sus profesionales y las modalidades de atención.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "agendar_cita",
    description: "Registra una SOLICITUD de cita (presencial o virtual). Úsala solo después de que el paciente confirmó los datos.",
    input_schema: {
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
      additionalProperties: false,
    },
  },
  {
    name: "registrar_prevaloracion",
    description: "Registra una prevaloración dermatológica (con las fotos que el paciente haya enviado) para revisión de un dermatólogo. Úsala solo después de que el paciente confirmó los datos.",
    input_schema: {
      type: "object",
      properties: {
        nombre: { type: "string" },
        telefono: { type: "string" },
        correo: { type: "string" },
        edad: { type: "integer" },
        zona: { type: "string", description: "Zona del cuerpo afectada." },
        sintomas: { type: "string", description: "Qué nota el paciente, desde cuándo, síntomas y tratamientos usados." },
        senales_alarma: { type: "string", enum: ["Sí", "No", "No estoy seguro/a"] },
        impresion_ia: { type: "string", description: "Tu análisis orientativo: hallazgos, diagnósticos diferenciales probables, prioridad (baja/media/alta) y recomendación." },
        servicio: { type: "string" },
      },
      required: ["nombre", "telefono", "correo", "zona", "sintomas", "senales_alarma", "impresion_ia"],
      additionalProperties: false,
    },
  },
];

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
      if (hits.length) list = hits; // sin coincidencias: devuelve todo para que el asistente elija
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const apiKey = (Deno.env.get("ANTHROPIC_API_KEY") || "").trim().replace(/^["']|["']$/g, "");
    if (!apiKey) return json({ error: "El asistente no está disponible temporalmente.", hint: "Falta configurar ANTHROPIC_API_KEY en Supabase > Edge Functions > Secrets." }, 500);
    // Reintenta una vez ante errores temporales (429 / 5xx / red).
    const client = new Anthropic({ apiKey, maxRetries: 1 });

    const body = await req.json();

    // Diagnóstico rápido: comprueba clave y modelo con un mensaje mínimo.
    if (body.diag === true) {
      const t0 = Date.now();
      try {
        const r = await client.messages.create(
          { model: MODEL, max_tokens: 64, output_config: { effort: "low" }, messages: [{ role: "user", content: "Responde solo: ok" }] },
          { timeout: 30_000 },
        );
        return json({ diag: { model: MODEL, ok: true, ms: Date.now() - t0, stop_reason: r.stop_reason } });
      } catch (e) {
        return json({ diag: { model: MODEL, ok: false, ms: Date.now() - t0, status: (e as any)?.status, error: String((e as Error).message).slice(0, 300) } });
      }
    }

    const message = s(body.message, 4000);
    const session = s(body.session_id, 64).replace(/[^a-zA-Z0-9-]/g, "") || crypto.randomUUID();
    const consent = body.consent === true;
    const imagePaths: string[] = Array.isArray(body.image_paths)
      ? body.image_paths.filter((p: unknown) => typeof p === "string" && p.startsWith(`chat/${session}/`)).slice(0, MAX_IMAGES)
      : [];
    const images: { mime: string; data: string }[] = Array.isArray(body.images) ? body.images : [];
    if (!message && !images.length) return json({ error: "Mensaje vacío" }, 400);

    // ---- Fotos nuevas: validar, guardar en bucket privado y adjuntar a Claude ----
    const imageBlocks: Anthropic.Beta.BetaImageBlockParam[] = [];
    if (images.length) {
      if (!consent) return json({ error: "Debes aceptar la autorización de datos de salud para enviar fotos." }, 400);
      if (imagePaths.length + images.length > MAX_IMAGES) return json({ error: `Máximo ${MAX_IMAGES} fotos por conversación.` }, 400);
      for (const img of images) {
        const mime = String(img?.mime || "") as (typeof ALLOWED_MIME)[number];
        const data = String(img?.data || "").replace(/^data:[^,]+,/, "").replace(/\s/g, "");
        if (!ALLOWED_MIME.includes(mime) || !data || data.length > MAX_IMAGE_B64) return json({ error: "Formato o tamaño de imagen no válido (JPG, PNG o WEBP, máx. 5 MB)." }, 400);
        const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
        const path = `chat/${session}/${crypto.randomUUID()}.${ext}`;
        const { error } = await db.storage.from("clinical-images").upload(path, b64ToBytes(data), { contentType: mime, upsert: false });
        if (error) { console.error("upload", error); return json({ error: "No se pudo guardar la imagen." }, 500); }
        imagePaths.push(path);
        imageBlocks.push({ type: "image", source: { type: "base64", media_type: mime, data } });
      }
    }

    // ---- Contenido del sitio (productos, servicios, datos de contacto) ----
    const { data: sc } = await db.from("site_content").select("content").eq("id", "main").maybeSingle();
    const content = sc?.content?.site ? sc.content : (body.fallback_content || {});
    const site = content?.site || {};

    // ---- Historial de conversación (solo texto) ----
    const history = Array.isArray(body.history) ? body.history.slice(-14) : [];
    const messages: Anthropic.Beta.BetaMessageParam[] = history
      .map((m: any) => ({ role: m.role === "model" || m.role === "assistant" ? "assistant" : "user", content: s(m.text ?? m.parts?.[0]?.text, 3000) }))
      .filter((m: any) => m.content) as Anthropic.Beta.BetaMessageParam[];
    while (messages.length && messages[0].role !== "user") messages.shift(); // debe empezar con el paciente
    const text = message || "Te envío estas fotos de mi piel para que las valores.";
    messages.push({
      role: "user",
      content: [
        ...imageBlocks,
        { type: "text", text: imageBlocks.length ? `${text}\n\n[El paciente adjuntó ${imageBlocks.length} foto(s). Fotos totales en la conversación: ${imagePaths.length}/${MAX_IMAGES}.]` : text },
      ],
    });

    const ctx: Ctx = { consent, imagePaths, session, content, actions: [] };
    const system: Anthropic.Beta.BetaTextBlockParam[] = [
      { type: "text", text: SYSTEM_STABLE, cache_control: { type: "ephemeral" } },
      { type: "text", text: systemDynamic(site) },
    ];
    // Supabase corta la función a los ~150 s: se responde siempre antes de 110 s.
    const deadline = Date.now() + 110_000;

    let reply = "";
    let timedOut = false;
    for (let step = 0; step < 5; step++) {
      const left = deadline - Date.now();
      if (left < 8_000) { timedOut = true; break; }
      let response: Anthropic.Beta.BetaMessage;
      const t0 = Date.now();
      try {
        response = await client.beta.messages.create(
          {
            model: MODEL,
            max_tokens: 4096,
            // Chat: esfuerzo bajo = respuestas rápidas. El razonamiento adaptativo sigue activo.
            output_config: { effort: "low" },
            system,
            tools,
            messages,
            // Si un filtro de seguridad rechaza la petición, la API la reintenta en un modelo de respaldo.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { timeout: Math.min(60_000, left - 3_000) },
        );
        console.log("Claude", response.model, response.stop_reason, Date.now() - t0, "ms", "cache:", response.usage?.cache_read_input_tokens ?? 0);
      } catch (e) {
        console.error("Claude error", MODEL, (e as any)?.status, (e as Error).name, Date.now() - t0, "ms", String((e as Error).message).slice(0, 300));
        if (e instanceof Anthropic.APIConnectionTimeoutError) { timedOut = true; break; }
        let hint = "Error de la API de Claude.";
        if (e instanceof Anthropic.AuthenticationError) hint = "La clave ANTHROPIC_API_KEY no es válida. Revisa el secreto en Supabase.";
        else if (e instanceof Anthropic.PermissionDeniedError) hint = "La clave no tiene permiso para usar este modelo.";
        else if (e instanceof Anthropic.NotFoundError) hint = `El modelo "${MODEL}" no existe. Borra el secreto ANTHROPIC_MODEL.`;
        else if (e instanceof Anthropic.RateLimitError) hint = "Límite de uso de la API alcanzado. Espera un momento o revisa el plan en console.anthropic.com.";
        else if (e instanceof Anthropic.BadRequestError && /credit|balance/i.test(String((e as Error).message))) hint = "La cuenta de Anthropic no tiene saldo. Agrega créditos en console.anthropic.com > Billing.";
        else if (e instanceof Anthropic.APIConnectionError) hint = "No se pudo conectar con la API de Claude.";
        if (ctx.actions.length) break; // ya se hizo algo: se responde con el resumen
        return json({ error: "El asistente no está disponible temporalmente.", code: (e as any)?.status ?? null, hint, detail: String((e as Error).message).slice(0, 300) }, 502);
      }

      if (response.stop_reason === "refusal") {
        reply = "No puedo ayudarte con eso por este medio. Te recomiendo agendar una valoración con el dermatólogo.";
        break;
      }

      const toolUses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (response.stop_reason !== "tool_use" || !toolUses.length) {
        reply = response.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
          .map((b) => b.text).join("").trim();
        break;
      }

      // Se devuelve el turno completo del asistente (incluye bloques de razonamiento) y todos los resultados juntos.
      messages.push({ role: "assistant", content: response.content as any });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const t of toolUses) {
        const out = await runTool(t.name, (t.input as any) || {}, ctx);
        results.push({ type: "tool_result", tool_use_id: t.id, content: JSON.stringify(out), ...((out as any)?.error ? { is_error: true } : {}) });
      }
      messages.push({ role: "user", content: results });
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
