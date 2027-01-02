import type { Escena, Grabaciones, Linea, Personaje } from '../datos/tipos'
import { lineasQueDiceLaApp, sePronuncia } from './replicas'

/** Un personaje de réplica con las frases que hay que grabarle, en orden. */
export interface Papel {
  personaje: Personaje
  lineas: Linea[]
}

/**
 * Qué se graba: lo que la app dice según la regla clave, menos los silencios ("...").
 * Una frase de varios se graba una sola vez, con el primero de la lista.
 */
export function papelesPorGrabar(escena: Escena): Papel[] {
  const papeles = escena.personajes.map((personaje): Papel => ({ personaje, lineas: [] }))
  for (const linea of lineasQueDiceLaApp(escena.lineas, escena.miPersonajeId)) {
    if (!sePronuncia(linea.texto)) continue
    papeles.find((p) => linea.personajes.includes(p.personaje.id))?.lineas.push(linea)
  }
  return papeles.filter((p) => p.lineas.length > 0)
}

export type EstadoFrase = 'sin grabar' | 'grabada' | 'volver a grabar'

export function estadoDeFrase(linea: Linea, grabaciones: Grabaciones): EstadoFrase {
  const grabacion = grabaciones.get(linea.id)
  if (!grabacion) return 'sin grabar'
  return grabacion.texto === linea.texto ? 'grabada' : 'volver a grabar'
}

export const estaGuardado = (papel: Papel, escena: Escena, grabaciones: Grabaciones) =>
  escena.guardados.includes(papel.personaje.id) &&
  papel.lineas.every((l) => estadoDeFrase(l, grabaciones) === 'grabada')

/** Por dónde seguir: la primera sin grabar, la última si falta cerrar, o la primera. */
export function dondeSeguir(papel: Papel, escena: Escena, grabaciones: Grabaciones): number {
  const pendiente = papel.lineas.findIndex((l) => estadoDeFrase(l, grabaciones) !== 'grabada')
  if (pendiente !== -1) return pendiente
  return estaGuardado(papel, escena, grabaciones) ? 0 : papel.lineas.length - 1
}
