import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, expect, it } from 'vitest'
import { ANA, ESCENA } from './escena'
import { crearBaseDeDatos } from './postgres'

const RETIRADA = '20270105100000'
type Base = Awaited<ReturnType<typeof crearBaseDeDatos>>
let final: Base
let antes: Base

beforeAll(async () => {
  ;[final, antes] = await Promise.all([crearBaseDeDatos(), crearBaseDeDatos(RETIRADA)])
}, 60_000)

const QUEDA = `
  select 'tabla ' || relname as que from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm', 'S')
  union all select 'función ' || proname from pg_proc where pronamespace = 'public'::regnamespace
  union all select 'política ' || policyname from pg_policies
  union all select 'bucket ' || id from storage.buckets`

it('en Supabase no queda ninguna tabla, función, política ni bucket', async () => {
  expect((await final.db.query(QUEDA)).rows).toEqual([])
})

it('con sesión tampoco se puede guardar un archivo', async () => {
  await expect(
    final.como(ANA, `insert into storage.objects (bucket_id, name) values ('separatas', $1)`, [
      `${ANA}/x/original.pdf`,
    ]),
  ).rejects.toThrow('row-level security')
})

it('la retirada se para si queda algún archivo; sin archivos, borra también los datos', async () => {
  const { db, como } = antes
  const archivo = readdirSync('supabase/migrations').find((a) => a.startsWith(RETIRADA))!
  const sql = readFileSync(`supabase/migrations/${archivo}`, 'utf8')
  await como(
    ANA,
    `insert into public.separatas (titulo, tipo_origen, texto_original) values ('x', 'texto', $1)`,
    [ESCENA],
  )
  await db.exec(`insert into storage.objects (bucket_id, name) values ('separatas', 'a/b/original.pdf')`)
  await db.exec('begin')
  await expect(db.exec(sql)).rejects.toThrow('quedan_archivos')
  await db.exec('rollback')
  expect((await db.query('select * from public.separatas')).rows).toHaveLength(1)
  await db.exec('delete from storage.objects')
  await db.exec(sql)
  expect((await db.query(QUEDA)).rows).toEqual([])
})
