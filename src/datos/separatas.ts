import { supabase } from '../lib/cliente'
import { ErrorVisible } from '../lib/errores'
import { anotarPendiente, pendientesDe, tacharPendiente } from './pendientes'
import type { Separata, SeparataResumen } from './tipos'

const BUCKET = 'separatas'
export const SEGUNDOS_URL = 10 * 60
const EDAD_LIMPIEZA_MS = 15 * 60 * 1000

export type Original = { tipo: 'pdf'; archivo: File } | { tipo: 'texto'; texto: string }

export interface DatosSeparata {
  titulo: string
  proyecto: string
  fechaLimite: string | null
  original: Original
}

export async function listarSeparatas(): Promise<SeparataResumen[]> {
  const { data, error } = await supabase
    .from('separatas')
    .select(
      'id, titulo, proyecto, fecha_limite, tipo_origen, ruta_archivo, estado, mensaje_error, creada_en',
    )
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
  datos: DatosSeparata,
): Promise<void> {
  const { original } = datos
  const ruta = original.tipo === 'pdf' ? `${userId}/${id}/original.pdf` : null
  const ficha = {
    id,
    user_id: userId,
    titulo: datos.titulo.trim(),
    proyecto: datos.proyecto.trim(),
    fecha_limite: datos.fechaLimite,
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
    throw new ErrorVisible('No se ha podido borrar el archivo. La separata sigue en tu lista.')
  }
}

/** Primero el archivo y después la ficha: si algo falla, se puede reintentar. */
export async function borrarSeparata(
  separata: Pick<Separata, 'id' | 'ruta_archivo'>,
): Promise<void> {
  if (separata.ruta_archivo) await borrarArchivo(separata.ruta_archivo)
  const { error } = await supabase.from('separatas').delete().eq('id', separata.id)
  if (error) throw error
}

export async function firmarUrl(ruta: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(ruta, SEGUNDOS_URL)
  if (error) throw error
  return data.signedUrl
}
