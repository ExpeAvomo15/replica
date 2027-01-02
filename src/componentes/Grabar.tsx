import { useEffect, useRef, useState } from 'react'
import type { Escena, Grabacion, Grabaciones } from '../datos/tipos'
import type { Altavoz } from '../ensayo/altavoz'
import { Micro } from '../ensayo/micro'
import type { Toma } from '../ensayo/micro'
import { usarPantallaEncendida } from '../ensayo/pantallaEncendida'
import { prepararAudio } from '../ensayo/recorte'
import { explicarError } from '../lib/errores'
import { estadoDeFrase } from '../lib/grabaciones'
import type { Papel } from '../lib/grabaciones'
import { quienDice } from './Guion'

type Fase = 'quieta' | 'abriendo' | 'grabando' | 'guardando' | 'sonando'

interface Props {
  escena: Escena
  papel: Papel
  inicio: number
  grabaciones: Grabaciones
  altavoz: Altavoz
  alGrabar: (grabacion: Grabacion) => Promise<void>
  alFinalizar: () => Promise<void>
  alCerrar: () => void
}

/** Graba las frases de un personaje, una a una. Cada toma se guarda al pararla. */
export function Grabar(props: Props) {
  const { escena, papel, inicio, grabaciones, altavoz, alGrabar, alFinalizar, alCerrar } = props
  const [indice, setIndice] = useState(inicio)
  const [fase, setFase] = useState<Fase>('quieta')
  const [aviso, setAviso] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const micro = useRef<Micro | null>(null)
  const toma = useRef<Toma | null>(null)
  /** Cada orden nueva, o cerrar, deja sin efecto lo que estuviera a medias. */
  const orden = useRef(0)
  usarPantallaEncendida()

  const linea = papel.lineas[indice]!
  const estado = estadoDeFrase(linea, grabaciones)
  const dialogos = escena.lineas.filter((l) => l.tipo === 'dialogo')
  const anterior = dialogos[dialogos.findIndex((l) => l.id === linea.id) - 1]
  const esUltima = indice === papel.lineas.length - 1
  const libre = fase === 'quieta' || fase === 'sonando'

  useEffect(() => {
    const d = ref.current
    d?.showModal()
    // En segundo plano el móvil corta el micro: esa toma no valdría.
    const ocultar = () => {
      if (!document.hidden || !toma.current) return
      orden.current++
      toma.current.cancelar()
      toma.current = null
      setFase('quieta')
      setAviso('La grabación se ha interrumpido. Repite la frase.')
    }
    document.addEventListener('visibilitychange', ocultar)
    return () => {
      document.removeEventListener('visibilitychange', ocultar)
      orden.current++
      toma.current?.cancelar()
      toma.current = null
      micro.current?.cerrar()
      micro.current = null
      altavoz.detener()
      d?.close()
    }
  }, [altavoz])

  async function grabar() {
    const mia = ++orden.current
    setAviso('')
    setFase('abriendo')
    altavoz.detener()
    altavoz.desbloquear() // dentro del toque: el iPhone lo exige
    try {
      if (!micro.current?.vivo) {
        micro.current?.cerrar()
        micro.current = null
        const abierto = await Micro.abrir(altavoz.contexto)
        if (mia !== orden.current) return abierto?.cerrar()
        micro.current = abierto
      }
      if (!micro.current) {
        setFase('quieta')
        return setAviso('No puedo usar el micro. Da permiso en el navegador y vuelve a tocar.')
      }
      const nueva = await micro.current.grabar()
      if (mia !== orden.current) return nueva.cancelar()
      toma.current = nueva
      setFase('grabando')
    } catch {
      if (mia !== orden.current) return
      setFase('quieta')
      setAviso('No se ha podido grabar. Vuelve a intentarlo.')
    }
  }

  async function parar() {
    const actual = toma.current
    if (!actual) return
    toma.current = null
    const mia = ++orden.current
    setFase('guardando')
    try {
      const { muestras, frecuencia } = await altavoz.decodificar(await actual.parar())
      const audio = prepararAudio(muestras, frecuencia)
      await alGrabar({ lineaId: linea.id, texto: linea.texto, audio })
    } catch (e) {
      if (mia === orden.current) setAviso(explicarError(e, 'No se ha podido guardar. Repite la frase.'))
    }
    if (mia === orden.current) setFase('quieta')
  }

  async function escuchar() {
    const grabacion = grabaciones.get(linea.id)
    if (!grabacion) return
    const mia = ++orden.current
    setAviso('')
    setFase('sonando')
    altavoz.desbloquear()
    try {
      await altavoz.reproducir(grabacion.audio)
    } catch {
      if (mia === orden.current) setAviso('No ha podido sonar. Toca otra vez.')
    }
    if (mia === orden.current) setFase('quieta')
  }

  function siguiente() {
    orden.current++
    altavoz.detener()
    setAviso('')
    setFase('quieta')
    setIndice(indice + 1)
  }

  async function finalizar() {
    altavoz.detener()
    setFase('guardando')
    try {
      await alFinalizar()
    } catch (e) {
      setFase('quieta')
      setAviso(explicarError(e, 'No se ha podido guardar.'))
    }
  }

  return (
    <dialog
      ref={ref}
      className="ensayo"
      aria-label={`Grabar a ${papel.personaje.nombre}`}
      onCancel={(e) => {
        e.preventDefault()
        if (libre) alCerrar()
      }}
    >
      <header className="cabecera">
        <p>
          <strong>{papel.personaje.nombre}</strong>{' '}
          <span className="tenue">{indice + 1} de {papel.lineas.length}</span>
        </p>
        <button type="button" className="enlace" disabled={!libre} onClick={alCerrar}>
          Salir
        </button>
      </header>

      <div className="frases" key={linea.id}>
        {anterior && (
          <div className="siguiente">
            <p className="quien">{quienDice(escena, anterior)}</p>
            <p>{anterior.texto}</p>
          </div>
        )}
        <div className={fase === 'grabando' ? 'actual mia' : 'actual'}>
          <p className="quien">
            {quienDice(escena, linea)}
            {linea.acotacion && <span className="indicacion"> {linea.acotacion}</span>}
          </p>
          <p className="texto">{linea.texto}</p>
        </div>
      </div>

      <div className="mandos">
        {aviso && <p className="error" role="alert">{aviso}</p>}
        <p className="aviso" role="status">
          {fase === 'grabando'
            ? 'Grabando: di la frase'
            : estado === 'volver a grabar'
              ? 'Has cambiado el texto: vuelve a grabarla'
              : estado === 'grabada'
                ? 'Grabada'
                : 'Sin grabar'}
        </p>
        {fase === 'grabando' ? (
          <button type="button" className="boton principal sigue" onClick={() => void parar()}>
            Parar
          </button>
        ) : estado === 'grabada' ? (
          <>
            <div className="acciones">
              <button type="button" className="boton" disabled={!libre} onClick={() => void escuchar()}>
                Escuchar
              </button>
              <button type="button" className="boton" disabled={!libre} onClick={() => void grabar()}>
                Repetir
              </button>
            </div>
            <button
              type="button"
              className="boton principal sigue"
              disabled={!libre}
              onClick={() => (esUltima ? void finalizar() : siguiente())}
            >
              {esUltima ? 'Finalizar y guardar personaje' : 'Siguiente'}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="boton principal sigue"
            disabled={!libre}
            onClick={() => void grabar()}
          >
            {libre ? 'Grabar' : 'Un momento…'}
          </button>
        )}
      </div>
    </dialog>
  )
}
