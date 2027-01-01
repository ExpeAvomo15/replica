-- Réplica · Bloque 2: personajes, líneas y análisis con Claude.
-- Mismas reglas que en el bloque 1: cada usuario accede solo a lo suyo.
-- Las claves foráneas llevan separata_id y user_id para que nada pueda
-- colgar de la separata de otro usuario ni mezclar dos separatas.

-- ---------------------------------------------------------- Separatas
alter table public.separatas
  add column mi_personaje_id      uuid,
  add column resumen              text check (char_length(resumen) <= 4000),
  add column analisis_id          uuid,
  add column analisis_iniciado_en timestamptz,
  add column analisis_intento     smallint not null default 0,
  -- El primer intento falló sin tiempo para repetir: la app puede relanzarlo una vez.
  add column analisis_reintentar  boolean not null default false,
  add constraint separatas_id_usuario unique (id, user_id);

-- --------------------------------------------------------- Personajes
create table public.personajes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  separata_id uuid not null,
  orden       integer not null,
  nombre      text not null check (char_length(btrim(nombre)) between 1 and 200),
  sexo        text not null default 'sin determinar'
              check (sexo in ('mujer', 'hombre', 'otro', 'sin determinar')),
  edad        text check (char_length(edad) <= 200),
  caracter    text check (char_length(caracter) <= 2000),
  relacion    text check (char_length(relacion) <= 2000),
  acento      text check (char_length(acento) <= 200),
  foreign key (separata_id, user_id)
    references public.separatas (id, user_id) on delete cascade,
  constraint personajes_completo unique (id, separata_id, user_id)
);
create index personajes_separata_idx on public.personajes (separata_id, user_id);
create index personajes_user_idx on public.personajes (user_id);

alter table public.separatas
  add constraint separatas_mi_personaje
  foreign key (mi_personaje_id, id, user_id)
  references public.personajes (id, separata_id, user_id)
  on delete set null (mi_personaje_id);

-- ------------------------------------------------------------- Líneas
create table public.lineas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  separata_id uuid not null,
  orden       integer not null,
  tipo        text not null check (tipo in ('dialogo', 'acotacion', 'encabezado')),
  texto       text not null check (char_length(texto) <= 20000 and btrim(texto) <> ''),
  acotacion   text check (char_length(acotacion) <= 2000),
  foreign key (separata_id, user_id)
    references public.separatas (id, user_id) on delete cascade,
  constraint lineas_completo unique (id, separata_id, user_id),
  constraint lineas_orden unique (separata_id, orden) deferrable initially deferred
);
create index lineas_separata_idx on public.lineas (separata_id, user_id);
create index lineas_user_idx on public.lineas (user_id);

-- Una frase puede decirla más de un personaje a la vez.
create table public.lineas_personajes (
  linea_id     uuid not null,
  personaje_id uuid not null,
  separata_id  uuid not null,
  user_id      uuid not null default auth.uid(),
  primary key (linea_id, personaje_id),
  foreign key (linea_id, separata_id, user_id)
    references public.lineas (id, separata_id, user_id) on delete cascade,
  foreign key (personaje_id, separata_id, user_id)
    references public.personajes (id, separata_id, user_id) on delete cascade
);
create index lineas_personajes_personaje_idx
  on public.lineas_personajes (personaje_id, separata_id, user_id);
create index lineas_personajes_separata_idx on public.lineas_personajes (separata_id);
create index lineas_personajes_user_idx on public.lineas_personajes (user_id);

-- ----------------------------------------------- Registro de análisis
-- Una fila por intento, con los tokens. Nunca el texto de la separata.
-- Sobrevive al borrado de la separata para no perder la cuenta del gasto.
create table public.analisis (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  separata_id    uuid,
  creado_en      timestamptz not null default now(),
  intento        smallint not null,
  modelo         text not null,
  resultado      text not null,
  tokens_entrada integer not null default 0,
  tokens_salida  integer not null default 0,
  coste_usd      numeric(10, 6) not null default 0,
  duracion_ms    integer not null,
  foreign key (separata_id, user_id)
    references public.separatas (id, user_id) on delete set null (separata_id)
);
create index analisis_separata_idx on public.analisis (separata_id, user_id);
create index analisis_user_idx on public.analisis (user_id, creado_en);

