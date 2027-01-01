import { useCallback, useEffect, useRef, useState } from 'react'
import { Dialogo } from '../componentes/Dialogo'
import { ElegirPersonaje } from '../componentes/ElegirPersonaje'
import { Guion } from '../componentes/Guion'
import { NuevaSeparata } from '../componentes/NuevaSeparata'
import { Progreso } from '../componentes/Progreso'
import { Reparto } from '../componentes/Reparto'
import { liberarAtascados, obtenerEscena, pedirAnalisis } from '../datos/escena'
import { borrarSeparata, limpiarPendientes, obtenerActual } from '../datos/separatas'
import type { Escena, Separata } from '../datos/tipos'
import { supabase } from '../lib/cliente'
import { explicarError } from '../lib/errores'
import { usarAccion } from '../lib/usarAccion'

const CONSULTA_MS = 3000

/** La única página: subir, elegir personaje y ensayar. */
export function Principal({ userId }: { userId: string }) {
  const [separata, setSeparata] = useState<Separata | null | undefined>(undefined)
  const [escena, setEscena] = useState<Escena | null>(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [borrando, setBorrando] = useState(false)
  const preparacion = usarAccion()
  const borrado = usarAccion()
  /** Solo se relanza solo un análisis que se ha visto empezar aquí. */
  const siguiendo = useRef(false)

  const recargar = useCallback(async () => {
    const actual = await obtenerActual()
    setEscena(actual?.estado === 'lista' ? await obtenerEscena(actual.id) : null)
    setSeparata(actual)
  }, [])

  const cargar = useCallback(async () => {
    setErrorCarga('')
    try {
      await liberarAtascados()
      await recargar()
    } catch (e) {
      setErrorCarga(explicarError(e, 'No se ha podido cargar la escena.'))
    }
  }, [recargar])

  useEffect(() => {
    void cargar()
    void limpiarPendientes(userId)
  }, [cargar, userId])

  const procesando = separata?.estado === 'procesando'
  useEffect(() => {
    if (!procesando) return
    siguiendo.current = true
    let consultando = false
    const reloj = setInterval(() => {
      if (consultando) return
      consultando = true
      // Sin conexión se vuelve a probar en la siguiente vuelta.
      liberarAtascados()
        .then(recargar)
        .catch(() => {})
        .finally(() => {
          consultando = false
        })
    }, CONSULTA_MS)
    return () => clearInterval(reloj)
  }, [procesando, recargar])

  // El segundo y último intento, cuando no cupo en la primera llamada.
  const relanzar = separata?.estado === 'error' && separata.analisis_reintentar ? separata.id : null
  useEffect(() => {
    if (!relanzar || !siguiendo.current) return
    siguiendo.current = false
    pedirAnalisis(relanzar, true)
      .then(recargar)
      .catch(() => {}) // se queda el error del primer intento, con su botón
  }, [relanzar, recargar])

  async function preparar(id: string) {
    await preparacion.ejecutar(() => pedirAnalisis(id), 'No se ha podido preparar la escena.')
    await cargar()
  }

  async function borrar() {
    if (!separata) return
    const bien = await borrado.ejecutar(async () => {
      await borrarSeparata(separata)
      await recargar()
    }, 'No se ha podido borrar.')
    if (bien) {
      siguiendo.current = false
      preparacion.setError('')
      setBorrando(false)
    }
  }

  const ocupado = procesando || preparacion.ocupado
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
      {separata === undefined && !errorCarga && <p className="aviso" role="status">Cargando…</p>}
      {separata === null && !preparacion.ocupado && (
        <NuevaSeparata userId={userId} alGuardar={preparar} />
      )}

      {ocupado && <Progreso desde={separata?.analisis_iniciado_en ?? null} />}
      {separata && !ocupado && separata.estado !== 'lista' && (
        <section>
          <h1>Tu escena</h1>
          {(preparacion.error || separata.mensaje_error) && (
            <p className="error" role="alert">{preparacion.error || separata.mensaje_error}</p>
          )}
          <button
            type="button"
            className="boton principal"
            onClick={() => void preparar(separata.id)}
          >
            {separata.estado === 'error' ? 'Reintentar' : 'Preparar escena'}
          </button>
        </section>
      )}

      {separata && !ocupado && escena && (
        <>
          <ElegirPersonaje separata={separata} escena={escena} recargar={recargar} />
          {separata.mi_personaje_id && (
            <>
              <Reparto
                key={separata.mi_personaje_id}
                separata={separata}
                escena={escena}
                recargar={recargar}
              />
              <Guion separata={separata} escena={escena} recargar={recargar} />
            </>
          )}
        </>
      )}

      <footer className="pie">
        {separata && !preparacion.ocupado && (
          <button type="button" className="enlace" onClick={() => setBorrando(true)}>
            Nueva separata
          </button>
        )}
        <button
          type="button"
          className="enlace"
          onClick={() => void supabase.auth.signOut({ scope: 'local' })}
        >
          Salir
        </button>
      </footer>

      {borrando && (
        <Dialogo
          titulo="¿Empezar con otra separata?"
          ocupado={borrado.ocupado}
          alCerrar={() => setBorrando(false)}
        >
          <p>Se borran la escena actual, su PDF y sus audios. No se puede deshacer.</p>
          {borrado.error && <p className="error" role="alert">{borrado.error}</p>}
          <div className="acciones">
            <button
              type="button"
              className="boton"
              disabled={borrado.ocupado}
              onClick={() => setBorrando(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="boton principal"
              disabled={borrado.ocupado}
              onClick={() => void borrar()}
            >
              {borrado.ocupado ? 'Borrando…' : 'Borrar'}
            </button>
          </div>
        </Dialogo>
      )}
    </main>
  )
}
