import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../lib/cliente'
import { ErrorVisible } from '../lib/errores'
import type { Escena, Linea } from './tipos'

/** La función trabaja con la sesión de quien la llama: que no caduque a mitad. */
const MARGEN_SESION_S = 5 * 60
const SI_FALLA = 'No se ha podido preparar la escena.'

export type Original = { tipo: 'pdf'; archivo: File } | { tipo: 'texto'; texto: string }

/** Lo que responde la función: quién habla va por posición en la lista. */
type Respuesta =
  | {
      escena: {
        personajes: { nombre: string }[]
        lineas: (Omit<Linea, 'id' | 'personajes'> & { personajes: number[] })[]
      }
    }
  | { mensaje: string; reintentar: boolean }

async function pedirAnalisis(original: Original, intento: 1 | 2): Promise<Respuesta> {
  const { data: sesion } = await supabase.auth.getSession()
  if ((sesion.session?.expires_at ?? 0) - Date.now() / 1000 < MARGEN_SESION_S) {
    const { error } = await supabase.auth.refreshSession()
    if (error) throw error
  }
  const cuerpo = new FormData()
  cuerpo.set('intento', String(intento))
  if (original.tipo === 'pdf') cuerpo.set('pdf', original.archivo, 'guion.pdf')
  else cuerpo.set('texto', original.texto)

  const { data, error } = await supabase.functions.invoke<Respuesta>('analizar-separata', {
    body: cuerpo,
  })
  if (error instanceof FunctionsHttpError) {
    const respuesta = (await error.context.json().catch(() => null)) as { mensaje?: string } | null
    throw new ErrorVisible(respuesta?.mensaje ?? SI_FALLA)
  }
  if (error || !data) {
    throw new ErrorVisible(`${SI_FALLA} Revisa la conexión y no salgas de la app mientras tanto.`)
  }
  return data
}

/** Manda el guion a Claude y devuelve la escena. En Supabase no se escribe nada. */
export async function analizarGuion(original: Original): Promise<Escena> {
  let r = await pedirAnalisis(original, 1)
  // El segundo y último intento, cuando no cupo en la primera llamada.
  if (!('escena' in r) && r.reintentar) r = await pedirAnalisis(original, 2)
  if (!('escena' in r)) throw new ErrorVisible(r.mensaje || SI_FALLA)

  const personajes = r.escena.personajes.map((p, i) => ({ id: `p${i}`, nombre: p.nombre }))
  return {
    id: crypto.randomUUID(),
    personajes,
    lineas: r.escena.lineas.map((l, i) => ({
      id: `l${i}`,
      tipo: l.tipo,
      texto: l.texto,
      acotacion: l.acotacion,
      pausa: l.pausa,
      personajes: l.personajes.flatMap((n) => personajes[n]?.id ?? []),
    })),
    miPersonajeId: null,
    guardados: [],
  }
}
