import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Analisis } from '../componentes/Analisis'
import { DialogoBorrar } from '../componentes/DialogoBorrar'
import { ElegirPersonaje } from '../componentes/ElegirPersonaje'
import { EtiquetaEstado } from '../componentes/Estado'
import { VistaEscena } from '../componentes/VistaEscena'
import { liberarAtascados, obtenerEscena, pedirAnalisis } from '../datos/escena'
import { obtenerSeparata } from '../datos/separatas'
import type { Escena, Separata } from '../datos/tipos'
import { explicarError } from '../lib/errores'
import { describirPlazo, estaVencida, fechaCorta, hoyLocal } from '../lib/fechas'
import { usarUrlPdf } from '../lib/usarUrlPdf'

const ES_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const CONSULTA_MS = 3000

export function Detalle() {
  const { id = '' } = useParams()
  return <DetalleDe key={id} id={id} />
}

function DetalleDe({ id }: { id: string }) {
  const navegar = useNavigate()
  const [separata, setSeparata] = useState<Separata | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [borrando, setBorrando] = useState(false)
  const hoy = hoyLocal()

  const [escena, setEscena] = useState<Escena | null>(null)
  /** Solo se relanza solo un análisis que se ha visto empezar aquí. */
  const siguiendo = useRef(false)

  const recargar = useCallback(async () => {
    if (!ES_UUID.test(id)) return setSeparata(null)
    const [nueva, nuevaEscena] = await Promise.all([obtenerSeparata(id), obtenerEscena(id)])
    setSeparata(nueva)
    setEscena(nuevaEscena)
  }, [id])

  const cargar = useCallback(async () => {
    setError('')
    try {
      await liberarAtascados()
      await recargar()
    } catch (e) {
      setError(explicarError(e, 'No se ha podido abrir la separata.'))
    }
  }, [recargar])

  useEffect(() => void cargar(), [cargar])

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
  const relanzar = separata?.estado === 'error' && separata.analisis_reintentar
  useEffect(() => {
    if (!relanzar || !siguiendo.current) return
    siguiendo.current = false
    pedirAnalisis(id, true)
      .then(recargar)
      .catch(() => {}) // se queda el error del primer intento, con su botón
  }, [relanzar, id, recargar])

  const hayEscena = escena !== null && escena.lineas.length > 0

  return (
    <main className="pantalla">
      <nav>
        <Link className="enlace" to="/">← Mis separatas</Link>
      </nav>

      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          <button type="button" className="boton" onClick={() => void cargar()}>
            Reintentar
          </button>
        </div>
      )}
      {separata === undefined && !error && <p className="aviso" role="status">Cargando…</p>}
      {separata === null && <h1>Esta separata no existe</h1>}

      {separata && (
        <>
          <header className="cabecera-detalle">
            <h1>{separata.titulo}</h1>
            {separata.proyecto && <p className="proyecto">{separata.proyecto}</p>}
            <p className={separata.fecha_limite ? 'plazo' : 'plazo sin-fecha'}>
              {describirPlazo(separata.fecha_limite, hoy)}
              {separata.fecha_limite && (
                <span className="fecha"> · {fechaCorta(separata.fecha_limite)}</span>
              )}
            </p>
            <p className="pie-ficha">
              {estaVencida(separata.fecha_limite, hoy) && <span className="etiqueta">Vencida</span>}
              <EtiquetaEstado estado={separata.estado} />
            </p>
          </header>

          <Analisis separata={separata} hayEscena={hayEscena} recargar={recargar} />

          <section>
            <h2>Original</h2>
            {separata.ruta_archivo ? (
              <EnlacePdf ruta={separata.ruta_archivo} />
            ) : hayEscena ? (
              <details>
                <summary>Ver el texto pegado</summary>
                <p className="escena">{separata.texto_original}</p>
              </details>
            ) : (
              <p className="escena">{separata.texto_original}</p>
            )}
          </section>

          {hayEscena && !procesando && (
            <>
              {separata.resumen && (
                <section>
                  <h2>Situación</h2>
                  <p>{separata.resumen}</p>
                </section>
              )}
              <ElegirPersonaje
                separataId={id}
                escena={escena}
                miPersonajeId={separata.mi_personaje_id}
                recargar={recargar}
              />
              <VistaEscena
                separataId={id}
                escena={escena}
                miPersonajeId={separata.mi_personaje_id}
                recargar={recargar}
              />
            </>
          )}

          <button type="button" className="boton" onClick={() => setBorrando(true)}>
            Borrar separata
          </button>

          {borrando && (
            <DialogoBorrar
              separata={separata}
              alCancelar={() => setBorrando(false)}
              alBorrar={() => navegar('/', { replace: true })}
            />
          )}
        </>
      )}
    </main>
  )
}

function EnlacePdf({ ruta }: { ruta: string }) {
  const { href, alTocar, error } = usarUrlPdf(ruta)
  return (
    <>
      <a
        className="boton principal"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={alTocar}
      >
        Abrir PDF
      </a>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
