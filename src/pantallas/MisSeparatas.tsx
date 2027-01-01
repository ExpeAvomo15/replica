import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { DialogoBorrar } from '../componentes/DialogoBorrar'
import { EtiquetaEstado } from '../componentes/Estado'
import { liberarAtascados } from '../datos/escena'
import { limpiarPendientes, listarSeparatas } from '../datos/separatas'
import type { SeparataResumen } from '../datos/tipos'
import { supabase } from '../lib/cliente'
import { explicarError } from '../lib/errores'
import { describirPlazo, estaVencida, fechaCorta, hoyLocal, ordenarPorPlazo } from '../lib/fechas'

export function MisSeparatas({ userId }: { userId: string }) {
  const [lista, setLista] = useState<SeparataResumen[] | null>(null)
  const [error, setError] = useState('')
  const [porBorrar, setPorBorrar] = useState<SeparataResumen | null>(null)
  const hoy = hoyLocal()

  const cargar = useCallback(async () => {
    setError('')
    try {
      await liberarAtascados()
      setLista(await listarSeparatas())
    } catch (e) {
      setError(explicarError(e, 'No se han podido cargar tus separatas.'))
    }
  }, [])

  useEffect(() => {
    void cargar()
    void limpiarPendientes(userId)
  }, [cargar, userId])

  return (
    <main className="pantalla con-barra">
      <header className="cabecera">
        <h1>Mis separatas</h1>
        <button
          type="button"
          className="enlace"
          onClick={() => void supabase.auth.signOut({ scope: 'local' })}
        >
          Salir
        </button>
      </header>

      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          <button type="button" className="boton" onClick={() => void cargar()}>
            Reintentar
          </button>
        </div>
      )}
      {!lista && !error && <p className="aviso" role="status">Cargando…</p>}
      {lista?.length === 0 && (
        <div className="vacio">
          <p className="vacio-titulo">Aún no hay nada que ensayar.</p>
          <p>Sube el PDF de tu próximo casting o pega el texto de la escena.</p>
        </div>
      )}

      {lista && lista.length > 0 && (
        <ul className="lista">
          {ordenarPorPlazo(lista, hoy).map((s) => {
            const vencida = estaVencida(s.fecha_limite, hoy)
            return (
              <li key={s.id} className={vencida ? 'vencida' : undefined}>
                <Link to={`/separata/${s.id}`} className="ficha">
                  <span className={s.fecha_limite ? 'plazo' : 'plazo sin-fecha'}>
                    {describirPlazo(s.fecha_limite, hoy)}
                    {s.fecha_limite && <span className="fecha"> · {fechaCorta(s.fecha_limite)}</span>}
                  </span>
                  <span className="titulo">{s.titulo}</span>
                  {s.proyecto && <span className="proyecto">{s.proyecto}</span>}
                </Link>
                <div className="pie-ficha">
                  {vencida && <span className="etiqueta">Vencida</span>}
                  <EtiquetaEstado estado={s.estado} />
                  <button
                    type="button"
                    className="enlace"
                    aria-label={`Borrar ${s.titulo}`}
                    onClick={() => setPorBorrar(s)}
                  >
                    Borrar
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="barra">
        <Link className="boton principal" to="/nueva">
          Nueva separata
        </Link>
      </div>

      {porBorrar && (
        <DialogoBorrar
          separata={porBorrar}
          alCancelar={() => setPorBorrar(null)}
          alBorrar={() => {
            setLista((l) => l?.filter((s) => s.id !== porBorrar.id) ?? null)
            setPorBorrar(null)
          }}
        />
      )}
    </main>
  )
}
