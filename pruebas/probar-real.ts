/**
 * Prueba de verdad contra Supabase y Claude. GASTA SALDO (con tope).
 *   npm run probar:real            todas las escenas
 *   npm run probar:real -- faro    solo una escena
 * Antes de gastar comprueba el acceso de los dos usuarios; si falla, se para.
 * Pide las contraseñas en la terminal: no se muestran, no se guardan.
 * Borra lo que crea y deja el resultado en material/ (fuera del repo).
 */
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { compararReplicas, ESCENAS, textoPegado } from './escenas.ts'
import type { EscenaDePrueba, ReplicaExtraida } from './escenas.ts'
import { pdfConTexto, pdfEscaneado } from './pdf.ts'

const TOPE_USD = 2
/** Peor caso de un intento: 32.000 tokens de salida y una entrada holgada. */
const PEOR_INTENTO_USD = 0.35
/** Lo que se reserva por análisis antes de empezarlo, con sus dos intentos. */
const MARGEN_USD = 2 * PEOR_INTENTO_USD
const ESPERA_MS = 200_000
const FORMATOS = ['texto', 'pdf', 'escaneado'] as const
type Formato = (typeof FORMATOS)[number]

const url = process.env['VITE_SUPABASE_URL']!
const clave = process.env['VITE_SUPABASE_PUBLISHABLE_KEY']!

function preguntar(pregunta: string, oculto = false): Promise<string> {
  let mudo = false
  const salida = new Writable({
    write(trozo, _codificacion, listo) {
      if (!mudo) process.stdout.write(trozo)
      listo()
    },
  })
  const rl = createInterface({ input: process.stdin, output: salida, terminal: true })
  return new Promise((resolver) => {
    rl.question(pregunta, (respuesta) => {
      rl.close()
      if (oculto) process.stdout.write('\n')
      resolver(respuesta.trim())
    })
    mudo = oculto
  })
}

/** Lo que nunca puede acabar en el informe ni en pantalla dentro de un error. */
const privado = new Set<string>()
function mensajeDe(error: unknown): string {
  let texto = error instanceof Error ? error.message : String(error)
  for (const dato of privado) texto = texto.replaceAll(dato, '[oculto]')
  return texto
    .replace(/eyJ[\w-]+(\.[\w-]+)*/g, '[oculto]')
    .replace(/\b(sb|sk|sbp)[_-][\w-]{8,}/g, '[oculto]')
}

/** Fallo de acceso o de preparación: no tiene sentido seguir con más análisis. */
class Parada extends Error {}

async function entrar(quien: string) {
  const email = await preguntar(`Email de ${quien}: `)
  if (!email) return null
  const password = await preguntar('Contraseña (no se verá): ', true)
  privado.add(email)
  if (password) privado.add(password)
  const supabase = createClient(url, clave, { auth: { persistSession: false } })
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Parada(`No se ha podido entrar con ${quien}: ${error.message}`)
  privado.add(data.user.id)
  return { supabase, userId: data.user.id }
}

function bien<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

async function invocar(supabase: SupabaseClient, separata_id: string, reintento = false) {
  const r = await supabase.functions.invoke('analizar-separata', { body: { separata_id, reintento } })
  return r.error ? ((r.error.context as Response | undefined)?.status ?? 0) : 202
}

async function gastado(supabase: SupabaseClient): Promise<number> {
  const filas = bien(await supabase.from('analisis').select('coste_usd, tokens_salida')) ?? []
  // Un intento cortado no dice cuánto generó: para el tope se cuenta el peor caso.
  return filas.reduce(
    (suma, f) => suma + (f.tokens_salida ? Number(f.coste_usd) : PEOR_INTENTO_USD),
    0,
  )
}

async function crear(supabase: SupabaseClient, userId: string, e: EscenaDePrueba, f: Formato) {
  const id = crypto.randomUUID()
  const ruta = f === 'texto' ? null : `${userId}/${id}/original.pdf`
  if (ruta) {
    const bytes = await (f === 'pdf' ? pdfConTexto(e) : pdfEscaneado(e))
    const archivo = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
    bien(await supabase.storage.from('separatas').upload(ruta, archivo))
  }
  const ficha = await supabase.from('separatas').insert({
    id,
    titulo: `PRUEBA ${e.nombre} ${f}`,
    tipo_origen: ruta ? 'pdf' : 'texto',
    ruta_archivo: ruta,
    texto_original: ruta ? null : textoPegado(e),
  })
  return { id, ruta, error: ficha.error }
}

async function borrar(supabase: SupabaseClient, id: string, ruta: string | null) {
  if (ruta) bien(await supabase.storage.from('separatas').remove([ruta]))
  bien(await supabase.from('separatas').delete().eq('id', id))
}