-- ------------------------------------------------------ Permisos y RLS
alter table public.personajes        enable row level security;
alter table public.lineas            enable row level security;
alter table public.lineas_personajes enable row level security;
alter table public.analisis          enable row level security;

revoke all on table public.personajes, public.lineas, public.lineas_personajes, public.analisis
  from anon, authenticated;
grant select, insert, update, delete
  on table public.personajes, public.lineas, public.lineas_personajes to authenticated;
-- El registro de gasto se consulta y se amplía, pero no se corrige ni se borra.
grant select, insert on table public.analisis to authenticated;

create policy "personajes: leer los mios" on public.personajes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "personajes: crear los mios" on public.personajes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "personajes: editar los mios" on public.personajes
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "personajes: borrar los mios" on public.personajes
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "lineas: leer las mias" on public.lineas
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "lineas: crear las mias" on public.lineas
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "lineas: editar las mias" on public.lineas
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "lineas: borrar las mias" on public.lineas
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "lineas_personajes: leer las mias" on public.lineas_personajes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "lineas_personajes: crear las mias" on public.lineas_personajes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "lineas_personajes: editar las mias" on public.lineas_personajes
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "lineas_personajes: borrar las mias" on public.lineas_personajes
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "analisis: leer los mios" on public.analisis
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "analisis: crear los mios" on public.analisis
  for insert to authenticated with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------- Funciones
-- Todas son "security invoker": se ejecutan con los permisos y el RLS del usuario.

-- Reserva la separata para un análisis. Es un solo UPDATE: de dos peticiones a
-- la vez, solo una obtiene id. Devuelve null si ya hay otro en marcha.
create function public.reservar_analisis(p_separata uuid, p_reintento boolean default false)
returns uuid
language sql
set search_path = ''
as $$
  update public.separatas
  set estado = 'procesando',
      mensaje_error = null,
      analisis_id = gen_random_uuid(),
      analisis_iniciado_en = now(),
      analisis_intento = case when p_reintento then 2 else 1 end,
      analisis_reintentar = false
  where id = p_separata
    and (not p_reintento or (estado = 'error' and analisis_reintentar))
    and (
      estado <> 'procesando'
      or analisis_iniciado_en is null
      or analisis_iniciado_en < now() - interval '3 minutes'
    )
  returning analisis_id;
$$;

-- La Edge Function dura 150 s como mucho: a los 3 minutos ya no puede seguir viva.
create function public.liberar_analisis_atascados()
returns void
language sql
set search_path = ''
as $$
  update public.separatas
  set estado = 'error',
      mensaje_error = 'El análisis se quedó a medias. Vuelve a intentarlo.',
      analisis_id = null,
      analisis_reintentar = false
  where estado = 'procesando'
    and (analisis_iniciado_en is null or analisis_iniciado_en < now() - interval '3 minutes');
$$;

-- No hace nada si el análisis ya no es el vigente.
create function public.fallar_analisis(
  p_separata uuid, p_analisis uuid, p_mensaje text, p_reintentar boolean
)
returns void
language sql
set search_path = ''
as $$
  update public.separatas
  set estado = 'error',
      mensaje_error = p_mensaje,
      analisis_id = null,
      analisis_reintentar = p_reintentar and analisis_intento = 1
  where id = p_separata and analisis_id = p_analisis and estado = 'procesando';
$$;

-- Guarda todo o nada. Sustituye lo anterior solo si el análisis sigue vigente.
-- p_resultado: {resumen, personajes: [{nombre, sexo, edad, caracter, relacion, acento}],
--               lineas: [{tipo, personajes: [posición desde 0], texto, acotacion}]}
create function public.guardar_analisis(p_separata uuid, p_analisis uuid, p_resultado jsonb)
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

  insert into public.lineas (id, separata_id, orden, tipo, texto, acotacion)
  select v_lineas[e.n], p_separata, e.n, e.v ->> 'tipo', e.v ->> 'texto', e.v ->> 'acotacion'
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

