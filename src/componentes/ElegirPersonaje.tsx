import type { Escena } from '../datos/tipos'
import { contarReplicas } from '../lib/replicas'
import { usarAccion } from '../lib/usarAccion'

interface Props {
  escena: Escena
  cambiar: (nueva: Escena) => Promise<void>
}

export function ElegirPersonaje({ escena, cambiar }: Props) {
  const { ocupado, error, ejecutar } = usarAccion()
  const yo = escena.personajes.find((p) => p.id === escena.miPersonajeId)
  const elegir = (id: string | null) =>
    void ejecutar(() => cambiar({ ...escena, miPersonajeId: id }), 'No se ha podido elegir.')

  return (
    <section>
      {yo ? (
        <div className="cabecera">
          <h1>Eres {yo.nombre}</h1>
          <button
            type="button"
            className="enlace"
            disabled={ocupado}
            aria-label="Cambiar de personaje"
            onClick={() => elegir(null)}
          >
            Cambiar
          </button>
        </div>
      ) : (
        <>
          <h1>¿Quién eres tú?</h1>
          <ul className="tarjetas">
            {escena.personajes.map((p) => {
              const replicas = contarReplicas(escena.lineas, p.id)
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="tarjeta"
                    disabled={ocupado}
                    onClick={() => elegir(p.id)}
                  >
                    <span className="titulo">{p.nombre}</span>
                    <span className="tenue">
                      {replicas === 1 ? '1 réplica' : `${replicas} réplicas`}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
