-- =====================================================================
-- Urueta Dermatólogo — esquema v2 (sin pedidos a domicilio)
-- Ejecutar completo en Supabase > SQL Editor. Es idempotente: se puede
-- volver a ejecutar sin perder datos.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Contenido editable del sitio ----------
create table if not exists public.site_content (
  id text primary key,
  content jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------- Solicitudes de cita (presencial / virtual) ----------
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_name text not null,
  document_number text,
  email text not null,
  phone text not null,
  service text,
  preferred_date date,
  type text not null check (type in ('in_person','virtual')),
  consent boolean not null check (consent = true),
  consent_text_version text not null,
  created_at timestamptz not null default now(),
  status text not null default 'pendiente'
);
alter table public.appointments add column if not exists preferred_time text;
alter table public.appointments add column if not exists message text;
alter table public.appointments add column if not exists admin_notes text;

-- ---------- Prevaloraciones ----------
create table if not exists public.preassessments (
  id uuid primary key default gen_random_uuid(),
  patient_name text not null,
  document_number text,
  email text not null,
  phone text not null,
  age int,
  body_area text,
  symptoms text not null,
  red_flags text,
  consent boolean not null check (consent = true),
  consent_text_version text not null,
  source text default 'web',
  status text not null default 'pendiente',
  doctor_notes text,
  created_at timestamptz not null default now()
);
alter table public.preassessments add column if not exists service text;

-- Límites de tamaño para evitar abuso desde el formulario público
do $$ begin
  alter table public.appointments add constraint appointments_len check (
    char_length(patient_name) <= 120 and char_length(email) <= 160 and char_length(phone) <= 30
    and coalesce(char_length(document_number),0) <= 30 and coalesce(char_length(message),0) <= 800
    and coalesce(char_length(service),0) <= 160);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.preassessments add constraint preassessments_len check (
    char_length(patient_name) <= 120 and char_length(email) <= 160 and char_length(phone) <= 30
    and coalesce(char_length(document_number),0) <= 30 and char_length(symptoms) <= 3000
    and coalesce(char_length(body_area),0) <= 120 and (age is null or age between 0 and 120));
exception when duplicate_object then null; end $$;

create index if not exists appointments_created_idx on public.appointments (created_at desc);
create index if not exists preassessments_created_idx on public.preassessments (created_at desc);

-- ---------- Seguridad (RLS) ----------
alter table public.site_content enable row level security;
alter table public.appointments enable row level security;
alter table public.preassessments enable row level security;

-- Contenido: lectura pública, escritura solo admin
drop policy if exists "Public read site content" on public.site_content;
create policy "Public read site content" on public.site_content for select to anon, authenticated using (true);
drop policy if exists "Admin manage site content" on public.site_content;
create policy "Admin manage site content" on public.site_content for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin')
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');

-- Citas: el público solo puede crear (con consentimiento y estado pendiente). Admin lee y actualiza.
drop policy if exists "Public submit appointments with consent" on public.appointments;
create policy "Public submit appointments with consent" on public.appointments for insert to anon, authenticated
  with check (consent = true and status = 'pendiente' and admin_notes is null);
drop policy if exists "Admin read appointments" on public.appointments;
create policy "Admin read appointments" on public.appointments for select to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin');
drop policy if exists "Admin update appointments" on public.appointments;
create policy "Admin update appointments" on public.appointments for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin') with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');
drop policy if exists "Admin delete appointments" on public.appointments;
create policy "Admin delete appointments" on public.appointments for delete to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin');

-- Prevaloraciones
drop policy if exists "Public submit preassessments with consent" on public.preassessments;
create policy "Public submit preassessments with consent" on public.preassessments for insert to anon, authenticated
  with check (consent = true and status = 'pendiente' and doctor_notes is null);
drop policy if exists "Admin read preassessments" on public.preassessments;
create policy "Admin read preassessments" on public.preassessments for select to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin');
drop policy if exists "Admin update preassessments" on public.preassessments;
create policy "Admin update preassessments" on public.preassessments for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin') with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');
drop policy if exists "Admin delete preassessments" on public.preassessments;
create policy "Admin delete preassessments" on public.preassessments for delete to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin');

-- Permisos de tabla explícitos (RLS sigue aplicando encima)
grant select on public.site_content to anon, authenticated;
grant insert, update, delete on public.site_content to authenticated;
grant insert on public.appointments, public.preassessments to anon, authenticated;
grant select, update, delete on public.appointments, public.preassessments to authenticated;

-- ---------- Tiempo real ----------
-- El sitio se actualiza al instante cuando el personal edita contenido,
-- y el panel recibe nuevas solicitudes sin recargar (RLS limita quién las ve).
do $$
declare t text;
begin
  foreach t in array array['site_content','appointments','preassessments'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- Storage: imágenes del sitio (NO fotos clínicas) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-media','site-media',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "Public read site media" on storage.objects;
create policy "Public read site media" on storage.objects for select to anon, authenticated using (bucket_id = 'site-media');
drop policy if exists "Admin upload site media" on storage.objects;
create policy "Admin upload site media" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-media' and (auth.jwt()->'app_metadata'->>'role') = 'admin');
drop policy if exists "Admin update site media" on storage.objects;
create policy "Admin update site media" on storage.objects for update to authenticated
  using (bucket_id = 'site-media' and (auth.jwt()->'app_metadata'->>'role') = 'admin')
  with check (bucket_id = 'site-media' and (auth.jwt()->'app_metadata'->>'role') = 'admin');
drop policy if exists "Admin delete site media" on storage.objects;
create policy "Admin delete site media" on storage.objects for delete to authenticated
  using (bucket_id = 'site-media' and (auth.jwt()->'app_metadata'->>'role') = 'admin');

-- Fila de contenido inicial: vacía = el sitio usa el contenido por defecto hasta que el personal publique.
insert into public.site_content(id, content) values ('main', '{}'::jsonb) on conflict (id) do nothing;

-- =====================================================================
-- DAR ROL DE ADMINISTRADOR (después de crear el usuario en Authentication > Users)
-- Cambia el correo y ejecuta esta línea. El usuario debe volver a iniciar sesión.
-- =====================================================================
-- update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || '{"role":"admin"}'::jsonb where email = 'correo-del-admin@ejemplo.com';
