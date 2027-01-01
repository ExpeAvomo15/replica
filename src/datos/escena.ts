import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../lib/cliente'
import { ErrorVisible } from '../lib/errores'
import type { Escena, Linea, Personaje } from './tipos'

/** El análisis usa la sesión de quien lo pide: que no caduque a mitad. */
const MARGEN_SESION_S = 5 * 60

export async function pedirAnalisis(separataId: string, reintento = false): Promise<void> {
  const { data } = await supabase.auth.getSession()
  if ((data.session?.expires_at ?? 0) - Date.now() / 1000 < MARGEN_SESION_S) {
    const { error } = await supabase.auth.refreshSession()
    if (error) throw error
  }
  const { error } = await supabase.functions.invoke('analizar-separata', {
    body: { separata_id: separataId, reintento },
  })
  if (error instanceof FunctionsHttpError) {
    const cuerpo = (await error.context.json().catch(() => null)) as { mensaje?: string } | null
    throw new ErrorVisible(cuerpo?.mensaje ?? 'No se ha podido empezar el análisis.')
  }
  if (error) throw new ErrorVisible('No se ha podido empezar el análisis. Revisa la conexión.')
}

/** Da por fallidos los análisis que llevan más de 3 minutos, con la hora del servidor. */
export async function liberarAtascados(): Promise<void> {
  await supabase.rpc('liberar_analisis_atascados')
}

export async function obtenerEscena(separataId: string): Promise<Escena> {
  const [personajes, lineas, quienes] = await Promise.all([
    supabase.from('personajes').select('*').eq('separata_id', separataId).order('orden'),
    supabase
      .from('lineas')
      .select('id, tipo, texto, acotacion')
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

export async function elegirPersonaje(separataId: string, personajeId: string): Promise<void> {
  const { error } = await supabase
    .from('separatas')
    .update({ mi_personaje_id: personajeId })
    .eq('id', separataId)
  if (error) throw error
}

export type Rasgos = Pick<
  Personaje,
  'nombre' | 'sexo' | 'edad' | 'caracter' | 'relacion' | 'acento'
>

export async function guardarPersonaje(id: string, rasgos: Rasgos): Promise<void> {
  const { error } = await supabase.from('personajes').update(rasgos).eq('id', id)
  if (error) throw error
}

export async function unirPersonajes(sobra: string, queda: string): Promise<void> {
  const { error } = await supabase.rpc('unir_personajes', { p_sobra: sobra, p_queda: queda })
  if (error) throw error
}

export type DatosLinea = Omit<Linea, 'id'>

/** Con `id` corrige esa línea; sin él, crea una detrás de `despuesDe`. */
export async function guardarLinea(
  separataId: string,
  donde: { id: string } | { despuesDe: string | null },
  datos: DatosLinea,
): Promise<void> {
  const { error } = await supabase.rpc('guardar_linea', {
    p_separata: separataId,
    p_linea: 'id' in donde ? donde.id : null,
    p_despues_de: 'id' in donde ? null : donde.despuesDe,
    p_tipo: datos.tipo,
    p_texto: datos.texto.trim(),
    p_acotacion: datos.acotacion?.trim() || null,
    p_personajes: datos.personajes,
  })
  if (error) throw error
}

export async function moverLinea(id: string, subir: boolean): Promise<void> {
  const { error } = await supabase.rpc('mover_linea', { p_linea: id, p_subir: subir })
  if (error) throw error
}

export async function borrarLinea(id: string): Promise<void> {
  const { error } = await supabase.from('lineas').delete().eq('id', id)
  if (error) throw error
}
