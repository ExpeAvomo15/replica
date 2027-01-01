/**
 * Prueba de verdad contra Supabase y Claude. GASTA SALDO (con tope).
 *   npm run probar:real            escenas + segundo usuario
 *   npm run probar:real -- faro    solo una escena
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

async function entrar(quien: string) {
  const email = await preguntar(`Email de ${quien}: `)
  if (!email) return null
  const password = await preguntar('Contraseña (no se verá): ', true)
  const supabase = createClient(url, clave, { auth: { persistSession: false } })
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`No se ha podido entrar: ${error.message}`)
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

const yo = await entrar('tu usuario de la app')
if (!yo) throw new Error('Hace falta tu usuario.')
console.log('Segundo usuario, para comprobar que NO puede gastar tu saldo (Intro para saltarlo).')
const otro = await entrar('el usuario de prueba')

const informe: Record<string, unknown> = { fecha: new Date().toISOString(), analisis: [] }
const filtro = process.argv[2]
let todoBien = true

// ------------------------------------------------ Quién puede gastar
const acceso: Record<string, unknown> = {}
const sinSesion = await fetch(`${url}/functions/v1/analizar-separata`, {
  method: 'POST',
  headers: { apikey: clave, 'content-type': 'application/json' },
  body: JSON.stringify({ separata_id: crypto.randomUUID() }),
})
acceso['sin_sesion'] = sinSesion.status
todoBien &&= sinSesion.status === 401
if (otro && otro.userId !== yo.userId) {
  // Con una separata suya y válida: lo único que lo frena es no ser el permitido.
  const suya = await crear(otro.supabase, otro.userId, ESCENAS[0]!, 'texto')
  acceso['otro_usuario'] = await invocar(otro.supabase, suya.id)
  const filas = bien(await otro.supabase.from('analisis').select('id'))!
  acceso['otro_usuario_llamadas_a_claude'] = filas.length
  acceso['otro_usuario_ve_separatas_ajenas'] = bien(
    await otro.supabase.from('separatas').select('id').neq('user_id', otro.userId),
  )!.length
  await borrar(otro.supabase, suya.id, suya.ruta)
  todoBien &&=
    acceso['otro_usuario'] === 403 &&
    filas.length === 0 &&
    acceso['otro_usuario_ve_separatas_ajenas'] === 0
} else {
  acceso['otro_usuario'] = 'no probado'
}
informe['acceso'] = acceso
console.log('Acceso:', acceso)

// -------------------------------------------------- Escenas de verdad
for (const e of ESCENAS.filter((x) => !filtro || x.nombre === filtro)) {
  for (const f of FORMATOS) {
    const antes = await gastado(yo.supabase)
    if (antes + MARGEN_USD > TOPE_USD) {
      console.log(`Tope de ${TOPE_USD} $ cerca (${antes.toFixed(3)} $): paro aquí.`)
      todoBien = false
      break
    }
    const { id, ruta, error } = await crear(yo.supabase, yo.userId, e, f)
    try {
      if (error) throw new Error(error.message)
      const inicio = Date.now()
      const estado = await invocar(yo.supabase, id)
      if (estado === 403) {
        throw new Error('La función no te reconoce: revisa el secreto USUARIO_PERMITIDO_ID.')
      }
      if (estado !== 202) throw new Error(`La función respondió ${estado}.`)
      // El segundo toque seguido no puede pagar otro análisis.
      const repetido = await invocar(yo.supabase, id)
      let fin = await esperar(yo.supabase, id)
      if (fin.estado === 'error' && fin.analisis_reintentar) {
        await invocar(yo.supabase, id, true)
        fin = await esperar(yo.supabase, id)
      }
      const segundos = (Date.now() - inicio) / 1000
      const intentos = bien(
        await yo.supabase
          .from('analisis')
          .select('intento, resultado, tokens_entrada, tokens_salida, coste_usd, duracion_ms')
          .eq('separata_id', id)
          .order('creado_en'),
      )!
      const escena = await leerEscena(yo.supabase, id)
      const fallos =
        fin.estado === 'lista' ? compararReplicas(e, escena.replicas) : [String(fin.mensaje_error)]
      if (repetido !== 409) fallos.push(`el segundo toque respondió ${repetido}, no 409`)
      todoBien &&= fallos.length === 0
      const coste = intentos.reduce((s, i) => s + Number(i.coste_usd), 0)
      ;(informe['analisis'] as unknown[]).push({
        escena: e.nombre, formato: f, fallos, segundos, coste, intentos, resumen: fin.resumen, ...escena,
      })
      console.log(
        `${fallos.length ? 'MAL ' : 'BIEN'} ${e.nombre} ${f}: ${escena.replicas.length}/${e.replicas.length} réplicas, ` +
          `${segundos.toFixed(0)} s, ${coste.toFixed(4)} $`,
      )
      for (const fallo of fallos) console.log('     ', fallo)
    } catch (error) {
      todoBien = false
      console.log(`MAL  ${e.nombre} ${f}:`, (error as Error).message)
    } finally {
      await borrar(yo.supabase, id, ruta)
    }
  }
}

informe['gastado_total_usd'] = await gastado(yo.supabase)
mkdirSync('material', { recursive: true })
writeFileSync('material/resultado-prueba.json', JSON.stringify(informe, null, 2))
console.log(`\nGastado en total (si hubo cortes, contados por lo alto): ${(informe['gastado_total_usd'] as number).toFixed(4)} $`)
console.log(todoBien ? 'TODO BIEN' : 'HAY FALLOS')
console.log('Detalle en material/resultado-prueba.json (no se sube al repo).')
await yo.supabase.auth.signOut({ scope: 'local' })
await otro?.supabase.auth.signOut({ scope: 'local' })
process.exit(todoBien ? 0 : 1)
