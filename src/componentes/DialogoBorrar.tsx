import { useEffect, useRef, useState } from 'react'
import { borrarSeparata } from '../datos/separatas'
import type { Separata } from '../datos/tipos'
import { explicarError } from '../lib/errores'

interface Props {
  separata: Pick<Separata, 'id' | 'titulo' | 'ruta_archivo'>
  alCancelar: () => void
  alBorrar: () => void
}

export function DialogoBorrar({ separata, alCancelar, alBorrar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [borrando, setBorrando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const d = dialogo.current
    d?.showModal()
    return () => d?.close()
  }, [])

  async function borrar() {
    setBorrando(true)
    setError('')
    try {
      await borrarSeparata(separata)
      alBorrar()
    } catch (e) {
      setError(explicarError(e, 'No se ha podido borrar.'))
      setBorrando(false)
    }
  }

  return (
    <dialog
      ref={dialogo}
      aria-labelledby="titulo-borrar"
      onCancel={(e) => {
        e.preventDefault()
        if (!borrando) alCancelar()
      }}
    >
      <h2 id="titulo-borrar">¿Borrar «{separata.titulo}»?</h2>
      <p>
        {separata.ruta_archivo ? 'Se borran la separata y su PDF.' : 'Se borra la separata.'} No se
        puede deshacer.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="button" className="boton" onClick={alCancelar} disabled={borrando}>
          Cancelar
        </button>
        <button type="button" className="boton principal" onClick={borrar} disabled={borrando}>
          {borrando ? 'Borrando…' : 'Borrar'}
        </button>
      </div>
    </dialog>
  )
}
