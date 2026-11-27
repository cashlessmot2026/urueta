-- =====================================================================
-- Urueta Dermatólogo — v3: asistente dermatológico con IA
-- Ejecutar en Supabase > SQL Editor DESPUÉS de 001_urueta_schema.sql.
-- Idempotente: se puede ejecutar varias veces.
-- =====================================================================

-- Origen de cada solicitud (formulario web o chat)
alter table public.appointments add column if not exists source text not null default 'web';

-- Prevaloraciones: fotos clínicas privadas y análisis orientativo de la IA
alter table public.preassessments add column if not exists image_paths text[] not null default '{}';
alter table public.preassessments add column if not exists ai_assessment text;
alter table public.preassessments add column if not exists chat_session text;

-- El público (formulario web) no puede escribir el análisis de IA ni rutas de imágenes:
-- eso solo lo hace la Edge Function con la clave de servicio.
drop policy if exists "Public submit preassessments with consent" on public.preassessments;
create policy "Public submit preassessments with consent" on public.preassessments for insert to anon, authenticated
  with check (consent = true and status = 'pendiente' and doctor_notes is null
              and ai_assessment is null and image_paths = '{}');

drop policy if exists "Public submit appointments with consent" on public.appointments;
create policy "Public submit appointments with consent" on public.appointments for insert to anon, authenticated
  with check (consent = true and status = 'pendiente' and admin_notes is null and source = 'web');

-- ---------- Bucket PRIVADO para fotos clínicas ----------
-- Nadie del público puede leerlas. Solo la Edge Function (clave de servicio) sube,
-- y el personal admin las ve con enlaces firmados temporales.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clinical-images', 'clinical-images', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false;

drop policy if exists "Admin read clinical images" on storage.objects;
create policy "Admin read clinical images" on storage.objects for select to authenticated
  using (bucket_id = 'clinical-images' and (auth.jwt()->'app_metadata'->>'role') = 'admin');
drop policy if exists "Admin delete clinical images" on storage.objects;
create policy "Admin delete clinical images" on storage.objects for delete to authenticated
  using (bucket_id = 'clinical-images' and (auth.jwt()->'app_metadata'->>'role') = 'admin');

-- Inventario: el stock vive en cada producto del contenido del sitio (campo "stock"),
-- editable desde el panel > Productos. No requiere tabla adicional.
