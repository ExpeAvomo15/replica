import type { Escena, Linea, Pausa, Ritmo } from '../datos/tipos'
import { lineasQueDiceLaApp } from '../lib/replicas'
import type { Dicho } from './locutor'
import type { Turno } from './motor'
import type { Asignada } from './voces'

/** Con suavidad: se nota, pero la frase no cambia de carácter. */
const RITMOS: Record<Ritmo, number> = { lento: 0.92, normal: 1, rapido: 1.08 }
const PAUSAS_MS: Record<Pausa, number> = { ninguna: 0, corta: 400, larga: 1000 }

/** Cómo dice la app una frase. De la línea solo se pronuncia `texto`. */
export const dichoDe = (linea: Linea, { voz, tono }: Asignada, velocidad: number): Dicho => ({
  texto: linea.texto,
  voz: voz.clave,
  tono,
  velocidad: velocidad * RITMOS[linea.ritmo],
  pausaMs: PAUSAS_MS[linea.pausa],
})

/** Toda la escena. Lo que no dice la app según la regla clave, me toca a mí. */
export function prepararTurnos(
  escena: Escena,
  miPersonajeId: string | null,
  reparto: ReadonlyMap<string, Asignada>,
  velocidadDe: (personajeId: string) => number,
): Turno[] {
  const dichas = new Set(lineasQueDiceLaApp(escena.lineas, miPersonajeId).map((l) => l.id))
  return escena.lineas
    .filter((l) => l.tipo === 'dialogo')
    .map((l) => {
      // El navegador no puede decir dos voces a la vez: habla el primero.
      const quien = l.personajes.find((id) => reparto.has(id))
      const asignada = quien && reparto.get(quien)
      return {
        lineaId: l.id,
        texto: l.texto,
        app: dichas.has(l.id) && asignada ? dichoDe(l, asignada, velocidadDe(quien)) : null,
      }
    })
}
