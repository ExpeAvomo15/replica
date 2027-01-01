import { beforeAll, beforeEach, expect, it } from 'vitest'
import { ANA, ESCENA, ID, LEO } from './escena'
import { crearBaseDeDatos } from './postgres'

let db: Awaited<ReturnType<typeof crearBaseDeDatos>>['db']
let como: Awaited<ReturnType<typeof crearBaseDeDatos>>['como']
const LINEA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const clave = (letra: string) => letra.repeat(64)
const valor = async (sql: string, valores: unknown[] = [], usuario = ANA) =>
  Object.values((await como(usuario, sql, valores)).rows[0] ?? {})[0]
const reservar = (c: string, caracteres = 40, usuario = ANA) =>
  valor('select public.reservar_audio($1, $2, $3, $4, 100)', [ID, LINEA, clave(c), caracteres], usuario)
const cerrar = (c: string, listo: boolean, devolver = 0) =>
  valor('select public.cerrar_audio($1, $2, $3, $4)', [LINEA, clave(c), listo, devolver])
const gastados = () => valor('select sum(caracteres)::int from public.audios')

beforeAll(async () => {
  ;({ db, como } = await crearBaseDeDatos())
}, 30_000)
beforeEach(async () => {
  await db.exec('delete from public.separatas; delete from public.audios; delete from storage.objects')
  await como(
    ANA,
    `insert into public.separatas (id, titulo, tipo_origen, texto_original, estado) values ($1, 'E', 'texto', $2, 'lista')`,
    [ID, ESCENA],
  )
  await como(
    ANA,
    `insert into public.lineas (id, separata_id, orden, tipo, texto) values ($1, $2, 1, 'dialogo', 'Hola')`,
    [LINEA, ID],
  )
})

it('reserva una vez, y lo que está listo no se vuelve a pagar', async () => {
  expect(await reservar('a')).toBe('reservado')
  expect(await reservar('a')).toBe('ocupado')
  expect(await cerrar('a', true)).toBe(true)
  expect(await reservar('a')).toBe('listo')
  expect(await gastados()).toBe(40)
})

it('un fallo devuelve los caracteres y se puede repetir; un atasco se rescata', async () => {
  await reservar('a')
  await cerrar('a', false, 40)
  expect(await gastados()).toBe(0)
  expect(await reservar('a')).toBe('reservado')
  await db.exec(`update public.audios set iniciado_en = now() - interval '4 minutes'`)
  expect(await reservar('a')).toBe('reservado')
  expect(await gastados()).toBe(80) // el atascado pudo llegar a gastarse
})

it('respeta el límite de la escena, contando lo regenerado', async () => {
  await reservar('a')
  await reservar('b')
  expect(await reservar('c')).toBe('limite')
  expect(await reservar('c', 20)).toBe('reservado')
})

it('otro usuario y quien no tiene sesión no pueden nada', async () => {
  await reservar('a')
  await expect(reservar('b', 40, LEO)).rejects.toThrow('separata_no_disponible')
  expect((await como(LEO, 'select * from public.audios')).rows).toEqual([])
  await expect(como(null, 'select * from public.audios')).rejects.toThrow('permission denied')
  await expect(
    como(null, 'select public.reservar_audio($1, $2, $3, 1, 9)', [ID, LINEA, clave('a')]),
  ).rejects.toThrow('permission denied')
  await expect(como(ANA, 'delete from public.audios')).rejects.toThrow('permission denied')

  const subir = `insert into storage.objects (bucket_id, name) values ('audios', $1)`
  await como(ANA, subir, [`${ANA}/${ID}/x.mp3`])
  await expect(como(LEO, subir, [`${ANA}/${ID}/y.mp3`])).rejects.toThrow('row-level security')
  for (const quien of [LEO, null]) {
    expect((await como(quien, 'select * from storage.objects')).rows).toEqual([])
  }
  const bucket = await db.query(`select public from storage.buckets where id = 'audios'`)
  expect(bucket.rows).toEqual([{ public: false }])
})

it('al borrar la separata queda el gasto y avisa al audio que llega tarde', async () => {
  await reservar('a')
  await como(ANA, 'delete from public.separatas')
  expect(await cerrar('a', true)).toBe(false)
  expect(await gastados()).toBe(40)
})

it('la velocidad solo va de 0,7 a 1,3', async () => {
  const crear = (v: number) =>
    como(ANA, `insert into public.personajes (separata_id, orden, nombre, velocidad) values ($1, 1, 'A', $2)`, [ID, v])
  await crear(0.7)
  await crear(1.3)
  await expect(crear(1.4)).rejects.toThrow('check')
})
