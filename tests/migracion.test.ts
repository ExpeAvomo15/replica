import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, expect, it } from 'vitest'
import { ANA, ESCENA, ID, LEO } from './escena'
import { crearBaseDeDatos } from './postgres'

const ID_LEO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
let db: Awaited<ReturnType<typeof crearBaseDeDatos>>['db']
let como: Awaited<ReturnType<typeof crearBaseDeDatos>>['como']

beforeAll(async () => {
  ;({ db, como } = await crearBaseDeDatos())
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
  const bucket = await db.query(
    `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'separatas'`,
  )
  expect(bucket.rows).toEqual([
    { public: false, file_size_limit: 10485760, allowed_mime_types: ['application/pdf'] },
  ])
})

it('no queda nada de los audios generados', async () => {
  const quedan = await db.query(`
    select tablename as nombre from pg_tables where schemaname = 'public' and tablename = 'audios'
    union all select policyname from pg_policies where policyname like '%audios%'
    union all select proname from pg_proc where proname in ('reservar_audio', 'cerrar_audio')
    union all select column_name from information_schema.columns
      where table_schema = 'public' and column_name in ('direccion', 'voz_id', 'voz_nombre', 'velocidad')`)
  expect(quedan.rows).toEqual([])
  await expect(
    como(ANA, `insert into storage.objects (bucket_id, name) values ('audios', $1)`, [`${ANA}/x.mp3`]),
  ).rejects.toThrow('row-level security')
})

it('la retirada se para si hay algún audio guardado', async () => {
  const sql = readFileSync('supabase/migrations/20270104100000_voces_del_navegador.sql', 'utf8')
  const guarda = sql.slice(sql.indexOf('do $$'), sql.indexOf('drop function'))
  await db.exec(`begin; create table public.audios (id int); insert into public.audios values (1)`)
  await expect(db.exec(guarda)).rejects.toThrow('audios_no_vacio')
  await db.exec('rollback')
})
