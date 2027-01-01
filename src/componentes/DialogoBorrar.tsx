import { borrarSeparata } from '../datos/separatas'
import type { Separata } from '../datos/tipos'
import { usarAccion } from '../lib/usarAccion'
import { Dialogo } from './Dialogo'

interface Props {
  separata: Pick<Separata, 'id' | 'titulo' | 'ruta_archivo'>
  alCancelar: () => void
  alBorrar: () => void
}

export function DialogoBorrar({ separata, alCancelar, alBorrar }: Props) {
  const { ocupado, error, ejecutar } = usarAccion()

  async function borrar() {
    if (await ejecutar(() => borrarSeparata(separata), 'No se ha podido borrar.')) alBorrar()
  }

  return (
    <Dialogo titulo={`¿Borrar «${separata.titulo}»?`} ocupado={ocupado} alCerrar={alCancelar}>
      <p>
        {separata.ruta_archivo ? 'Se borran la separata y su PDF.' : 'Se borra la separata.'} No se
        puede deshacer.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="button" className="boton" onClick={alCancelar} disabled={ocupado}>
          Cancelar
        </button>
        <button type="button" className="boton principal" onClick={borrar} disabled={ocupado}>
          {ocupado ? 'Borrando…' : 'Borrar'}
        </button>
      </div>
    </Dialogo>
  )
}
