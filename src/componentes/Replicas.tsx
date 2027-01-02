import { useEffect, useState } from 'react'
import { guardarGrabacion } from '../datos/dispositivo'
import type { Escena, Grabacion, Grabaciones, Linea } from '../datos/tipos'
import { Altavoz } from '../ensayo/altavoz'
import { Micro } from '../ensayo/micro'
import type { Turno } from '../ensayo/motor'
import { prepararTurnos } from '../ensayo/turnos'
import { dondeSeguir, estadoDeFrase, estaGuardado, papelesPorGrabar } from '../lib/grabaciones'
import type { Papel } from '../lib/grabaciones'
import { usarAccion } from '../lib/usarAccion'
import { Ensayo } from './Ensayo'
import { Grabar } from './Grabar'
import { Guion } from './Guion'

interface Props {
  escena: Escena
  grabaciones: Grabaciones
  cambiar: (nueva: Escena) => Promise<void>
  alGrabar: (grabacion: Grabacion) => void
}

/** Los personajes que grabo yo y, cuando están todos, el ensayo. */
export function Replicas({ escena, grabaciones, cambiar, alGrabar }: Props) {
  const papeles = papelesPorGrabar(escena)
  const [grabando, setGrabando] = useState<{ personajeId: string; inicio: number } | null>(null)
  const [ensayo, setEnsayo] = useState<{ turnos: Turno[]; micro: Micro | null } | null>(null)
  const { ocupado, error, ejecutar } = usarAccion()
  const [altavoz] = useState(() => new Altavoz())
  useEffect(() => () => altavoz.cerrar(), [altavoz])

  const papelActual = papeles.find((p) => p.personaje.id === grabando?.personajeId)
  const completo = papeles.every((p) => estaGuardado(p, escena, grabaciones))

  function situacion(papel: Papel): string {
    if (estaGuardado(papel, escena, grabaciones)) return 'Guardado'
    const estados = papel.lineas.map((l) => estadoDeFrase(l, grabaciones))
    const cambiadas = estados.filter((e) => e === 'volver a grabar').length
    if (cambiadas) return `Volver a grabar: ${cambiadas}`
    return `${estados.filter((e) => e === 'grabada').length} de ${estados.length}`
  }

  function repetir(linea: Linea) {
    const papel = papeles.find((p) => p.lineas.some((l) => l.id === linea.id))
    if (!papel) return
    setGrabando({
      personajeId: papel.personaje.id,
      inicio: papel.lineas.findIndex((l) => l.id === linea.id),
    })
  }

  function empezar() {
    // Las dos cosas, dentro del toque: Safari lo exige.
    altavoz.desbloquear()
    const abriendo = Micro.abrir(altavoz.contexto)
    void ejecutar(async () => {
      const micro = await abriendo
      try {
        setEnsayo({ turnos: prepararTurnos(escena, grabaciones), micro })
      } catch (e) {
        micro?.cerrar()
        throw e
      }
    }, 'No se ha podido empezar.')
  }

  return (
    <>
      <section>
        {papeles.length > 0 && <h2>Te dan la réplica</h2>}
        <ul className="tarjetas">
          {papeles.map((papel) => (
            <li key={papel.personaje.id} className="papel">
              <p>
                <strong>{papel.personaje.nombre}</strong>{' '}
                <span className="tenue">{situacion(papel)}</span>
              </p>
              <button
                type="button"
                className="boton"
                aria-label={`Grabar a ${papel.personaje.nombre}`}
                disabled={ocupado}
                onClick={() =>
                  setGrabando({
                    personajeId: papel.personaje.id,
                    inicio: dondeSeguir(papel, escena, grabaciones),
                  })
                }
              >
                Grabar
              </button>
            </li>
          ))}
        </ul>
        {error && <p className="error" role="alert">{error}</p>}
        {completo && (
          <button type="button" className="boton principal" disabled={ocupado} onClick={empezar}>
            {ocupado ? 'Un momento…' : 'Empezar'}
          </button>
        )}
      </section>
      <Guion escena={escena} grabaciones={grabaciones} cambiar={cambiar} alGrabar={repetir} />

      {grabando && papelActual && (
        <Grabar
          escena={escena}
          papel={papelActual}
          inicio={grabando.inicio}
          grabaciones={grabaciones}
          altavoz={altavoz}
          alGrabar={async (g) => {
            await guardarGrabacion(escena.id, g)
            alGrabar(g)
          }}
          alFinalizar={async () => {
            const { id } = papelActual.personaje
            await cambiar({ ...escena, guardados: [...new Set([...escena.guardados, id])] })
            setGrabando(null)
          }}
          alCerrar={() => setGrabando(null)}
        />
      )}
      {ensayo && (
        <Ensayo
          escena={escena}
          turnos={ensayo.turnos}
          micro={ensayo.micro}
          altavoz={altavoz}
          alSalir={() => {
            ensayo.micro?.cerrar()
            setEnsayo(null)
          }}
        />
      )}
    </>
  )
}
