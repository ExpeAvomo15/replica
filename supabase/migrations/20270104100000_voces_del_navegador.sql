-- Réplica · Las voces pasan a ser las del navegador. Se retira todo lo de los
-- audios generados y cada frase guarda solo su ritmo y su pausa.
-- El bucket "audios", ya sin políticas, se borra aparte con la API de Storage.

-- Si hay algo guardado, no se borra nada: la migración se para aquí.
do $$
begin
  if exists (select 1 from public.audios)
     or exists (select 1 from storage.objects where bucket_id = 'audios') then
    raise exception 'audios_no_vacio';
  end if;
end;
$$;

drop function public.reservar_audio(uuid, uuid, text, integer, integer);
drop function public.cerrar_audio(uuid, text, boolean, integer);
drop table public.audios;
drop policy "archivos audios: leer los mios" on storage.objects;
drop policy "archivos audios: subir los mios" on storage.objects;
drop policy "archivos audios: reemplazar los mios" on storage.objects;
drop policy "archivos audios: borrar los mios" on storage.objects;

-- La voz y la velocidad se recuerdan en cada dispositivo.
alter table public.personajes
  drop column voz_id,
  drop column voz_nombre,
  drop column velocidad;

-- Cómo decir la frase. Nunca se pronuncia.
alter table public.lineas
  drop column direccion,
  add column ritmo text not null default 'normal' check (ritmo in ('lento', 'normal', 'rapido')),
  add column pausa text not null default 'ninguna' check (pausa in ('ninguna', 'corta', 'larga'));

-- Igual que antes, con ritmo y pausa en lugar de la dirección.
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

  insert into public.lineas (id, separata_id, orden, tipo, texto, acotacion, ritmo, pausa)
  select v_lineas[e.n], p_separata, e.n, e.v ->> 'tipo', e.v ->> 'texto', e.v ->> 'acotacion',
         coalesce(e.v ->> 'ritmo', 'normal'), coalesce(e.v ->> 'pausa', 'ninguna')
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
