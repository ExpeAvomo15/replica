/**
 * Prueba de verdad contra Supabase y Claude. GASTA SALDO (con tope).
 *   npm run probar:real            todas las escenas
 *   npm run probar:real -- faro    solo una escena
 * Antes de gastar comprueba el acceso; si falla, se para.
 * No prueba el rechazo a otro usuario: eso solo está en tests/analizar.test.ts.
 * Pide las contraseñas en la terminal: no se muestran, no se guardan.
 * La función no guarda nada. El resultado queda en material/ (fuera del repo).
 */
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import type { Resultado } from '../supabase/functions/analizar-separata/analizar.ts'
import { compararReplicas, ESCENAS, textoPegado } from './escenas.ts'
import type { EscenaDePrueba } from './escenas.ts'
import { pdfConTexto, pdfEscaneado } from './pdf.ts'

const TOPE_USD = 2
/** Peor caso de un intento: 32.000 tokens de salida y una entrada holgada. */
const PEOR_INTENTO_USD = 0.35
/** Lo que se reserva por análisis antes de empezarlo, con sus dos intentos. */
const MARGEN_USD = 2 * PEOR_INTENTO_USD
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

async function entrar() {
  const email = await preguntar('Email de tu usuario de la app: ')
  if (!email) throw new Parada('Hace falta tu usuario.')
  const password = await preguntar('Contraseña (no se verá): ', true)
  privado.add(email)
  if (password) privado.add(password)
  const supabase = createClient(url, clave, { auth: { persistSession: false } })
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Parada(`No se ha podido entrar: ${error.message}`)
  privado.add(data.user.id)
  return supabase
}

async function invocar(supabase: SupabaseClient, campos: Record<string, string | File>) {
  const cuerpo = new FormData()
  for (const [campo, valor] of Object.entries(campos)) cuerpo.set(campo, valor)
  const r = await supabase.functions.invoke<Resultado>('analizar-separata', { body: cuerpo })
  const estado = r.error ? ((r.error.context as Response | undefined)?.status ?? 0) : 200
  return { estado, resultado: r.data }
}

const acceso: Record<string, unknown> = {}
const analisis: Record<string, unknown>[] = []
const errores: string[] = []
let gastado = 0
const informe = { fecha: new Date().toISOString(), resultado: '', acceso, errores, analisis }
const apuntar = (error: unknown) => {
  const mensaje = mensajeDe(error)
  errores.push(mensaje)
  return mensaje
}

/** Sin guion, la función contesta antes de llegar a Claude: 400 si me reconoce y 403 si no. */
async function comprobarAcceso(): Promise<SupabaseClient> {
  const sinSesion = await fetch(`${url}/functions/v1/analizar-separata`, {
    method: 'POST',
    headers: { apikey: clave },
    body: new FormData(),
  })
  acceso['sin_sesion'] = sinSesion.status
  if (sinSesion.status !== 401) throw new Parada(`Sin sesión respondió ${sinSesion.status}, no 401.`)

  const supabase = await entrar()
  const { estado } = await invocar(supabase, {})
  acceso['mi_usuario'] = estado
  if (estado === 403) {
    throw new Parada('La función no te reconoce: revisa el valor de USUARIO_PERMITIDO_ID.')
  }
  if (estado !== 400) throw new Parada(`La función respondió ${estado} a tu usuario, no 400.`)
  return supabase
}

async function original(e: EscenaDePrueba, f: Formato): Promise<Record<string, string | File>> {
  if (f === 'texto') return { texto: textoPegado(e) }
  const bytes = await (f === 'pdf' ? pdfConTexto(e) : pdfEscaneado(e))
  return { pdf: new File([new Uint8Array(bytes)], 'guion.pdf', { type: 'application/pdf' }) }
}

async function probarEscena(supabase: SupabaseClient, e: EscenaDePrueba, f: Formato) {
  const inicio = Date.now()
  const fallos: string[] = []
  const ficha: Record<string, unknown> = { escena: e.nombre, formato: f, fallos }
  analisis.push(ficha)
  const intentos: Resultado['intentos'] = []
  const campos = await original(e, f)
  try {
    for (const intento of ['1', '2']) {
      const { estado, resultado } = await invocar(supabase, { ...campos, intento })
      if (!resultado) {
        gastado += MARGEN_USD // no se sabe: se cuenta el peor caso
        throw new Parada(`La función respondió ${estado}.`)
      }
      intentos.push(...resultado.intentos)
      // Un intento cortado no dice cuánto generó: para el tope se cuenta el peor caso.
      for (const i of resultado.intentos) gastado += i.tokensSalida ? i.costeUsd : PEOR_INTENTO_USD
      if ('escena' in resultado) {
        const { personajes, lineas } = resultado.escena
        const replicas = lineas
          .filter((l) => l.tipo === 'dialogo')
          .map((l) => ({ ...l, personajes: l.personajes.map((n) => personajes[n]!.nombre) }))
        Object.assign(ficha, {
          personajes,
          replicas,
          otras: lineas.filter((l) => l.tipo !== 'dialogo').map((l) => `${l.tipo}: ${l.texto}`),
        })
        fallos.push(...compararReplicas(e, replicas))
        break
      }
      if (intento === '2' || !resultado.reintentar) {
        fallos.push(resultado.mensaje)
        break
      }
    }
  } catch (fallo) {
    fallos.push(apuntar(fallo))
    throw fallo
  } finally {
    const coste = intentos.reduce((suma, i) => suma + i.costeUsd, 0)
    const segundos = (Date.now() - inicio) / 1000
    Object.assign(ficha, { segundos, intentos, coste })
    console.log(
      `${fallos.length ? 'MAL ' : 'BIEN'} ${e.nombre} ${f}: ${segundos.toFixed(0)} s, ${coste.toFixed(4)} $`,
    )
    for (const fallo of fallos) console.log('     ', fallo)
  }
}

let supabase: SupabaseClient | null = null
try {
  const filtro = process.argv[2]
  const escenas = ESCENAS.filter((e) => !filtro || e.nombre === filtro)
  if (!escenas.length) throw new Parada('No hay ninguna escena que se llame así.')
  supabase = await comprobarAcceso()
  console.log('Acceso correcto. Empiezan los análisis.')
  for (const e of escenas) {
    for (const f of FORMATOS) {
      if (gastado + MARGEN_USD > TOPE_USD) {
        throw new Parada(`Tope de ${TOPE_USD} $ cerca (${gastado.toFixed(3)} $).`)
      }
      await probarEscena(supabase, e, f)
    }
  }
} catch (error) {
  const mensaje = mensajeDe(error)
  if (errores.at(-1) !== mensaje) errores.push(mensaje)
  console.log('\nPARADO:', mensaje)
}

const todoBien = !errores.length && analisis.every((a) => !(a['fallos'] as string[]).length)
informe.resultado = todoBien ? 'TODO BIEN' : 'HAY FALLOS'
mkdirSync('material', { recursive: true })
writeFileSync(
  'material/resultado-prueba.json',
  JSON.stringify({ ...informe, gastado_total_usd: gastado }, null, 2),
)
console.log(`\nGastado en esta prueba (si hubo cortes, contados por lo alto): ${gastado.toFixed(4)} $`)
console.log(informe.resultado)
console.log('Detalle en material/resultado-prueba.json (no se sube al repo).')
await supabase?.auth.signOut({ scope: 'local' })
process.exit(todoBien ? 0 : 1)
