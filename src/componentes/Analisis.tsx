import { useEffect, useState } from 'react'
import { pedirAnalisis } from '../datos/escena'
import type { Separata } from '../datos/tipos'
import { usarAccion } from '../lib/usarAccion'
import { Dialogo } from './Dialogo'

interface Props {
  separata: Separata
  hayEscena: boolean
  recargar: () => Promise<void>
}

export function Analisis({ separata, hayEscena, recargar }: Props) {
  const [confirmando, setConfirmando] = useState(false)
  const { ocupado, error, ejecutar } = usarAccion()

  async function analizar() {
    setConfirmando(false)
    await ejecutar(() => pedirAnalisis(separata.id), 'No se ha podido empezar el análisis.')
    await recargar()
  }

  if (ocupado || separata.estado === 'procesando') {
    return <Progreso desde={separata.analisis_iniciado_en} />
  }

  const aviso = error || (separata.estado === 'error' ? separata.mensaje_error : '')
  return (
    <section>
      {aviso && (
        <div className="error" role="alert">
          <p>{aviso}</p>
          {hayEscena && <p>La escena de abajo es la del análisis anterior.</p>}
        </div>
      )}
      {hayEscena ? (
        <button type="button" className="boton" onClick={() => setConfirmando(true)}>
          Volver a analizar
        </button>
      ) : (
        <>
          {!aviso && <p className="aviso">Claude leerá la separata y sacará personajes y réplicas.</p>}
          <button type="button" className="boton principal" onClick={() => void analizar()}>
            {aviso ? 'Reintentar' : 'Analizar'}
          </button>
        </>
      )}
      {confirmando && (
        <Dialogo titulo="¿Volver a analizar?" alCerrar={() => setConfirmando(false)}>
          <p>
            Cuando termine, se borran tus correcciones de personajes y frases. El análisis vuelve a
            gastar saldo.
          </p>
          <div className="acciones">
            <button type="button" className="boton" onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
            <button type="button" className="boton principal" onClick={() => void analizar()}>
              Analizar
            </button>
          </div>
        </Dialogo>
      )}
    </section>
  )
}

function Progreso({ desde }: { desde: string | null }) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(reloj)
  }, [])
  const segundos = desde ? Math.max(0, Math.round((ahora - Date.parse(desde)) / 1000)) : 0
  return (
    <section className="progreso">
      <p role="status">Claude está leyendo la separata…</p>
      <div className="barra-progreso" aria-hidden="true" />
      <p className="aviso">
        {segundos} s. Puede tardar hasta dos minutos y medio. Puedes salir: seguirá solo.
      </p>
    </section>
  )
}
