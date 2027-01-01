import { BUCKET_AUDIOS } from '../../supabase/functions/_compartido/audio.ts'
import { supabase } from '../lib/cliente'
import { ErrorVisible } from '../lib/errores'
import { anotarPendiente, pendientesDe, tacharPendiente } from './pendientes'
import type { Separata } from './tipos'

const BUCKET = 'separatas'
const EDAD_LIMPIEZA_MS = 15 * 60 * 1000

export type Original = { tipo: 'pdf'; archivo: File } | { tipo: 'texto'; texto: string }

/** La escena actual: la última guardada. */
export async function obtenerActual(): Promise<Separata | null> {
  const { data, error } = await supabase
    .from('separatas')
    .select('*')
    .order('creada_en', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function obtenerSeparata(id: string): Promise<Separata | null> {
  const { data, error } = await supabase.from('separatas').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

/**
 * Guarda archivo y ficha como si fueran una sola cosa.
 *
 * `id` lo crea el formulario y se mantiene entre reintentos: repetir con el
 * mismo id reescribe lo mismo y nunca duplica. Primero va el archivo, así no
 * hay fichas sin PDF; si la ficha falla, se retira el archivo.
 */
export async function guardarSeparata(
  userId: string,
  id: string,
  original: Original,
): Promise<void> {
  const ruta = original.tipo === 'pdf' ? `${userId}/${id}/original.pdf` : null
  const ficha = {
    id,
    user_id: userId,
    titulo: 'Escena', // lo exige la tabla; la app no lo enseña
    tipo_origen: original.tipo,
    ruta_archivo: ruta,
    texto_original: original.tipo === 'texto' ? original.texto : null,
  }

  if (ruta && original.tipo === 'pdf') {
    anotarPendiente(ruta)
    // Algunos móviles no informan del tipo: se fija aquí para que el bucket lo acepte.
    const pdf = new File([original.archivo], 'original.pdf', { type: 'application/pdf' })
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(ruta, pdf, { upsert: true, contentType: 'application/pdf' })
    if (error) {
      await retirarSiSobra(ruta, id)
      throw error
    }
  }

  const { error } = await supabase.from('separatas').upsert(ficha)
  if (error) {
    // La respuesta puede perderse con la ficha ya guardada: se mira antes de deshacer.
    const guardada = await obtenerSeparata(id).catch(() => undefined)
    const coincide =
      guardada != null &&
      (Object.keys(ficha) as (keyof typeof ficha)[]).every((c) => guardada[c] === ficha[c])
    if (!coincide) {
      if (ruta) await retirarSiSobra(ruta, id)
      throw error
    }
  }
  if (ruta) tacharPendiente(ruta)
}

/**
 * Borra un archivo subido si ninguna ficha lo usa. Si no se puede comprobar
 * (sin conexión), no toca nada: sigue en el diario y se limpiará después.
 */
async function retirarSiSobra(ruta: string, id: string): Promise<void> {
  try {
    const ficha = await obtenerSeparata(id)
    if (ficha?.ruta_archivo !== ruta) await borrarArchivo(ruta)
    tacharPendiente(ruta)
  } catch {
    // Queda anotado para limpiarPendientes().
  }
}

/** Retira restos de subidas que se cortaron y no se reintentaron. */
export async function limpiarPendientes(userId: string): Promise<void> {
  for (const ruta of pendientesDe(userId, EDAD_LIMPIEZA_MS)) {
    const id = ruta.split('/')[1]
    if (id) await retirarSiSobra(ruta, id)
  }
}

async function borrarArchivo(ruta: string): Promise<void> {
  const bucket = supabase.storage.from(BUCKET)
  const { data, error } = await bucket.remove([ruta])
  if (error) throw error
  if (data.length > 0) return
  // Storage no da error si no borra nada: se confirma que de verdad no está.
  const corte = ruta.lastIndexOf('/')
  const resto = await bucket.list(ruta.slice(0, corte))
  if (resto.error) throw resto.error
  if (resto.data.some((a) => a.name === ruta.slice(corte + 1))) {
    throw new ErrorVisible('No se ha podido borrar el archivo. Vuelve a intentarlo.')
  }
}

async function borrarAudios(carpeta: string): Promise<void> {
  const bucket = supabase.storage.from(BUCKET_AUDIOS)
  for (;;) {
    const lista = await bucket.list(carpeta, { limit: 500 })
    if (lista.error) throw lista.error
    if (lista.data.length === 0) return
    const { data, error } = await bucket.remove(lista.data.map((a) => `${carpeta}/${a.name}`))
    if (error) throw error
    if (data.length === 0) throw new ErrorVisible('No se han podido borrar los audios.')
  }
}

/** Primero los archivos y después la ficha: si algo falla, se puede reintentar. */
export async function borrarSeparata(
  separata: Pick<Separata, 'id' | 'user_id' | 'ruta_archivo'>,
): Promise<void> {
  await borrarAudios(`${separata.user_id}/${separata.id}`)
  if (separata.ruta_archivo) await borrarArchivo(separata.ruta_archivo)
  const { error } = await supabase.from('separatas').delete().eq('id', separata.id)
  if (error) throw error
}
