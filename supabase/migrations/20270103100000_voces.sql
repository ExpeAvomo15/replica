-- Réplica · Voces: dirección de cada frase, voz de cada personaje y audios.
-- Mismas reglas que antes: cada usuario accede solo a lo suyo.

-- Indicación para la voz (emoción, intención, ritmo). Nunca se pronuncia.
alter table public.lineas
  add column direccion text check (char_length(direccion) <= 200);

alter table public.personajes
  add column voz_id     text check (char_length(voz_id) <= 100),
  add column voz_nombre text check (char_length(voz_nombre) <= 200),
  add column velocidad  numeric(3, 2) not null default 1 check (velocidad between 0.7 and 1.3);

-- ------------------------------------------------------------- Audios
-- Un audio por frase, voz y dirección (resumidos en "clave"). También es el
-- registro de caracteres gastados: sobrevive al borrado de la separata.
-- Nunca guarda texto.
create table public.audios (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  separata_id uuid,
  linea_id    uuid not null,
  clave       text not null check (clave ~ '^[0-9a-f]{64}$'),
  caracteres  integer not null default 0 check (caracteres >= 0),
  listo       boolean not null default false,
  -- Con valor mientras se está generando.
  iniciado_en timestamptz,
  creado_en   timestamptz not null default now(),
  foreign key (separata_id, user_id)
    references public.separatas (id, user_id) on delete set null (separata_id),
  constraint audios_unico unique (user_id, linea_id, clave)
);
create index audios_separata_idx on public.audios (separata_id, user_id);

alter table public.audios enable row level security;
revoke all on table public.audios from anon, authenticated;
-- Sin borrar: es también el registro del gasto.
grant select, insert, update on table public.audios to authenticated;

create policy "audios: leer los mios" on public.audios
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "audios: crear los mios" on public.audios
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "audios: editar los mios" on public.audios
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------- Bucket privado (5 MB, MP3)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audios', 'audios', false, 5242880, array['audio/mpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Los archivos van en {user_id}/{separata_id}/: manda la primera carpeta.
create policy "archivos audios: leer los mios"
  on storage.objects for select to authenticated
  using (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "archivos audios: subir los mios"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "archivos audios: reemplazar los mios"
  on storage.objects for update to authenticated
  using (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "archivos audios: borrar los mios"
  on storage.objects for delete to authenticated
  using (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------- Funciones
-- Reserva un audio antes de gastar. Bloquea la separata: dos peticiones a la
-- vez ni generan lo mismo dos veces ni se saltan el límite de la escena.
create function public.reservar_audio(
  p_separata uuid, p_linea uuid, p_clave text, p_caracteres integer, p_limite integer
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_audio public.audios;
begin
  perform 1 from public.separatas where id = p_separata and estado = 'lista' for update;
  if not found then
    raise exception 'separata_no_disponible';
  end if;
  perform 1 from public.lineas where id = p_linea and separata_id = p_separata;
  if not found then
    raise exception 'linea_no_encontrada';
  end if;

  select * into v_audio from public.audios where linea_id = p_linea and clave = p_clave;
  if v_audio.listo then
    return 'listo';
  end if;
  if v_audio.iniciado_en > now() - interval '3 minutes' then
    return 'ocupado';
  end if;
  if p_caracteres + (
    select coalesce(sum(caracteres), 0) from public.audios where separata_id = p_separata
  ) > p_limite then
    return 'limite';
  end if;

  insert into public.audios (separata_id, linea_id, clave, caracteres, iniciado_en)
  values (p_separata, p_linea, p_clave, p_caracteres, now())
  on conflict on constraint audios_unico do update
    set caracteres = public.audios.caracteres + excluded.caracteres,
        iniciado_en = excluded.iniciado_en;
  return 'reservado';
end;
$$;

-- Devuelve false si la separata se ha borrado mientras se generaba.
create function public.cerrar_audio(
  p_linea uuid, p_clave text, p_listo boolean, p_devolver integer
)
returns boolean
language sql
set search_path = ''
as $$
  update public.audios
  set listo = p_listo,
      iniciado_en = null,
      caracteres = greatest(caracteres - p_devolver, 0)
  where linea_id = p_linea and clave = p_clave
  returning separata_id is not null;
$$;

revoke execute on function
  public.reservar_audio(uuid, uuid, text, integer, integer),
  public.cerrar_audio(uuid, text, boolean, integer)
from public, anon;
grant execute on function
  public.reservar_audio(uuid, uuid, text, integer, integer),
  public.cerrar_audio(uuid, text, boolean, integer)
to authenticated;

-- La app ya no mueve líneas ni une personajes.
drop function public.mover_linea(uuid, boolean);
drop function public.unir_personajes(uuid, uuid);

-- Igual que antes, guardando también la dirección de cada frase.
create or replace function public.guardar_analisis(p_separata uuid, p_analisis uuid, p_resultado jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_mi_nombre text;
  v_personajes uuid[];
  v_lineas uuid[];
begin
  perform 1 from public.separatas
  where id = p_separata and analisis_id = p_analisis and estado = 'procesando'
  for update;
  if not found then
    raise exception 'analisis_no_vigente';
  end if;

  select p.nombre into v_mi_nombre
  from public.separatas s join public.personajes p on p.id = s.mi_personaje_id
  where s.id = p_separata;

  delete from public.lineas where separata_id = p_separata;
  delete from public.personajes where separata_id = p_separata;

  select array_agg(gen_random_uuid()) into v_personajes
  from jsonb_array_elements(p_resultado -> 'personajes');
  select array_agg(gen_random_uuid()) into v_lineas
  from jsonb_array_elements(p_resultado -> 'lineas');

  insert into public.personajes
    (id, separata_id, orden, nombre, sexo, edad, caracter, relacion, acento)
  select v_personajes[e.n], p_separata, e.n, e.v ->> 'nombre', e.v ->> 'sexo', e.v ->> 'edad',
         e.v ->> 'caracter', e.v ->> 'relacion', e.v ->> 'acento'
  from jsonb_array_elements(p_resultado -> 'personajes') with ordinality as e(v, n);

  insert into public.lineas (id, separata_id, orden, tipo, texto, acotacion, direccion)
  select v_lineas[e.n], p_separata, e.n, e.v ->> 'tipo', e.v ->> 'texto', e.v ->> 'acotacion',
         e.v ->> 'direccion'
  from jsonb_array_elements(p_resultado -> 'lineas') with ordinality as e(v, n);

  insert into public.lineas_personajes (linea_id, personaje_id, separata_id)
  select distinct v_lineas[e.n], v_personajes[q.i::integer + 1], p_separata
  from jsonb_array_elements(p_resultado -> 'lineas') with ordinality as e(v, n)
  cross join lateral jsonb_array_elements_text(e.v -> 'personajes') as q(i);

  update public.separatas
  set estado = 'lista',
      mensaje_error = null,
      resumen = p_resultado ->> 'resumen',
      analisis_id = null,
      analisis_reintentar = false,
      mi_personaje_id = (
        select id from public.personajes
        where separata_id = p_separata and lower(nombre) = lower(v_mi_nombre)
        order by orden limit 1
      )
  where id = p_separata;
end;
$$;
