/** Lo mínimo de una línea para decidir. */
interface Linea {
  tipo: 'dialogo' | 'acotacion' | 'encabezado'
  personajes: string[]
}

/**
 * REGLA CLAVE: la única función que decide qué líneas dice la app en voz alta.
 * Escuchar una voz y ensayar pasan todos por aquí.
 *
 * La app solo dice diálogos de otros personajes. Nunca dice:
 * - acotaciones ni encabezados;
 * - una frase mía, aunque la diga a la vez que otros;
 * - una frase sin personaje asignado, porque podría ser mía;
 * - nada, si todavía no he elegido personaje.
 *
 * De cada línea se lee solo `texto`. `acotacion`, `ritmo` y `pausa`
 * no se pronuncian.
 */
export function lineasQueDiceLaApp<L extends Linea>(
  lineas: readonly L[],
  miPersonajeId: string | null,
): L[] {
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
