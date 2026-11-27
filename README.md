# Urueta Dermatólogo — PWA (React + Vite + Supabase)

Sitio público instalable (Android, iPhone y PC) con citas presenciales, valoración virtual, prevaloraciones, asistente con IA y un panel de administración para editar todo el contenido.

**Sitio publicado:** https://cashlessmot2026.github.io/urueta/
**Panel del personal:** https://cashlessmot2026.github.io/urueta/#/admin

## Qué hace
- Contenido dinámico desde Supabase con **tiempo real**: lo que el personal edita en el panel aparece en el sitio sin recargar.
- Carga instantánea: el contenido se guarda en caché local y se actualiza en segundo plano. El panel admin se descarga solo cuando se abre.
- Formularios de cita presencial, valoración virtual y prevaloración (con aviso de urgencia).
- Catálogo de productos informativo (consulta por WhatsApp). **No hay carrito ni pedidos a domicilio.**
- Panel: resumen, citas con estados, prevaloraciones con notas del profesional, edición de página principal, promociones, procedimientos, equipo y productos (con subida de imágenes, ocultar/mostrar y orden). Las solicitudes nuevas llegan en tiempo real.
- PWA: manifest con iconos, service worker, soporte de safe-area en iPhone (notch y barra inferior), hoja inferior en móvil.

## 1. Configurar Supabase (una vez)
1. Supabase > **SQL Editor** > pega y ejecuta `supabase/migrations/001_urueta_schema.sql` (también está en la carpeta raíz como `urueta-supabase-schema.sql`). Se puede ejecutar varias veces sin perder datos.
2. **Authentication > Users > Add user**: crea el usuario del personal (correo + contraseña).
3. En SQL Editor dale el rol de administrador (cambia el correo):
   ```sql
   update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || '{"role":"admin"}'::jsonb
   where email = 'correo-del-admin@ejemplo.com';
   ```
4. Entra a `#/admin`, inicia sesión y, en **Página principal**, pon el teléfono, WhatsApp, dirección y horario reales y pulsa **Publicar cambios**.

### Asistente dermatológico con IA
Ejecuta también `supabase/migrations/002_chatbot_dermatologico.sql` (en la carpeta raíz: `urueta-supabase-chatbot.sql`). Crea el bucket **privado** `clinical-images` para las fotos, y agrega a las prevaloraciones las columnas de fotos y del análisis de la IA.

El asistente (Claude con herramientas) puede:
- Orientar con conocimientos de dermatología y hacer preguntas clínicas.
- Recibir **hasta 2 fotos** por conversación (se reducen en el teléfono a 1280 px), guardarlas en privado y dar una **impresión diagnóstica aproximada** con diagnósticos diferenciales. Todo queda pendiente de revisión por un dermatólogo.
- Registrar la **prevaloración** con las fotos y el análisis; el dermatólogo la ve en el panel > Prevaloraciones.
- **Agendar citas presenciales o virtuales**: pide los datos, los confirma con el paciente y crea la solicitud (aparece en el panel con la etiqueta "Chat IA").
- **Consultar el inventario y sugerir productos**: usa el campo "Unidades en inventario" de cada producto (panel > Productos).

Desplegar la función y poner la clave de Claude (de https://console.anthropic.com > API Keys):
```bash
supabase login
supabase link --project-ref pkxnzpzeazvajsbfrjxy
supabase secrets set ANTHROPIC_API_KEY=TU_CLAVE
supabase functions deploy gemini-chat --no-verify-jwt
```
O desde el Dashboard: Edge Functions > `gemini-chat` > Code (pega `supabase/functions/gemini-chat/index.ts`, "Verify JWT" desactivado), y en Edge Functions > Secrets agrega `ANTHROPIC_API_KEY`. La función conserva el nombre `gemini-chat` para no cambiar la URL de la página, pero usa Claude (`claude-opus-5-5`; se puede cambiar con el secreto opcional `ANTHROPIC_MODEL`).

Sin la función desplegada, el chat responde con un mensaje que invita a agendar o escribir por WhatsApp. La clave de Anthropic **nunca** va en el código de la página.

## 2. Desarrollo local
```bash
npm install
npm run dev
```
La URL y la publishable key de Supabase ya vienen por defecto (son públicas; la seguridad la dan las políticas RLS). Para usar otro proyecto, crea `.env` a partir de `.env.example`.

## 3. Publicación
Cada `git push` a `main` compila y publica en GitHub Pages (`.github/workflows/deploy.yml`).

## Archivos principales
- `src/App.jsx` — sitio público.
- `src/components/` — formularios, chat y componentes base.
- `src/admin/` — panel de administración (carga diferida).
- `src/hooks.js` — contenido en tiempo real y caché.
- `src/content.js` — contenido por defecto.
- `supabase/` — esquema SQL y función `gemini-chat`.
- `public/` — manifest, service worker e iconos.

## Antes de producción
- Reemplaza fotos y textos de ejemplo por contenido real autorizado (desde el panel).
- Revisa el texto de autorización de datos (Ley 1581 de 2012) con asesoría legal y publica la política de tratamiento.
- No subas fotos clínicas al bucket público `site-media`.
- Considera CAPTCHA o límite de envíos en formularios si recibes spam.
