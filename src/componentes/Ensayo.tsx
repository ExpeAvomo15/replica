import { useEffect, useRef, useState } from 'react'
import { CLAVE_ESPERA } from '../datos/dispositivo'
import type { Escena } from '../datos/tipos'
import type { Altavoz } from '../ensayo/altavoz'
import type { Micro } from '../ensayo/micro'
import { Motor } from '../ensayo/motor'
import type { Situacion, Turno } from '../ensayo/motor'
import { usarPantallaEncendida } from '../ensayo/pantallaEncendida'
import { quienDice } from './Guion'

function esperaGuardada(): number {
  const n = Number(localStorage.getItem(CLAVE_ESPERA) ?? NaN)
  return n >= 0.3 && n <= 2 ? n : 0.8
}

interface Props {
  escena: Escena
  turnos: Turno[]
  micro: Micro | null
  altavoz: Altavoz
  alSalir: () => void
}

export function Ensayo({ escena, turnos, micro, altavoz, alSalir }: Props) {
  const [situacion, setSituacion] = useState<Situacion>({ indice: 0, fase: 'app', aviso: '' })
  const [espera, setEspera] = useState(esperaGuardada)
  const esperaMs = useRef(espera * 1000)
  const [motor] = useState(
    () => new Motor(turnos, altavoz, micro, () => esperaMs.current, setSituacion),
  )
  const ref = useRef<HTMLDialogElement>(null)
  usarPantallaEncendida()

  const { indice, fase, aviso } = situacion
  const enMarcha = fase === 'app' || fase === 'yo'
  const marcha = useRef(enMarcha)
  marcha.current = enMarcha

  useEffect(() => {
    const d = ref.current
    d?.showModal()
    void motor.ir(0)
    return () => {
      motor.cerrar()
      d?.close()
    }
  }, [motor])

  useEffect(() => {
    // La barra es siempre "Sigue", aunque el foco esté en otro botón.
    const tecla = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      e.preventDefault()
      if (e.type === 'keydown' && !e.repeat && marcha.current) motor.sigue()
    }
    // En segundo plano el micro y los relojes se paran: mejor dejarlo en pausa.
    const ocultar = () => {
      if (document.hidden && marcha.current) motor.pausar()
    }
    window.addEventListener('keydown', tecla, true)
    window.addEventListener('keyup', tecla, true)
    document.addEventListener('visibilitychange', ocultar)
    return () => {
      window.removeEventListener('keydown', tecla, true)
      window.removeEventListener('keyup', tecla, true)
      document.removeEventListener('visibilitychange', ocultar)
    }
  }, [motor])

  const linea = (i: number) => escena.lineas.find((l) => l.id === turnos[i]?.lineaId)
  const actual = linea(indice)
  const siguiente = linea(indice + 1)
  const meToca = turnos[indice]?.app === null
  const sinMicro = !micro?.vivo

  return (
    <dialog
      ref={ref}
      className="ensayo"
      aria-label="Ensayo"
      onCancel={(e) => {
        e.preventDefault()
        alSalir()
      }}
    >
      <header className="cabecera">
        <p className="tenue" role="status">
          {fase === 'fin'
            ? 'Fin de la escena'
            : fase === 'pausa'
              ? 'En pausa'
              : meToca
                ? 'Te toca'
                : 'Escucha'}
        </p>
        <button type="button" className="enlace" onClick={alSalir}>Salir del ensayo</button>
      </header>

      <div className="frases" key={indice}>
        {actual && (
          <div className={meToca ? 'actual mia' : 'actual'}>
            <p className="quien">
              {quienDice(escena, actual)}
              {actual.acotacion && <span className="indicacion"> {actual.acotacion}</span>}
            </p>
            <p className="texto">{actual.texto}</p>
          </div>
        )}
        {siguiente && (
          <div className="siguiente">
            <p className="quien">{quienDice(escena, siguiente)}</p>
            <p>{siguiente.texto}</p>
          </div>
        )}
        {fase === 'fin' && <p className="titulo">Has llegado al final.</p>}
      </div>

      <div className="mandos">
        {aviso && <p className="error" role="alert">{aviso}</p>}
        {sinMicro && fase !== 'fin' && (
          <p className="aviso">Sin micro: toca «Sigue» al acabar tu frase.</p>
        )}
        {enMarcha && (
          <button type="button" className="boton principal sigue" onClick={() => motor.sigue()}>
            Sigue
          </button>
        )}
        {fase === 'pausa' && (
          <button
            type="button"
            className="boton principal sigue"
            onClick={() => {
              altavoz.desbloquear()
              motor.reanudar()
            }}
          >
            Seguir
          </button>
        )}
        {fase !== 'fin' && (
          <div className="acciones">
            <button
              type="button"
              className="boton"
              disabled={!enMarcha}
              onClick={() => motor.pausar()}
            >
              Pausa
            </button>
            <button type="button" className="boton" onClick={() => motor.repetir()}>
              Repetir desde aquí
            </button>
          </div>
        )}
        <button
          type="button"
          className={fase === 'fin' ? 'boton principal' : 'boton'}
          onClick={() => void motor.ir(0)}
        >
          Empezar de nuevo
        </button>
        <label className="deslizador">
          Espera tras mi frase: {espera.toLocaleString('es-ES')} s
          <input
            type="range"
            aria-label="Espera tras mi frase"
            min={0.3}
            max={2}
            step={0.1}
            value={espera}
            onChange={(e) => {
              const valor = Number(e.target.value)
              setEspera(valor)
              esperaMs.current = valor * 1000
              localStorage.setItem(CLAVE_ESPERA, String(valor))
            }}
          />
        </label>
      </div>
    </dialog>
  )
}
