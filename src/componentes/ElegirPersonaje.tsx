import { elegirPersonaje } from '../datos/escena'
import type { Escena, Separata } from '../datos/tipos'
import { contarReplicas } from '../lib/replicas'
import { usarAccion } from '../lib/usarAccion'

interface Props {
  separata: Separata
  escena: Escena
  recargar: () => Promise<void>
}

export function ElegirPersonaje({ separata, escena, recargar }: Props) {
  const { ocupado, error, ejecutar } = usarAccion()
  const yo = escena.personajes.find((p) => p.id === separata.mi_personaje_id)
  const elegir = (id: string | null) =>
    void ejecutar(async () => {
      await elegirPersonaje(separata.id, id)
      await recargar()
    }, 'No se ha podido elegir.')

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
