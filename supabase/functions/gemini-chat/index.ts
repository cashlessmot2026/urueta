// Gemini proxy: la clave solo vive en Supabase Secrets, nunca en React.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SYSTEM = `Eres el asistente de orientación de Urueta Dermatólogo en Colombia.
Ayudas con información general de servicios, procedimientos, productos disponibles en el consultorio, citas y orientación inicial.
No hay venta ni envío de productos a domicilio: los productos se consultan en el consultorio o por WhatsApp.
No eres médico, no diagnostiques, no prescribas, no recomiendes suspender medicamentos ni indiques dosis.
No afirmes que una lesión es benigna o maligna por texto o fotografía. Explica que una valoración profesional es necesaria.
Si hay dificultad para respirar, hinchazón de cara/lengua, reacción alérgica grave, fiebre con erupción extensa, dolor intenso, ampollas extensas, infección que empeora rápidamente, sangrado importante o compromiso ocular, indica buscar atención médica urgente o servicios de emergencia.
No solicites datos innecesarios. Para agendar, indica usar el botón "Agendar cita" o "Valoración virtual" del sitio. No prometas citas confirmadas.
Sé empático, breve y responde en español. No sustituyes la consulta dermatológica.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) throw new Error("Falta configurar GEMINI_API_KEY en Supabase Secrets.");
    const body = await req.json();
    const message = String(body.message || "").slice(0, 4000);
    if (!message.trim()) return Response.json({ error: "Mensaje vacío" }, { status: 400, headers: cors });

    const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const contents = history.map((item: any) => ({
      role: item.role === "model" ? "model" : "user",
      parts: [{ text: String(item.parts?.[0]?.text || "").slice(0, 3000) }]
    })).filter((x: any) => x.parts[0].text);
    if (!contents.length || contents[contents.length - 1].role !== "user" ||
        contents[contents.length - 1].parts[0].text !== message) {
      contents.push({ role: "user", parts: [{ text: message }] });
    }

    const model = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM }] },
          contents,
          generationConfig: { temperature: 0.35, maxOutputTokens: 700 }
        })
      }
    );
    const result = await response.json();
    if (!response.ok) {
      console.error("Gemini API error", response.status, result?.error?.message);
      return Response.json({ error: "El asistente no está disponible temporalmente." }, { status: 502, headers: cors });
    }
    const reply = result.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "No pude generar una respuesta.";
    return Response.json({ reply }, { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (error) {
    console.error(error);
    return Response.json({ error: (error as Error).message || "Error interno" }, { status: 500, headers: cors });
  }
});