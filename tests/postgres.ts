import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { ANA, LEO } from './escena'

/** Lo mínimo de Supabase para ejecutar las migraciones en un Postgres real (PGlite). */
const SUPABASE = `
  create role anon; create role authenticated;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  -- El caso peor: un proyecto que aún da permisos automáticos a las tablas nuevas.
  alter default privileges in schema public grant all on tables to anon, authenticated;
  insert into auth.users values ('${ANA}'), ('${LEO}');`

/** `hasta`: para antes de esa migración, para probarla aparte. */
export async function crearBaseDeDatos(hasta = '') {
  const db = await PGlite.create()
  await db.exec(SUPABASE)
  const carpeta = 'supabase/migrations'
  for (const archivo of readdirSync(carpeta).sort()) {
    if (hasta && archivo.startsWith(hasta)) break
    await db.exec(readFileSync(`${carpeta}/${archivo}`, 'utf8'))
  }

  /** Ejecuta una consulta como ese usuario, o sin sesión si es null. */
  async function como(usuario: string | null, sql: string, valores: unknown[] = []) {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.uid', $1, true)`, [usuario ?? ''])
      await tx.exec(`set local role ${usuario ? 'authenticated' : 'anon'}`)
      return tx.query<Record<string, unknown>>(sql, valores)
    })
  }
  return { db, como }
}
