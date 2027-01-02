import { useCallback, useEffect, useState } from 'react'
import { Dialogo } from '../componentes/Dialogo'
import { ElegirPersonaje } from '../componentes/ElegirPersonaje'
import { NuevaSeparata } from '../componentes/NuevaSeparata'
import { Replicas } from '../componentes/Replicas'
import { borrarTodo, guardarEscena, leerTodo } from '../datos/dispositivo'
import type { Escena, Grabaciones } from '../datos/tipos'
import { supabase } from '../lib/cliente'
import { explicarError } from '../lib/errores'
import { usarAccion } from '../lib/usarAccion'

const SIN_GRABACIONES: Grabaciones = new Map()

/** La única página: subir, elegir personaje, grabar las réplicas y ensayar. */
export function Principal() {
  /** undefined: aún no se sabe si quedó algo a medias. */
  const [escena, setEscena] = useState<Escena | null | undefined>(undefined)
  const [grabaciones, setGrabaciones] = useState(SIN_GRABACIONES)
  /** Había una escena sin terminar: se pregunta antes de enseñarla. */
  const [preguntar, setPreguntar] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [borrado, setBorrado] = useState(false)
  const [errorCarga, setErrorCarga] = useState('')
  const borrar = usarAccion()

  const cargar = useCallback(async () => {
    setErrorCarga('')
    try {
      const guardado = await leerTodo()
      setGrabaciones(guardado?.grabaciones ?? SIN_GRABACIONES)
      setPreguntar(guardado !== null)
      setEscena(guardado?.escena ?? null)
    } catch (e) {
      setErrorCarga(explicarError(e, 'No se puede leer lo guardado en este dispositivo.'))
    }
  }, [])
  useEffect(() => void cargar(), [cargar])

  async function cambiar(nueva: Escena) {
    await guardarEscena(nueva)
    setEscena(nueva)
  }

  async function terminar() {
    const bien = await borrar.ejecutar(borrarTodo, 'No se ha podido borrar todo.')
    if (!bien) return
    setEscena(null)
    setGrabaciones(SIN_GRABACIONES)
    setPreguntar(false)
    setConfirmando(false)
    setBorrado(true)
  }

  const errorBorrado = borrar.error && <p className="error" role="alert">{borrar.error}</p>
  return (
    <main className="pantalla">
      {errorCarga && (
        <div className="error" role="alert">
          <p>{errorCarga}</p>
          <button type="button" className="boton" onClick={() => void cargar()}>
            Reintentar
          </button>
        </div>
      )}
      {escena === undefined && !errorCarga && <p className="aviso" role="status">Cargando…</p>}

      {escena === null && (
        <>
          {borrado && <p className="titulo" role="status">Todo borrado</p>}
          <NuevaSeparata
            alPreparar={(nueva) => {
              setGrabaciones(SIN_GRABACIONES)
              setBorrado(false)
              setEscena(nueva)
            }}
          />
        </>
      )}

      {escena && preguntar && (
        <section>
          <h1>Tienes una réplica sin terminar</h1>
          {errorBorrado}
          <button
            type="button"
            className="boton principal"
            disabled={borrar.ocupado}
            onClick={() => {
              borrar.setError('')
              setPreguntar(false)
            }}
          >
            Continuar
          </button>
          <button
            type="button"
            className="boton"
            disabled={borrar.ocupado}
            onClick={() => void terminar()}
          >
            {borrar.ocupado ? 'Borrando…' : 'Borrar todo'}
          </button>
        </section>
      )}

      {escena && !preguntar && (
        <>
          <ElegirPersonaje escena={escena} cambiar={cambiar} />
          {escena.miPersonajeId && (
            <Replicas
              key={escena.miPersonajeId}
              escena={escena}
              grabaciones={grabaciones}
              cambiar={cambiar}
              alGrabar={(g) => setGrabaciones((antes) => new Map(antes).set(g.lineaId, g))}
            />
          )}
          <button type="button" className="boton" onClick={() => setConfirmando(true)}>
            Réplica terminada
          </button>
        </>
      )}

      <footer className="pie">
        <button
          type="button"
          className="enlace"
          onClick={() => void supabase.auth.signOut({ scope: 'local' })}
        >
          Salir
        </button>
      </footer>

      {confirmando && (
        <Dialogo
          titulo="¿Réplica terminada?"
          ocupado={borrar.ocupado}
          alCerrar={() => setConfirmando(false)}
        >
          <p>Se borran el guion y todas tus grabaciones. No se puede deshacer.</p>
          {errorBorrado}
          <div className="acciones">
            <button
              type="button"
              className="boton"
              disabled={borrar.ocupado}
              onClick={() => setConfirmando(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="boton principal"
              disabled={borrar.ocupado}
              onClick={() => void terminar()}
            >
              {borrar.ocupado ? 'Borrando…' : 'Borrar todo'}
            </button>
          </div>
        </Dialogo>
      )}
    </main>
  )
}
