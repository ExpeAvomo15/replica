import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { DialogoBorrar } from '../componentes/DialogoBorrar'
import { EtiquetaEstado } from '../componentes/Estado'
import { obtenerSeparata } from '../datos/separatas'
import type { Separata } from '../datos/tipos'
import { explicarError } from '../lib/errores'
import { describirPlazo, estaVencida, fechaCorta, hoyLocal } from '../lib/fechas'
import { usarUrlPdf } from '../lib/usarUrlPdf'

const ES_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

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

  const cargar = useCallback(async () => {
    setError('')
    try {
      setSeparata(ES_UUID.test(id) ? await obtenerSeparata(id) : null)
    } catch (e) {
      setError(explicarError(e, 'No se ha podido abrir la separata.'))
    }
  }, [id])

  useEffect(() => void cargar(), [cargar])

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
            {separata.mensaje_error && <p className="error">{separata.mensaje_error}</p>}
          </header>

          <section>
            <h2>Original</h2>
            {separata.ruta_archivo ? (
              <EnlacePdf ruta={separata.ruta_archivo} />
            ) : (
              <p className="escena">{separata.texto_original}</p>
            )}
          </section>

          <section>
            <h2>Personajes</h2>
            <p className="hueco">Todavía no se han detectado los personajes de esta escena.</p>
          </section>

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
