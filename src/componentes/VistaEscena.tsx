import { useState } from 'react'
import { moverLinea } from '../datos/escena'
import type { Escena, Linea } from '../datos/tipos'
import { esMia } from '../lib/replicas'
import { usarAccion } from '../lib/usarAccion'
import { EditorLinea } from './EditorLinea'

interface Props {
  separataId: string
  escena: Escena
  miPersonajeId: string | null
  recargar: () => Promise<void>
}

type Edicion = { linea: Linea } | { despuesDe: string | null }

export function VistaEscena({ separataId, escena, miPersonajeId, recargar }: Props) {
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const { ocupado, error, ejecutar } = usarAccion()
  const nombres = new Map(escena.personajes.map((p) => [p.id, p.nombre]))
  const quien = (l: Linea) =>
    escena.personajes
      .filter((p) => l.personajes.includes(p.id))
      .map((p) => nombres.get(p.id))
      .join(' y ') || 'Sin asignar'

  const mover = (l: Linea, subir: boolean) =>
    void ejecutar(async () => {
      await moverLinea(l.id, subir)
      await recargar()
    }, 'No se ha podido mover.')

  return (
    <section>
      <div className="cabecera">
        <h2>Escena</h2>
        <button
          type="button"
          className="enlace"
          aria-pressed={corrigiendo}
          onClick={() => setCorrigiendo(!corrigiendo)}
        >
          {corrigiendo ? 'Terminar' : 'Corregir'}
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {corrigiendo && (
        <button type="button" className="boton" onClick={() => setEdicion({ despuesDe: null })}>
          Añadir al principio
        </button>
      )}
      <ol className="guion">
        {escena.lineas.map((l, i) => (
          <li key={l.id} className={`linea ${l.tipo}${esMia(l, miPersonajeId) ? ' mia' : ''}`}>
            {l.tipo === 'dialogo' && (
              <p className="quien">
                {quien(l)}
                {l.acotacion && <span className="indicacion"> {l.acotacion}</span>}
              </p>
            )}
            <p className="texto">{l.texto}</p>
            {corrigiendo && (
              <div className="herramientas">
                <button type="button" className="enlace" onClick={() => setEdicion({ linea: l })}>
                  Editar
                </button>
                <button
                  type="button"
                  className="enlace"
                  disabled={ocupado || i === 0}
                  onClick={() => mover(l, true)}
                >
                  Subir
                </button>
                <button
                  type="button"
                  className="enlace"
                  disabled={ocupado || i === escena.lineas.length - 1}
                  onClick={() => mover(l, false)}
                >
                  Bajar
                </button>
                <button
                  type="button"
                  className="enlace"
                  aria-label="Añadir debajo"
                  onClick={() => setEdicion({ despuesDe: l.id })}
                >
                  Añadir
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>
      {edicion && (
        <EditorLinea
          separataId={separataId}
          personajes={escena.personajes}
          donde={edicion}
          alCerrar={() => setEdicion(null)}
          alGuardar={recargar}
        />
      )}
    </section>
  )
}
