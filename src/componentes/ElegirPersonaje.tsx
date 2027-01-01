import { useState } from 'react'
import { elegirPersonaje } from '../datos/escena'
import type { Escena, Personaje } from '../datos/tipos'
import { contarReplicas } from '../lib/replicas'
import { usarAccion } from '../lib/usarAccion'
import { EditorPersonaje } from './EditorPersonaje'

interface Props {
  separataId: string
  escena: Escena
  miPersonajeId: string | null
  recargar: () => Promise<void>
}

const rasgosCortos = (p: Personaje) =>
  [p.sexo === 'sin determinar' ? null : p.sexo, p.edad, p.acento && `acento ${p.acento}`]
    .filter(Boolean)
    .join(' · ')

export function ElegirPersonaje({ separataId, escena, miPersonajeId, recargar }: Props) {
  const [editando, setEditando] = useState<Personaje | null>(null)
  const { ocupado, error, ejecutar } = usarAccion()

  return (
    <section>
      <h2>¿Quién eres tú?</h2>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="tarjetas">
        {escena.personajes.map((p) => {
          const mio = p.id === miPersonajeId
          const replicas = contarReplicas(escena.lineas, p.id)
          return (
            <li key={p.id} className={mio ? 'tarjeta mia' : 'tarjeta'}>
              <button
                type="button"
                className="elegir"
                aria-pressed={mio}
                disabled={ocupado}
                onClick={() =>
                  void ejecutar(async () => {
                    await elegirPersonaje(separataId, p.id)
                    await recargar()
                  }, 'No se ha podido elegir.')
                }
              >
                <span className="titulo">{p.nombre}</span>
                {mio && <strong className="soy">Eres tú</strong>}
                <span>{replicas === 1 ? '1 réplica' : `${replicas} réplicas`}</span>
                {rasgosCortos(p) && <span className="tenue">{rasgosCortos(p)}</span>}
                {p.caracter && <span className="tenue">{p.caracter}</span>}
                {p.relacion && <span className="tenue">{p.relacion}</span>}
              </button>
              <button
                type="button"
                className="enlace"
                aria-label={`Editar a ${p.nombre}`}
                onClick={() => setEditando(p)}
              >
                Editar
              </button>
            </li>
          )
        })}
      </ul>
      {editando && (
        <EditorPersonaje
          personaje={editando}
          otros={escena.personajes.filter((p) => p.id !== editando.id)}
          alCerrar={() => setEditando(null)}
          alGuardar={recargar}
        />
      )}
    </section>
  )
}
