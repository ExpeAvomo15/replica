import { claveAudio, LIMITE_CARACTERES, rutaAudio, textoParaVoz } from '../_compartido/audio.ts'
import { ErrorHttp } from '../_compartido/peticion.ts'
import { lineasQueDiceLaApp } from '../_compartido/replicas.ts'
import { localeDe, ordenarVoces, siguienteVoz } from './elegir.ts'
import type { Genero, Voz } from './elegir.ts'
import type { ElevenLabs } from './elevenlabs.ts'

export interface Personaje {
  id: string
  nombre: string
  sexo: string
  edad: string | null
  acento: string | null
  voz_id: string | null
}
export interface Linea {
  id: string
  tipo: 'dialogo' | 'acotacion' | 'encabezado'
  texto: string
  direccion: string | null
  personajes: string[]
}
export interface Escena {
  userId: string
  separataId: string
  miPersonajeId: string | null
  personajes: Personaje[]
  lineas: Linea[]
}

export type Reserva = 'reservado' | 'listo' | 'ocupado' | 'limite'
export interface Almacen {
  ponerVoz(personajeId: string, voz: Voz): Promise<void>
  reservar(lineaId: string, clave: string, caracteres: number, limite: number): Promise<Reserva>
  subir(ruta: string, audio: ArrayBuffer): Promise<void>
  retirar(ruta: string): Promise<void>
  /**
   * Con `devolver`, descuenta caracteres que al final no se gastaron.
   * Devuelve false si la separata se ha borrado mientras tanto.
   */
  cerrar(lineaId: string, clave: string, listo: boolean, devolver: number): Promise<boolean>
}

/** Personajes que la app interpreta. El mío nunca está, aunque comparta frases. */
function reparto(e: Escena): Personaje[] {
  if (!e.miPersonajeId) throw new ErrorHttp(409, 'Elige primero quién eres tú.')
  const hablan = new Set(lineasQueDiceLaApp(e.lineas, e.miPersonajeId).flatMap((l) => l.personajes))
  return e.personajes.filter((p) => hablan.has(p.id))
}

function generoDe(p: Personaje): Genero {
  if (p.sexo === 'mujer' || p.sexo === 'hombre') return p.sexo
  throw new ErrorHttp(409, `Falta saber si ${p.nombre} tiene voz de mujer o de hombre.`)
}

const candidatas = async (p: Personaje, eleven: ElevenLabs) => {
  const genero = generoDe(p)
  const voces = await eleven.voces(genero, localeDe(p.acento))
  return ordenarVoces(voces, { genero, edad: p.edad, acento: p.acento })
}
const SIN_VOZ = 'No hay una voz libre adecuada en ElevenLabs.'

/** Da voz a quien no la tiene, todas distintas. Las que ya había no cambian. */
export async function repartirVoces(e: Escena, eleven: ElevenLabs, a: Almacen): Promise<void> {
  const papeles = reparto(e)
  papeles.forEach(generoDe)
  const ocupadas = new Set(papeles.flatMap((p) => p.voz_id ?? []))
  for (const p of papeles) {
    if (p.voz_id) continue
    const voz = siguienteVoz(await candidatas(p, eleven), null, ocupadas)
    if (!voz) throw new ErrorHttp(502, SIN_VOZ)
    ocupadas.add(voz.voice_id)
    await a.ponerVoz(p.id, voz)
  }
}

export async function cambiarVoz(
  e: Escena, personajeId: string, eleven: ElevenLabs, a: Almacen,
): Promise<void> {
  const papeles = reparto(e)
  const p = papeles.find((x) => x.id === personajeId)
  if (!p) throw new ErrorHttp(409, 'Ese personaje no lo dice la app.')
  const ocupadas = new Set(papeles.flatMap((x) => (x.id === p.id ? [] : (x.voz_id ?? []))))
  const voz = siguienteVoz(await candidatas(p, eleven), p.voz_id, ocupadas)
  if (!voz) throw new ErrorHttp(502, SIN_VOZ)
  await a.ponerVoz(p.id, voz)
}

/** Genera un audio: una frase dicha por un personaje. Si ya existe, no gasta. */
export async function generarAudio(
  e: Escena, lineaId: string, personajeId: string, eleven: ElevenLabs, a: Almacen,
): Promise<void> {
  // La única puerta: si la regla dice que no la dice la app, no se genera.
  const linea = lineasQueDiceLaApp(e.lineas, e.miPersonajeId).find((l) => l.id === lineaId)
  const p = e.personajes.find((x) => x.id === personajeId)
  if (!linea || !p || !linea.personajes.includes(p.id)) {
    throw new ErrorHttp(409, 'Esa frase no la dice la app.')
  }
  if (!p.voz_id) throw new ErrorHttp(409, `${p.nombre} todavía no tiene voz.`)
  const texto = textoParaVoz(linea, p)
  if (!texto) throw new ErrorHttp(409, 'Esa frase no tiene nada que pronunciar.')

  const clave = await claveAudio(p.voz_id, texto)
  const reserva = await a.reservar(linea.id, clave, texto.length, LIMITE_CARACTERES)
  if (reserva === 'listo') return
  if (reserva === 'ocupado') throw new ErrorHttp(409, 'Ese audio ya se está generando.')
  if (reserva === 'limite') {
    throw new ErrorHttp(
      422,
      `Esta escena llega al límite de ${LIMITE_CARACTERES.toLocaleString('es-ES')} caracteres de voz.`,
    )
  }

  let audio: ArrayBuffer
  try {
    audio = await eleven.sintetizar(p.voz_id, texto)
  } catch (error) {
    await a.cerrar(linea.id, clave, false, texto.length).catch(() => {})
    throw error
  }
  try {
    const ruta = rutaAudio(e.userId, e.separataId, linea.id, clave)
    await a.subir(ruta, audio)
    if (!(await a.cerrar(linea.id, clave, true, 0))) await a.retirar(ruta)
  } catch (error) {
    await a.cerrar(linea.id, clave, false, 0).catch(() => {}) // gastado, pero sin guardar
    throw error
  }
}
