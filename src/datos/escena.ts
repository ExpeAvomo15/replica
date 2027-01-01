import { supabase } from '../lib/cliente'
import { llamarFuncion } from './funciones'
import type { Escena, Linea } from './tipos'

export const pedirAnalisis = (separataId: string, reintento = false) =>
  llamarFuncion(
    'analizar-separata',
    { separata_id: separataId, reintento },
    'No se ha podido preparar la escena.',
  )

/** Da por fallidos los análisis que llevan más de 3 minutos, con la hora del servidor. */
export async function liberarAtascados(): Promise<void> {
  await supabase.rpc('liberar_analisis_atascados')
}

export async function obtenerEscena(separataId: string): Promise<Escena> {
  const [personajes, lineas, quienes] = await Promise.all([
    supabase.from('personajes').select('*').eq('separata_id', separataId).order('orden'),
    supabase
      .from('lineas')
      .select('id, tipo, texto, acotacion, ritmo, pausa')
      .eq('separata_id', separataId)
      .order('orden'),
    supabase
      .from('lineas_personajes')
      .select('linea_id, personaje_id')
      .eq('separata_id', separataId),
  ])
  if (personajes.error) throw personajes.error
  if (lineas.error) throw lineas.error
  if (quienes.error) throw quienes.error

  const porLinea = new Map<string, string[]>()
  for (const q of quienes.data) {
    porLinea.set(q.linea_id, [...(porLinea.get(q.linea_id) ?? []), q.personaje_id])
  }
  return {
    personajes: personajes.data,
    lineas: lineas.data.map((l) => ({ ...l, personajes: porLinea.get(l.id) ?? [] })),
  }
}

export async function elegirPersonaje(
  separataId: string,
  personajeId: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('separatas')
    .update({ mi_personaje_id: personajeId })
    .eq('id', separataId)
  if (error) throw error
}

export async function guardarSexo(personajeId: string, sexo: 'mujer' | 'hombre'): Promise<void> {
  const { error } = await supabase.from('personajes').update({ sexo }).eq('id', personajeId)
  if (error) throw error
}

/** Corrige el texto de una frase y quién la dice. */
export async function corregirLinea(
  separataId: string,
  linea: Linea,
  texto: string,
  personajes: string[],
): Promise<void> {
  const { error } = await supabase.rpc('guardar_linea', {
    p_separata: separataId,
    p_linea: linea.id,
    p_despues_de: null,
    p_tipo: linea.tipo,
    p_texto: texto.trim(),
    p_acotacion: linea.acotacion,
    p_personajes: personajes,
  })
  if (error) throw error
}