async function esperar(supabase: SupabaseClient, id: string) {
  const limite = Date.now() + ESPERA_MS
  while (Date.now() < limite) {
    await new Promise((r) => setTimeout(r, 2000))
    const { data } = await supabase
      .from('separatas')
      .select('estado, mensaje_error, analisis_reintentar, resumen')
      .eq('id', id)
      .single()
    if (data && data.estado !== 'procesando') return data
  }
  throw new Error('El análisis no ha terminado a tiempo.')
}

async function leerEscena(supabase: SupabaseClient, id: string) {
  const personajes = bien(
    await supabase.from('personajes').select('*').eq('separata_id', id).order('orden'),
  )!
  const lineas = bien(
    await supabase
      .from('lineas')
      .select('id, tipo, texto, acotacion')
      .eq('separata_id', id)
      .order('orden'),
  )!
  const quienes = bien(await supabase.from('lineas_personajes').select('*').eq('separata_id', id))!
  const nombre = new Map(personajes.map((p) => [p.id, p.nombre as string]))
  const replicas: ReplicaExtraida[] = lineas
    .filter((l) => l.tipo === 'dialogo')
    .map((l) => ({
      personajes: quienes.filter((q) => q.linea_id === l.id).map((q) => nombre.get(q.personaje_id)!),
      texto: l.texto,
      acotacion: l.acotacion,
    }))
  const fichas = personajes.map(({ nombre, sexo, edad, caracter, relacion, acento }) => ({
    nombre, sexo, edad, caracter, relacion, acento,
  }))
  const otras = lineas.filter((l) => l.tipo !== 'dialogo').map((l) => `${l.tipo}: ${l.texto}`)
  return { fichas, replicas, otras }
}

type Usuario = NonNullable<Awaited<ReturnType<typeof entrar>>>

const acceso: Record<string, unknown> = {}
const analisis: Record<string, unknown>[] = []
const errores: string[] = []
const informe = { fecha: new Date().toISOString(), resultado: '', acceso, errores, analisis }
const apuntar = (error: unknown) => {
  const mensaje = mensajeDe(error)
  errores.push(mensaje)
  return mensaje
}

/**
 * Con una separata que no existe la función contesta antes de llegar a Claude:
 * 404 si reconoce al usuario y 403 si no. No gasta.
 */
const tantear = (u: Usuario) => invocar(u.supabase, crypto.randomUUID())

async function comprobarAcceso(): Promise<Usuario> {
  const sinSesion = await fetch(`${url}/functions/v1/analizar-separata`, {
    method: 'POST',
    headers: { apikey: clave, 'content-type': 'application/json' },
    body: JSON.stringify({ separata_id: crypto.randomUUID() }),
  })
  acceso['sin_sesion'] = sinSesion.status
  if (sinSesion.status !== 401) throw new Parada(`Sin sesión respondió ${sinSesion.status}, no 401.`)

  const yo = await entrar('tu usuario de la app')
  if (!yo) throw new Parada('Hace falta tu usuario.')
  acceso['mi_usuario'] = await tantear(yo)
  if (acceso['mi_usuario'] === 403) {
    throw new Parada('La función no te reconoce: revisa el valor de USUARIO_PERMITIDO_ID.')
  }
  if (acceso['mi_usuario'] !== 404) {
    throw new Parada(`La función respondió ${acceso['mi_usuario']} a tu usuario, no 404.`)
  }

  const otro = await entrar('el segundo usuario, el de prueba')
  if (!otro) throw new Parada('Hace falta el segundo usuario.')
  if (otro.userId === yo.userId) throw new Parada('Has indicado dos veces el mismo usuario.')
  try {
    acceso['otro_usuario'] = await tantear(otro)
    if (acceso['otro_usuario'] !== 403) {
      throw new Parada(`Al segundo usuario le respondió ${acceso['otro_usuario']}, no 403.`)
    }
    // Ahora con una separata suya y válida: lo único que lo frena es no ser el permitido.
    const suya = await crear(otro.supabase, otro.userId, ESCENAS[0]!, 'texto')
    try {
      if (suya.error) throw new Parada(`Separata del segundo usuario: ${suya.error.message}`)
      acceso['otro_usuario_con_separata'] = await invocar(otro.supabase, suya.id)
      acceso['otro_usuario_llamadas_a_claude'] = bien(
        await otro.supabase.from('analisis').select('id'),
      )!.length
      acceso['otro_usuario_ve_separatas_ajenas'] = bien(
        await otro.supabase.from('separatas').select('id').neq('user_id', otro.userId),
      )!.length
    } finally {
      await borrar(otro.supabase, suya.id, suya.ruta)
    }
    if (
      acceso['otro_usuario_con_separata'] !== 403 ||
      acceso['otro_usuario_llamadas_a_claude'] !== 0 ||
      acceso['otro_usuario_ve_separatas_ajenas'] !== 0
    ) {
      throw new Parada('El segundo usuario ha podido hacer algo que no debía.')
    }
  } finally {
    await otro.supabase.auth.signOut({ scope: 'local' })
  }
  return yo
}

