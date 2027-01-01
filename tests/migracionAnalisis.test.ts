import { beforeAll, beforeEach, expect, it } from 'vitest'
import { ANA, ESCENA, ID, LEO } from './escena'
import { crearBaseDeDatos } from './postgres'

let db: Awaited<ReturnType<typeof crearBaseDeDatos>>['db']
let como: Awaited<ReturnType<typeof crearBaseDeDatos>>['como']

const persona = (nombre: string) => ({
  nombre, sexo: 'mujer', edad: null, caracter: null, relacion: null, acento: null,
})
const RESULTADO = {
  resumen: 'Dos personas en un faro.',
  personajes: [persona('NEREA'), persona('BRUNO')],
  lineas: [
    { tipo: 'encabezado', personajes: [], texto: 'INT. FARO', acotacion: null },
    { tipo: 'dialogo', personajes: [0], texto: '¿Oyes eso?', acotacion: '(susurrando)' },
    { tipo: 'dialogo', personajes: [0, 1], texto: '¡Corre!', acotacion: null },
  ],
}

const valor = async (usuario: string, sql: string, valores: unknown[] = []) =>
  Object.values((await como(usuario, sql, valores)).rows[0] ?? {})[0]
const reservar = (usuario = ANA, reintento = false) =>
  valor(usuario, 'select public.reservar_analisis($1, $2)', [ID, reintento])
const guardar = (analisis: unknown, resultado: unknown = RESULTADO) =>
  como(ANA, 'select public.guardar_analisis($1, $2, $3)', [ID, analisis, JSON.stringify(resultado)])
const textos = async () =>
  (await como(ANA, 'select texto from public.lineas order by orden')).rows.map((r) => r.texto)
const idLinea = (texto: string) => valor(ANA, 'select id from public.lineas where texto = $1', [texto])
const idPersonaje = (nombre: string) =>
  valor(ANA, 'select id from public.personajes where nombre = $1', [nombre])
const estado = async () =>
  (await como(ANA, 'select estado, mi_personaje_id, analisis_reintentar from public.separatas')).rows[0]

beforeAll(async () => {
  ;({ db, como } = await crearBaseDeDatos())
}, 30_000)

beforeEach(async () => {
  await db.exec('delete from public.separatas; delete from public.analisis')
  await como(
    ANA,
    `insert into public.separatas (id, titulo, tipo_origen, texto_original) values ($1, 'El faro', 'texto', $2)`,
    [ID, ESCENA],
  )
})

it('guarda el análisis completo y en orden', async () => {
  await guardar(await reservar())
  expect(await textos()).toEqual(['INT. FARO', '¿Oyes eso?', '¡Corre!'])
  const quien = await como(
    ANA,
    `select p.nombre from public.lineas l
     join public.lineas_personajes lp on lp.linea_id = l.id
     join public.personajes p on p.id = lp.personaje_id
     where l.texto = '¡Corre!' order by p.orden`,
  )
  expect(quien.rows.map((r) => r.nombre)).toEqual(['NEREA', 'BRUNO'])
  expect((await estado())?.estado).toBe('lista')
})

it('no permite dos análisis a la vez, pero sí rescatar uno atascado', async () => {
  const primero = await reservar()
  expect(primero).toBeTruthy()
  expect(await reservar()).toBeNull()
  await como(ANA, 'select public.liberar_analisis_atascados()')
  expect((await estado())?.estado).toBe('procesando')

  await db.exec(`update public.separatas set analisis_iniciado_en = now() - interval '4 minutes'`)
  await como(ANA, 'select public.liberar_analisis_atascados()')
  expect((await estado())?.estado).toBe('error')
  const segundo = await reservar()
  expect(segundo).toBeTruthy()
  // El primero llega tarde: no puede pisar al segundo.
  await expect(guardar(primero)).rejects.toThrow('analisis_no_vigente')
  await como(ANA, `select public.fallar_analisis($1, $2, 'x', false)`, [ID, primero])
  expect((await estado())?.estado).toBe('procesando')
})

it('admite un solo reintento', async () => {
  expect(await reservar(ANA, true)).toBeNull()
  const fallar = async (a: unknown) =>
    como(ANA, `select public.fallar_analisis($1, $2, 'x', true)`, [ID, a])
  await fallar(await reservar())
  expect((await estado())?.analisis_reintentar).toBe(true)
  const segundo = await reservar(ANA, true)
  expect(segundo).toBeTruthy()
  await fallar(segundo)
  expect((await estado())?.analisis_reintentar).toBe(false)
  expect(await reservar(ANA, true)).toBeNull()
})

it('guarda todo o nada, y un fallo conserva lo anterior', async () => {
  await guardar(await reservar())
  const malo = {
    ...RESULTADO,
    lineas: [...RESULTADO.lineas, { tipo: 'dialogo', personajes: [9], texto: 'x', acotacion: null }],
  }
  await expect(guardar(await reservar(), malo)).rejects.toThrow()
  expect(await textos()).toHaveLength(3)
})