-- Crea (p_linea null) o corrige una línea junto con sus personajes.
-- Al crear, va detrás de p_despues_de, o al principio si es null.
create function public.guardar_linea(
  p_separata uuid, p_linea uuid, p_despues_de uuid,
  p_tipo text, p_texto text, p_acotacion text, p_personajes uuid[]
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := p_linea;
  v_orden integer := 0;
begin
  perform 1 from public.separatas
  where id = p_separata and estado <> 'procesando' for update;
  if not found then
    raise exception 'separata_no_editable';
  end if;

  if v_id is null then
    if p_despues_de is not null then
      select orden into strict v_orden from public.lineas
      where id = p_despues_de and separata_id = p_separata;
    end if;
    update public.lineas set orden = orden + 1
    where separata_id = p_separata and orden > v_orden;
    insert into public.lineas (separata_id, orden, tipo, texto, acotacion)
    values (p_separata, v_orden + 1, p_tipo, p_texto, p_acotacion)
    returning id into v_id;
  else
    update public.lineas set tipo = p_tipo, texto = p_texto, acotacion = p_acotacion
    where id = v_id and separata_id = p_separata;
    if not found then
      raise exception 'linea_no_encontrada';
    end if;
    delete from public.lineas_personajes where linea_id = v_id;
  end if;

  -- Solo los diálogos pertenecen a alguien.
  if p_tipo = 'dialogo' then
    insert into public.lineas_personajes (linea_id, personaje_id, separata_id)
    select distinct v_id, p, p_separata from unnest(p_personajes) as p;
  end if;
  return v_id;
end;
$$;

-- Intercambia la línea con la anterior (subir) o la siguiente.
create function public.mover_linea(p_linea uuid, p_subir boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_linea public.lineas;
  v_otra public.lineas;
begin
  perform 1 from public.separatas
  where id = (select separata_id from public.lineas where id = p_linea)
    and estado <> 'procesando'
  for update;
  if not found then
    raise exception 'separata_no_editable';
  end if;
  select * into strict v_linea from public.lineas where id = p_linea;
  if p_subir then
    select * into v_otra from public.lineas
    where separata_id = v_linea.separata_id and orden < v_linea.orden
    order by orden desc limit 1;
  else
    select * into v_otra from public.lineas
    where separata_id = v_linea.separata_id and orden > v_linea.orden
    order by orden limit 1;
  end if;
  if v_otra.id is null then
    return;
  end if;
  update public.lineas set orden = v_otra.orden where id = v_linea.id;
  update public.lineas set orden = v_linea.orden where id = v_otra.id;
end;
$$;

-- Pasa las frases de p_sobra a p_queda y borra p_sobra.
create function public.unir_personajes(p_sobra uuid, p_queda uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_separata uuid;
begin
  select a.separata_id into v_separata
  from public.personajes a join public.personajes b on b.separata_id = a.separata_id
  where a.id = p_sobra and b.id = p_queda and a.id <> b.id;
  if v_separata is null then
    raise exception 'personajes_no_validos';
  end if;
  perform 1 from public.separatas
  where id = v_separata and estado <> 'procesando' for update;
  if not found then
    raise exception 'separata_no_editable';
  end if;
  insert into public.lineas_personajes (linea_id, personaje_id, separata_id)
  select linea_id, p_queda, v_separata from public.lineas_personajes where personaje_id = p_sobra
  on conflict do nothing;
  update public.separatas set mi_personaje_id = p_queda
  where id = v_separata and mi_personaje_id = p_sobra;
  delete from public.personajes where id = p_sobra;
end;
$$;

revoke execute on function
  public.reservar_analisis(uuid, boolean),
  public.liberar_analisis_atascados(),
  public.fallar_analisis(uuid, uuid, text, boolean),
  public.guardar_analisis(uuid, uuid, jsonb),
  public.guardar_linea(uuid, uuid, uuid, text, text, text, uuid[]),
  public.mover_linea(uuid, boolean),
  public.unir_personajes(uuid, uuid)
from public, anon;
grant execute on function
  public.reservar_analisis(uuid, boolean),
  public.liberar_analisis_atascados(),
  public.fallar_analisis(uuid, uuid, text, boolean),
  public.guardar_analisis(uuid, uuid, jsonb),
  public.guardar_linea(uuid, uuid, uuid, text, text, text, uuid[]),
  public.mover_linea(uuid, boolean),
  public.unir_personajes(uuid, uuid)
to authenticated;