async function probarEscena({ supabase, userId }: Usuario, e: EscenaDePrueba, f: Formato) {
  const { id, ruta, error } = await crear(supabase, userId, e, f)
  const inicio = Date.now()
  const ficha: Record<string, unknown> = { escena: e.nombre, formato: f }
  analisis.push(ficha)
  const fallos: string[] = []
  ficha['fallos'] = fallos
  try {
    if (error) throw new Error(error.message)
    const estado = await invocar(supabase, id)
    if (estado === 401 || estado === 403) {
      throw new Parada(`La función ha dejado de reconocerte (${estado}).`)
    }
    if (estado !== 202) throw new Parada(`La función respondió ${estado} y no ha empezado.`)
    // El segundo toque seguido no puede pagar otro análisis.
    const repetido = await invocar(supabase, id)
    if (repetido !== 409) fallos.push(`el segundo toque respondió ${repetido}, no 409`)
    let fin = await esperar(supabase, id)
    if (fin.estado === 'error' && fin.analisis_reintentar) {
      await invocar(supabase, id, true)
      fin = await esperar(supabase, id)
    }
    ficha['resumen'] = fin.resumen
    const escena = await leerEscena(supabase, id)
    Object.assign(ficha, escena)
    if (fin.estado === 'lista') fallos.push(...compararReplicas(e, escena.replicas))
    else fallos.push(String(fin.mensaje_error))
  } catch (fallo) {
    fallos.push(apuntar(fallo))
    if (fallo instanceof Parada) throw fallo
  } finally {
    ficha['segundos'] = (Date.now() - inicio) / 1000
    const intentos = await supabase
      .from('analisis')
      .select('intento, resultado, tokens_entrada, tokens_salida, coste_usd, duracion_ms')
      .eq('separata_id', id)
      .order('creado_en')
    if (intentos.error) fallos.push(apuntar(intentos.error.message))
    ficha['intentos'] = intentos.data ?? []
    const coste = (intentos.data ?? []).reduce((suma, i) => suma + Number(i.coste_usd), 0)
    ficha['coste'] = coste
    try {
      await borrar(supabase, id, ruta)
      ficha['borrada'] = true
    } catch (fallo) {
      ficha['borrada'] = false
      fallos.push(`no se ha podido borrar: ${apuntar(fallo)}`)
    }
    console.log(
      `${fallos.length ? 'MAL ' : 'BIEN'} ${e.nombre} ${f}: ` +
        `${(ficha['segundos'] as number).toFixed(0)} s, ${coste.toFixed(4)} $`,
    )
    for (const fallo of fallos) console.log('     ', fallo)
  }
}

let yo: Usuario | null = null
try {
  const filtro = process.argv[2]
  const escenas = ESCENAS.filter((e) => !filtro || e.nombre === filtro)
  if (!escenas.length) throw new Parada(`No hay ninguna escena que se llame así.`)
  yo = await comprobarAcceso()
  console.log('Acceso correcto. Empiezan los análisis.')
  for (const e of escenas) {
    for (const f of FORMATOS) {
      const antes = await gastado(yo.supabase)
      if (antes + MARGEN_USD > TOPE_USD) {
        throw new Parada(`Tope de ${TOPE_USD} $ cerca (${antes.toFixed(3)} $).`)
      }
      await probarEscena(yo, e, f)
    }
  }
} catch (error) {
  const mensaje = mensajeDe(error)
  if (errores.at(-1) !== mensaje) errores.push(mensaje)
  console.log('\nPARADO:', mensaje)
}

const gastadoTotal = yo ? await gastado(yo.supabase).catch(() => null) : 0
const todoBien = !errores.length && analisis.every((a) => !(a['fallos'] as string[]).length)
informe.resultado = todoBien ? 'TODO BIEN' : 'HAY FALLOS'
mkdirSync('material', { recursive: true })
writeFileSync(
  'material/resultado-prueba.json',
  JSON.stringify({ ...informe, gastado_total_usd: gastadoTotal }, null, 2),
)
console.log(
  `\nGastado en total (si hubo cortes, contados por lo alto): ${gastadoTotal?.toFixed(4) ?? '?'} $`,
)
console.log(informe.resultado)
console.log('Detalle en material/resultado-prueba.json (no se sube al repo).')
await yo?.supabase.auth.signOut({ scope: 'local' })
process.exit(todoBien ? 0 : 1)