it('al volver a analizar mantiene mi personaje si sigue con el mismo nombre', async () => {
  await guardar(await reservar())
  const elegir = `update public.separatas set mi_personaje_id = $1`
  await como(ANA, elegir, [await idPersonaje('BRUNO')])
  await guardar(await reservar())
  expect((await estado())?.mi_personaje_id).toBe(await idPersonaje('BRUNO'))
  await guardar(await reservar(), { ...RESULTADO, personajes: [persona('NEREA'), persona('OTRO')] })
  expect((await estado())?.mi_personaje_id).toBeNull()
})

it('añade, corrige, mueve y borra líneas', async () => {
  await guardar(await reservar())
  const poner = (linea: unknown, tras: unknown, tipo: string, texto: string, quien: unknown[]) =>
    como(ANA, 'select public.guardar_linea($1, $2, $3, $4, $5, null, $6)', [
      ID, linea, tras, tipo, texto, quien,
    ])
  const bruno = await idPersonaje('BRUNO')
  await poner(null, await idLinea('INT. FARO'), 'dialogo', 'Nueva', [bruno])
  await poner(null, null, 'acotacion', 'Primera', [bruno])
  expect(await textos()).toEqual(['Primera', 'INT. FARO', 'Nueva', '¿Oyes eso?', '¡Corre!'])
  // Una acotación no pertenece a nadie, aunque se pida.
  const deNadie = 'select count(*)::int from public.lineas_personajes where linea_id = $1'
  expect(await valor(ANA, deNadie, [await idLinea('Primera')])).toBe(0)

  const mover = (linea: unknown, subir: boolean) =>
    como(ANA, 'select public.mover_linea($1, $2)', [linea, subir])
  await mover(await idLinea('Nueva'), true)
  await mover(await idLinea('Primera'), true) // ya es la primera
  await mover(await idLinea('¿Oyes eso?'), false)
  await como(ANA, `delete from public.lineas where texto = 'Primera'`)
  expect(await textos()).toEqual(['Nueva', 'INT. FARO', '¡Corre!', '¿Oyes eso?'])

  await poner(await idLinea('Nueva'), null, 'dialogo', 'Corregida', [])
  expect(await valor(ANA, deNadie, [await idLinea('Corregida')])).toBe(0)
})

it('une dos personajes sin duplicar frases y conserva el mío', async () => {
  await guardar(await reservar())
  const [nerea, bruno] = [await idPersonaje('NEREA'), await idPersonaje('BRUNO')]
  await como(ANA, 'update public.separatas set mi_personaje_id = $1', [nerea])
  await como(ANA, 'select public.unir_personajes($1, $2)', [nerea, bruno])
  expect((await estado())?.mi_personaje_id).toBe(bruno)
  const filas = await como(ANA, 'select personaje_id from public.lineas_personajes')
  expect(filas.rows).toEqual([{ personaje_id: bruno }, { personaje_id: bruno }])
  await expect(como(ANA, 'select public.unir_personajes($1, $1)', [bruno])).rejects.toThrow()
})

it('no se puede editar mientras se analiza', async () => {
  await guardar(await reservar())
  const linea = await idLinea('¡Corre!')
  await reservar()
  await expect(como(ANA, 'select public.mover_linea($1, true)', [linea])).rejects.toThrow('no_editable')
})

it('otro usuario y quien no tiene sesión no ven ni tocan nada', async () => {
  await guardar(await reservar())
  const nerea = await idPersonaje('NEREA')
  await como(
    ANA,
    `insert into public.analisis (separata_id, intento, modelo, resultado, duracion_ms) values ($1, 1, 'm', 'bien', 1)`,
    [ID],
  )
  for (const tabla of ['personajes', 'lineas', 'lineas_personajes', 'analisis']) {
    expect((await como(LEO, `select * from public.${tabla}`)).rows).toEqual([])
    await expect(como(null, `select * from public.${tabla}`)).rejects.toThrow('permission denied')
  }
  expect(await reservar(LEO)).toBeNull()
  await expect(
    como(null, 'select public.reservar_analisis($1, false)', [ID]),
  ).rejects.toThrow('permission denied')
  await expect(
    como(LEO, `insert into public.personajes (separata_id, orden, nombre) values ($1, 9, 'X')`, [ID]),
  ).rejects.toThrow('foreign key')
  await expect(
    como(LEO, 'select public.unir_personajes($1, $2)', [nerea, await idPersonaje('BRUNO')]),
  ).rejects.toThrow('personajes_no_validos')
  await expect(como(ANA, 'delete from public.analisis')).rejects.toThrow('permission denied')
})

it('borrar la separata borra la escena y conserva el registro de gasto', async () => {
  await guardar(await reservar())
  await como(ANA, 'update public.separatas set mi_personaje_id = $1', [await idPersonaje('NEREA')])
  await como(
    ANA,
    `insert into public.analisis (separata_id, intento, modelo, resultado, duracion_ms) values ($1, 1, 'm', 'bien', 1)`,
    [ID],
  )
  await como(ANA, 'delete from public.separatas')
  expect(await textos()).toEqual([])
  expect((await como(ANA, 'select separata_id from public.analisis')).rows).toEqual([
    { separata_id: null },
  ])
})
