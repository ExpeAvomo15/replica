import type { Escena, Grabaciones, Pausa } from '../datos/tipos'
import { ErrorVisible } from '../lib/errores'
import { estadoDeFrase } from '../lib/grabaciones'
import { lineasQueDiceLaApp, sePronuncia } from '../lib/replicas'
import type { Turno } from './motor'

const PAUSAS_MS: Record<Pausa, number> = { ninguna: 0, corta: 400, larga: 1000 }

/** Toda la escena. Lo que no dice la app según la regla clave, me toca a mí. */
export function prepararTurnos(escena: Escena, grabaciones: Grabaciones): Turno[] {
  const dichas = new Set(lineasQueDiceLaApp(escena.lineas, escena.miPersonajeId).map((l) => l.id))
  return escena.lineas
    .filter((l) => l.tipo === 'dialogo')
    .map((l) => {
      const turno = { lineaId: l.id, texto: l.texto }
      if (!dichas.has(l.id)) return { ...turno, app: null }
      const pausaMs = PAUSAS_MS[l.pausa]
      if (!sePronuncia(l.texto)) return { ...turno, app: { audio: null, pausaMs } }
      const grabacion = grabaciones.get(l.id)
      if (!grabacion || estadoDeFrase(l, grabaciones) !== 'grabada') {
        throw new ErrorVisible('Falta alguna frase por grabar.')
      }
      return { ...turno, app: { audio: grabacion.audio, pausaMs } }
    })
}
