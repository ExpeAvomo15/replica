-- Réplica · El guion y las grabaciones viven solo en el dispositivo.
-- Se retiran todas las tablas, funciones y buckets. Queda solo el login.

-- Los archivos se borran antes con la API de Storage: si se borrara solo su fila,
-- el archivo seguiría guardado sin que nadie lo viera.
do $$
begin
  if exists (select 1 from storage.objects where bucket_id in ('separatas', 'audios')) then
    raise exception 'quedan_archivos';
  end if;
end;
$$;

-- Sin "cascade": si algo más dependiera de esto, tiene que fallar.
drop function public.reservar_analisis(uuid, boolean);
drop function public.liberar_analisis_atascados();
drop function public.fallar_analisis(uuid, uuid, text, boolean);
drop function public.guardar_analisis(uuid, uuid, jsonb);
drop function public.guardar_linea(uuid, uuid, uuid, text, text, text, uuid[]);

drop table public.analisis, public.lineas_personajes, public.lineas, public.personajes, public.separatas;
drop function public.separatas_marcar_actualizada();

drop policy "archivos separatas: leer los mios" on storage.objects;
drop policy "archivos separatas: subir los mios" on storage.objects;
drop policy "archivos separatas: reemplazar los mios" on storage.objects;
drop policy "archivos separatas: borrar los mios" on storage.objects;

-- Supabase impide borrar aquí por accidente; los buckets ya están vacíos.
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.buckets where id in ('separatas', 'audios');
