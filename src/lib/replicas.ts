import type { Linea } from '../datos/tipos'

/**
 * REGLA CLAVE: la única función que decide qué líneas dice la app en voz alta.
 * Las voces (bloque 3) y el ensayo (bloque 4) tienen que pasar por aquí.
 *
 * La app solo dice diálogos de otros personajes. Nunca dice:
 * - acotaciones ni encabezados;
 * - una frase mía, aunque la diga a la vez que otros;
 * - una frase sin personaje asignado, porque podría ser mía;
 * - nada, si todavía no he elegido personaje.
 *
 * De cada línea se lee solo `texto`; `acotacion` es una indicación, no se pronuncia.
 */
export function lineasQueDiceLaApp(
  lineas: readonly Linea[],
  miPersonajeId: string | null,
): Linea[] {
  if (!miPersonajeId) return []
  return lineas.filter(
    (l) =>
      l.tipo === 'dialogo' && l.personajes.length > 0 && !l.personajes.includes(miPersonajeId),
  )
}

export const esMia = (linea: Linea, miPersonajeId: string | null) =>
  linea.tipo === 'dialogo' && miPersonajeId !== null && linea.personajes.includes(miPersonajeId)

export const contarReplicas = (lineas: readonly Linea[], personajeId: string) =>
  lineas.filter((l) => esMia(l, personajeId)).length
