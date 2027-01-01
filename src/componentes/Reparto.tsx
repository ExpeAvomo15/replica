import { useEffect, useState } from 'react'
import { guardarSexo } from '../datos/escena'
import type { Escena, Personaje, Separata } from '../datos/tipos'
import { Locutor } from '../ensayo/locutor'
import { Micro } from '../ensayo/micro'
import type { Turno } from '../ensayo/motor'
import { dichoDe, prepararTurnos } from '../ensayo/turnos'
import {
  describir, dondeSuena, guardarElecciones, leerElecciones, repartirVoces, vigilarVoces,
} from '../ensayo/voces'
import type { Elecciones, Voz } from '../ensayo/voces'
import { lineasQueDiceLaApp } from '../lib/replicas'
import { usarAccion } from '../lib/usarAccion'
import { Dialogo } from './Dialogo'
import { Ensayo } from './Ensayo'

const sinGenero = (p: Personaje) => p.sexo !== 'mujer' && p.sexo !== 'hombre'

interface Props {
  separata: Separata
  escena: Escena
  recargar: () => Promise<void>
}

export function Reparto({ separata, escena, recargar }: Props) {
  const miId = separata.mi_personaje_id
  const suyas = lineasQueDiceLaApp(escena.lineas, miId)
  const hablan = new Set(suyas.flatMap((l) => l.personajes))
  const papeles = escena.personajes.filter((p) => hablan.has(p.id))
  const dudosos = papeles.filter(sinGenero)

  /** null: todavía no han llegado. */
  const [voces, setVoces] = useState<Voz[] | null>(null)
  const [elecciones, setElecciones] = useState(leerElecciones)
  const [cambiando, setCambiando] = useState<Personaje | null>(null)
  const [sonando, setSonando] = useState<string | null>(null)
  const [ensayo, setEnsayo] = useState<{ turnos: Turno[]; micro: Micro | null } | null>(null)
  const { ocupado, error, setError, ejecutar } = usarAccion()
  const [locutor] = useState(() => new Locutor())
  useEffect(() => vigilarVoces(setVoces), [])
  useEffect(() => () => locutor.detener(), [locutor])

  const reparto = repartirVoces(papeles, voces ?? [], elecciones)
  const velocidadDe = (id: string) => elecciones[id]?.velocidad ?? 1

  function elegir(nuevas: Elecciones) {
    setElecciones(nuevas)
    guardarElecciones(nuevas, escena.personajes)
  }

  function cambiarVoz(p: Personaje, voz: Voz) {
    locutor.detener()
    // Los demás conservan la voz que ya tenían.
    const fijas = papeles.map((x) => [x.id, { ...elecciones[x.id], voz: reparto.get(x.id)?.voz.clave }])
    elegir({
      ...Object.fromEntries(fijas),
      [p.id]: { ...elecciones[p.id], voz: voz.clave, mia: true },
    })
    setCambiando(null)
  }

  function escuchar(p: Personaje) {
    locutor.detener()
    if (sonando === p.id) return
    const asignada = reparto.get(p.id)
    const linea = suyas.find((l) => l.personajes.includes(p.id) && /[\p{L}\p{N}]/u.test(l.texto))
    if (!asignada || !linea) return
    setError('')
    locutor.desbloquear() // dentro del toque: el iPhone lo exige
    setSonando(p.id)
    void locutor
      .reproducir(dichoDe(linea, asignada, velocidadDe(p.id)))
      .catch(() => setError('Esta voz no responde. Toca otra vez o cambia la voz.'))
      .finally(() => setSonando((s) => (s === p.id ? null : s)))
  }

  function empezar() {
    // Las dos cosas, dentro del toque: Safari lo exige.
    locutor.desbloquear()
    const abriendo = Micro.abrir()
    const turnos = prepararTurnos(escena, miId, reparto, velocidadDe)
    void ejecutar(async () => setEnsayo({ turnos, micro: await abriendo }), 'No se ha podido empezar.')
  }

  const sinVoces = voces?.length === 0
  return (
    <section>
      {papeles.length > 0 && <h2>Te dan la réplica</h2>}
      {dudosos.map((p) => (
        <div key={p.id} className="pregunta">
          <p>¿Qué voz tiene {p.nombre}?</p>
          <div className="acciones">
            {(['mujer', 'hombre'] as const).map((sexo) => (
              <button
                key={sexo}
                type="button"
                className="boton"
                disabled={ocupado}
                onClick={() =>
                  void ejecutar(async () => {
                    await guardarSexo(p.id, sexo)
                    await recargar()
                  }, 'No se ha podido guardar.')
                }
              >
                De {sexo}
              </button>
            ))}
          </div>
        </div>
      ))}

      {papeles.length > 0 && voces === null && (
        <p className="aviso" role="status">Buscando voces…</p>
      )}
      {papeles.length > 0 && sinVoces && (
        <p className="error" role="alert">
          Este navegador no tiene voces en español. Añade una en los ajustes de voz del
          dispositivo o abre la app en otro navegador, como Edge.
        </p>
      )}
      {dudosos.length === 0 && reparto.size > 0 && (
        <ul className="tarjetas">
          {papeles.map((p) => {
            const { voz, aviso } = reparto.get(p.id)!
            return (
              <li key={p.id} className="voz">
                <p>
                  <strong>{p.nombre}</strong>{' '}
                  <span className="tenue">{voz.nombre} · {dondeSuena(voz)}</span>
                </p>
                {aviso && <p className="aviso">{aviso}</p>}
                <div className="acciones">
                  <button
                    type="button"
                    className="boton"
                    aria-label={`${sonando === p.id ? 'Parar' : 'Escuchar'} a ${p.nombre}`}
                    disabled={ocupado}
                    onClick={() => escuchar(p)}
                  >
                    {sonando === p.id ? 'Parar' : 'Escuchar'}
                  </button>
                  <button
                    type="button"
                    className="boton"
                    aria-label={`Cambiar voz de ${p.nombre}`}
                    disabled={ocupado}
                    onClick={() => setCambiando(p)}
                  >
                    Cambiar voz
                  </button>
                </div>
                <label className="deslizador">
                  Velocidad {velocidadDe(p.id).toLocaleString('es-ES')}x
                  <input
                    type="range"
                    aria-label={`Velocidad de ${p.nombre}`}
                    min={0.7}
                    max={1.3}
                    step={0.05}
                    value={velocidadDe(p.id)}
                    onChange={(e) =>
                      elegir({
                        ...elecciones,
                        [p.id]: { ...elecciones[p.id], velocidad: Number(e.target.value) },
                      })
                    }
                  />
                </label>
              </li>
            )
          })}
        </ul>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {dudosos.length === 0 && reparto.size === papeles.length && (
        <button type="button" className="boton principal" disabled={ocupado} onClick={empezar}>
          {ocupado ? 'Un momento…' : 'Empezar'}
        </button>
      )}

      {cambiando && voces && (
        <Dialogo titulo={`Voz de ${cambiando.nombre}`} alCerrar={() => setCambiando(null)}>
          <p className="tenue">
            Las voces «en línea» mandan el texto de la frase a Microsoft o Google.
          </p>
          <ul className="voces">
            {voces.map((v) => (
              <li key={v.clave}>
                <button
                  type="button"
                  className="boton"
                  aria-pressed={reparto.get(cambiando.id)?.voz.clave === v.clave}
                  onClick={() => cambiarVoz(cambiando, v)}
                >
                  {v.nombre}
                  <span className="tenue">{describir(v)}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="boton" onClick={() => setCambiando(null)}>
            Cancelar
          </button>
        </Dialogo>
      )}
      {ensayo && (
        <Ensayo
          escena={escena}
          turnos={ensayo.turnos}
          micro={ensayo.micro}
          locutor={locutor}
          alSalir={() => {
            ensayo.micro?.cerrar()
            setEnsayo(null)
          }}
        />
      )}
    </section>
  )
}
