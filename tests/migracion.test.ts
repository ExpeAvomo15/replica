import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, expect, it } from 'vitest'
import { ANA, ESCENA, ID, LEO } from './escena'

/**
 * Ejecuta la migración en un Postgres de verdad (PGlite). Los esquemas auth y
 * storage imitan lo mínimo de Supabase; el servicio de Storage no se prueba aquí.
 */
const MIGRACION = readFileSync('supabase/migrations/20270101120000_separatas.sql', 'utf8')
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

const ID_LEO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
let db: PGlite

async function como(usuario: string | null, sql: string, valores: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.uid', $1, true)`, [usuario ?? ''])
    await tx.exec(`set local role ${usuario ? 'authenticated' : 'anon'}`)
    return tx.query<Record<string, unknown>>(sql, valores)
  })
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE)
  await db.exec(MIGRACION)
}, 30_000)

beforeEach(async () => {
  await db.exec('delete from public.separatas; delete from storage.objects;')
  for (const [usuario, id] of [[ANA, ID], [LEO, ID_LEO]] as const) {
    await como(
      usuario,
      `insert into public.separatas (id, titulo, tipo_origen, texto_original) values ($1, 'El faro', 'texto', $2)`,
      [id, ESCENA],
    )
    await como(usuario, `insert into storage.objects (bucket_id, name) values ('separatas', $1)`, [
      `${usuario}/${id}/original.pdf`,
    ])
  }
})

it('sin sesión no se puede leer ni escribir nada', async () => {
  await expect(como(null, 'select * from public.separatas')).rejects.toThrow('permission denied')
  await expect(
    como(null, `insert into public.separatas (titulo, tipo_origen) values ('x', 'texto')`),
  ).rejects.toThrow('permission denied')
  expect((await como(null, 'select * from storage.objects')).rows).toEqual([])
  await expect(
    como(null, `insert into storage.objects (bucket_id, name) values ('separatas', 'x/y.pdf')`),
  ).rejects.toThrow('row-level security')
})

it('cada usuario ve, edita y borra solo lo suyo', async () => {
  const mias = await como(ANA, 'select id, user_id from public.separatas')
  expect(mias.rows).toEqual([{ id: ID, user_id: ANA }])
  const edicion = await como(ANA, `update public.separatas set titulo = 'x' where id = $1`, [ID_LEO])
  expect(edicion.affectedRows).toBe(0)
  const borrado = await como(ANA, 'delete from public.separatas where id = $1', [ID_LEO])
  expect(borrado.affectedRows).toBe(0)
  expect((await como(ANA, 'delete from public.separatas')).affectedRows).toBe(1)
  expect((await como(LEO, 'select id from public.separatas')).rows).toHaveLength(1)
})

it('no se puede crear ni ceder una separata a otro', async () => {
  await expect(
    como(
      ANA,
      `insert into public.separatas (user_id, titulo, tipo_origen, texto_original) values ($1, 'x', 'texto', 'x')`,
      [LEO],
    ),
  ).rejects.toThrow('row-level security')
  await expect(como(ANA, 'update public.separatas set user_id = $1', [LEO])).rejects.toThrow(
    'row-level security',
  )
})

it('los archivos siguen la misma regla', async () => {
  const mios = await como(ANA, 'select name from storage.objects')
  expect(mios.rows).toEqual([{ name: `${ANA}/${ID}/original.pdf` }])
  expect((await como(ANA, 'delete from storage.objects')).affectedRows).toBe(1)
  for (const [bucket, ruta] of [
    ['separatas', `${LEO}/robo/original.pdf`],
    ['separatas', 'suelto.pdf'],
    ['otro', `${ANA}/x/original.pdf`],
  ]) {
    await expect(
      como(ANA, 'insert into storage.objects (bucket_id, name) values ($1, $2)', [bucket, ruta]),
    ).rejects.toThrow('row-level security')
  }
})

it('no admite fichas a medias ni rutas ajenas', async () => {
  const crear = (tipo: string, ruta: string | null, texto: string | null) =>
    como(
      ANA,
      `insert into public.separatas (id, titulo, tipo_origen, ruta_archivo, texto_original) values ($1, 'x', $2, $3, $4)`,
      ['cccccccc-cccc-4ccc-8ccc-cccccccccccc', tipo, ruta, texto],
    )
  await expect(crear('pdf', null, null)).rejects.toThrow('separatas_original_completo')
  await expect(crear('pdf', `${LEO}/${ID_LEO}/original.pdf`, null)).rejects.toThrow(
    'separatas_original_completo',
  )
  await expect(crear('texto', null, null)).rejects.toThrow('separatas_original_completo')
  await expect(crear('texto', null, '  ')).rejects.toThrow('separatas_original_completo')
})

it('actualizada_en cambia sola y el bucket queda privado y limitado', async () => {
  await db.exec(`update public.separatas set actualizada_en = '2000-01-01'`)
  const { rows } = await como(ANA, `select actualizada_en > '2020-01-01' as al_dia from public.separatas`)
  expect(rows).toEqual([{ al_dia: true }])
  const bucket = await db.query('select public, file_size_limit, allowed_mime_types from storage.buckets')
  expect(bucket.rows).toEqual([
    { public: false, file_size_limit: 10485760, allowed_mime_types: ['application/pdf'] },
  ])
})
