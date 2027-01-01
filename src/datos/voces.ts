import {
  BUCKET_AUDIOS, claveAudio, rutaAudio, textoParaVoz,
} from '../../supabase/functions/_compartido/audio.ts'
import { supabase } from '../lib/cliente'
import { lineasQueDiceLaApp } from '../lib/replicas'
import { llamarFuncion } from './funciones'
import type { Escena, Separata } from './tipos'

/** Un audio: una frase dicha por un personaje. */
export interface Pieza {
  lineaId: string
  personajeId: string
  clave: string
  ruta: string
}
export const idPieza = (p: Pick<Pieza, 'lineaId' | 'clave'>) => `${p.lineaId}:${p.clave}`

/** Los audios que hacen falta para ensayar. Nunca incluye los de mi personaje. */
export async function piezasNecesarias(
  separata: Pick<Separata, 'id' | 'user_id' | 'mi_personaje_id'>,
  escena: Escena,
): Promise<Pieza[]> {
  const porId = new Map(escena.personajes.map((p) => [p.id, p]))
  const piezas = lineasQueDiceLaApp(escena.lineas, separata.mi_personaje_id).flatMap((l) =>
    l.personajes.map(async (personajeId): Promise<Pieza | null> => {
      const p = porId.get(personajeId)
      const texto = p && textoParaVoz(l, p)
      if (!p?.voz_id || !texto) return null
      const clave = await claveAudio(p.voz_id, texto)
      const ruta = rutaAudio(separata.user_id, separata.id, l.id, clave)
      return { lineaId: l.id, personajeId, clave, ruta }
    }),
  )
  return (await Promise.all(piezas)).filter((p) => p !== null)
}

export async function audiosListos(separataId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('audios')
    .select('linea_id, clave')
    .eq('separata_id', separataId)
    .eq('listo', true)
  if (error) throw error
  return new Set(data.map((a) => idPieza({ lineaId: a.linea_id, clave: a.clave })))
}

const NO_VOZ = 'No se ha podido preparar la voz.'
export const repartirVoces = (separataId: string) =>
  llamarFuncion('voces', { accion: 'repartir', separata_id: separataId }, NO_VOZ)
export const cambiarVoz = (separataId: string, personajeId: string) =>
  llamarFuncion(
    'voces',
    { accion: 'cambiar', separata_id: separataId, personaje_id: personajeId },
    'No se ha podido cambiar la voz.',
  )
export const generarAudio = (separataId: string, p: Pieza) =>
  llamarFuncion(
    'voces',
    {
      accion: 'generar',
      separata_id: separataId,
      linea_id: p.lineaId,
      personaje_id: p.personajeId,
    },
    NO_VOZ,
  )

const descargados = new Map<string, Promise<string>>()
/** Descarga el audio una sola vez y devuelve una dirección local. */
export function urlDeAudio(ruta: string): Promise<string> {
  let url = descargados.get(ruta)
  if (!url) {
    url = supabase.storage
      .from(BUCKET_AUDIOS)
      .download(ruta)
      .then(({ data, error }) => {
        if (error) throw error
        return URL.createObjectURL(data)
      })
    descargados.set(ruta, url)
    url.catch(() => descargados.delete(ruta))
  }
  return url
}

export async function guardarVelocidad(personajeId: string, velocidad: number): Promise<void> {
  const { error } = await supabase.from('personajes').update({ velocidad }).eq('id', personajeId)
  if (error) throw error
}

export async function guardarSexo(personajeId: string, sexo: 'mujer' | 'hombre'): Promise<void> {
  const { error } = await supabase.from('personajes').update({ sexo }).eq('id', personajeId)
  if (error) throw error
}
