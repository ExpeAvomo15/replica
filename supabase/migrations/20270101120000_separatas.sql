-- Réplica · Bloque 1: tabla "separatas", bucket privado y permisos.
-- Solo el usuario con sesión accede, y solo a lo suyo.

-- ---------------------------------------------------------------- Tabla
create table public.separatas (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  titulo         text not null check (char_length(btrim(titulo)) between 1 and 200),
  proyecto       text not null default '' check (char_length(proyecto) <= 200),
  fecha_limite   date,
  tipo_origen    text not null check (tipo_origen in ('pdf', 'texto')),
  ruta_archivo   text,
  texto_original text check (char_length(texto_original) <= 200000),
  estado         text not null default 'subida'
                 check (estado in ('subida', 'procesando', 'lista', 'error')),
  mensaje_error  text,
  creada_en      timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),

  -- Una ficha siempre tiene su original: nunca queda a medias.
  constraint separatas_original_completo check (
    (
      tipo_origen = 'pdf'
      and ruta_archivo is not null
      and ruta_archivo = user_id::text || '/' || id::text || '/original.pdf'
    )
    or (
      tipo_origen = 'texto'
      and ruta_archivo is null
      and texto_original is not null
      and btrim(texto_original) <> ''
    )
  )
);

create index separatas_user_id_fecha_limite_idx
  on public.separatas (user_id, fecha_limite);

create function public.separatas_marcar_actualizada()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizada_en = pg_catalog.now();
  return new;
end;
$$;

revoke execute on function public.separatas_marcar_actualizada() from public, anon, authenticated;

create trigger separatas_actualizada_en
  before update on public.separatas
  for each row execute function public.separatas_marcar_actualizada();

-- ------------------------------------------------------- Permisos y RLS
alter table public.separatas enable row level security;

revoke all on table public.separatas from anon, authenticated;
grant select, insert, update, delete on table public.separatas to authenticated;

create policy "separatas: leer las mias"
  on public.separatas for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "separatas: crear las mias"
  on public.separatas for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "separatas: editar las mias"
  on public.separatas for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "separatas: borrar las mias"
  on public.separatas for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ------------------------------------------- Bucket privado (10 MB, PDF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('separatas', 'separatas', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Los archivos van en {user_id}/{separata_id}/: manda la primera carpeta.
create policy "archivos separatas: leer los mios"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'separatas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "archivos separatas: subir los mios"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'separatas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Necesaria para reintentar una subida sobre la misma ruta (upsert).
create policy "archivos separatas: reemplazar los mios"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'separatas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'separatas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "archivos separatas: borrar los mios"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'separatas'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
