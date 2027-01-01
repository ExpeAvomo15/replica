import { useCallback, useEffect, useRef, useState } from 'react'
import type { Escena, Personaje, Separata } from '../datos/tipos'
import {
  audiosListos, cambiarVoz, generarAudio, guardarSexo, guardarVelocidad, idPieza,
  piezasNecesarias, repartirVoces, urlDeAudio,
} from '../datos/voces'
import type { Pieza } from '../datos/voces'
import { Locutor } from '../ensayo/locutor'
import { Micro } from '../ensayo/micro'
import type { Turno } from '../ensayo/motor'
import { lineasQueDiceLaApp } from '../lib/replicas'
import { explicarError } from '../lib/errores'
import { usarAccion } from '../lib/usarAccion'
import { Ensayo } from './Ensayo'

/** ElevenLabs limita cuántas voces se generan a la vez; el plan más bajo admite 2. */
const A_LA_VEZ = 2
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
  const faltanVoces = papeles.some((p) => !p.voz_id)

  const [piezas, setPiezas] = useState<Pieza[] | null>(null)
  const [listas, setListas] = useState<ReadonlySet<string>>(new Set())
  const [generando, setGenerando] = useState<{ hechas: number; total: number } | null>(null)
  const [velocidades, setVelocidades] = useState<Record<string, number>>({})
  const [sonando, setSonando] = useState<string | null>(null)
  const [ensayo, setEnsayo] = useState<{ turnos: Turno[]; micro: Micro | null } | null>(null)
  const { ocupado, error, setError, ejecutar } = usarAccion()
  const [locutor] = useState(() => new Locutor())
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
      locutor.detener()
    }
  }, [locutor])

  const velocidadDe = (p: Personaje) => velocidades[p.id] ?? p.velocidad

  // Qué audios hacen falta y cuáles hay. Cambia al corregir una frase o una voz.
  useEffect(() => {
    let vigente = true
    setPiezas(null)
    Promise.all([piezasNecesarias(separata, escena), audiosListos(separata.id)]).then(
      ([necesarias, hay]) => {
        if (!vigente) return
        setPiezas(necesarias)
        setListas(hay)
      },
      (e: unknown) => vigente && setError(explicarError(e, 'No se han podido mirar los audios.')),
    )
    return () => {
      vigente = false
    }
  }, [separata, escena])

  // Elegir voces no gasta: se hace solo en cuanto se sabe si son de mujer o de hombre.
  const repartir = useCallback(
    () =>
      ejecutar(async () => {
        await repartirVoces(separata.id)
        await recargar()
      }, 'No se han podido elegir las voces.'),
    [separata.id, recargar],
  )
  const pedido = useRef(false)
  const tocaRepartir = faltanVoces && dudosos.length === 0
  useEffect(() => {
    if (!tocaRepartir) pedido.current = false
    if (!tocaRepartir || pedido.current) return
    pedido.current = true
    void repartir()
  }, [tocaRepartir, repartir])

  const faltan = piezas?.filter((p) => !listas.has(idPieza(p))) ?? []

  async function generar(pendientes: Pieza[]) {
    const cola = [...pendientes]
    let hechas = 0
    setGenerando({ hechas, total: cola.length })
    const trabajar = async () => {
      for (let p = cola.shift(); p && montado.current; p = cola.shift()) {
        try {
          await generarAudio(separata.id, p)
        } catch (e) {
          cola.length = 0 // un fallo suele repetirse: no seguir gastando
          throw e
        }
        setListas((antes) => new Set(antes).add(idPieza(p!)))
        setGenerando({ hechas: ++hechas, total: pendientes.length })
      }
    }
    try {
      const fin = await Promise.allSettled(Array.from({ length: A_LA_VEZ }, trabajar))
      const fallo = fin.find((r) => r.status === 'rejected')
      if (fallo) throw fallo.reason
    } finally {
      setGenerando(null)
    }
  }

  function escuchar(p: Personaje) {
    if (sonando) {
      locutor.detener()
      if (sonando === p.id) return
    }
    locutor.desbloquear() // dentro del toque: Safari lo exige
    void ejecutar(async () => {
      const suya = piezas?.find((x) => x.personajeId === p.id)
      if (!suya) return
      if (!listas.has(idPieza(suya))) await generar([suya])
      const url = await urlDeAudio(suya.ruta)
      setSonando(p.id)
      void locutor
        .reproducir([{ url, velocidad: velocidadDe(p) }])
        .catch(() => setError('No se ha podido reproducir. Toca otra vez.'))
        .finally(() => setSonando((s) => (s === p.id ? null : s)))
    }, 'No se ha podido escuchar la voz.')
  }

  function ponerVelocidad(p: Personaje, velocidad: number) {
    setVelocidades({ ...velocidades, [p.id]: velocidad })
    if (sonando === p.id) locutor.cambiarVelocidad(velocidad)
  }

  function empezar() {
    if (!piezas) return
    // Las dos cosas, dentro del toque: Safari lo exige.
    const porLinea = new Map<string, Pieza[]>()
    for (const p of piezas) porLinea.set(p.lineaId, [...(porLinea.get(p.lineaId) ?? []), p])
    locutor.desbloquear(Math.max(1, ...[...porLinea.values()].map((v) => v.length)))
    const abriendo = Micro.abrir()
    void ejecutar(async () => {
      let micro: Micro | null = null
      try {
        const urls = new Map(
          await Promise.all(piezas.map(async (p) => [p.ruta, await urlDeAudio(p.ruta)] as const)),
        )
        micro = await abriendo
        const dichas = new Set(suyas.map((l) => l.id))
        const turnos = escena.lineas
          .filter((l) => l.tipo === 'dialogo')
          .map((l): Turno => ({
            lineaId: l.id,
            texto: l.texto,
            app: dichas.has(l.id)
              ? (porLinea.get(l.id) ?? []).map((p) => ({
                  url: urls.get(p.ruta)!,
                  velocidad: velocidadDe(papeles.find((x) => x.id === p.personajeId)!),
                }))
              : null,
          }))
        setEnsayo({ turnos, micro })
      } catch (e) {
        void abriendo.then((m) => m?.cerrar())
        throw e
      }
    }, 'No se han podido cargar los audios.')
  }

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

      {dudosos.length === 0 && (
        <ul className="tarjetas">
          {papeles.map((p) => (
            <li key={p.id} className="voz">
              <p>
                <strong>{p.nombre}</strong>{' '}
                <span className="tenue">{p.voz_nombre ?? 'Eligiendo voz…'}</span>
              </p>
              {p.voz_id && (
                <>
                  <div className="acciones">
                    <button
                      type="button"
                      className="boton"
                      aria-label={`${sonando === p.id ? 'Parar' : 'Escuchar'} a ${p.nombre}`}
                      disabled={ocupado || !piezas?.some((x) => x.personajeId === p.id)}
                      onClick={() => escuchar(p)}
                    >
                      {sonando === p.id ? 'Parar' : 'Escuchar'}
                    </button>
                    <button
                      type="button"
                      className="boton"
                      aria-label={`Cambiar voz de ${p.nombre}`}
                      disabled={ocupado}
                      onClick={() => {
                        locutor.detener()
                        void ejecutar(async () => {
                          await cambiarVoz(separata.id, p.id)
                          await recargar()
                        }, 'No se ha podido cambiar la voz.')
                      }}
                    >
                      Cambiar voz
                    </button>
                  </div>
                  <label className="deslizador">
                    Velocidad {velocidadDe(p).toLocaleString('es-ES')}x
                    <input
                      type="range"
                      aria-label={`Velocidad de ${p.nombre}`}
                      min={0.7}
                      max={1.3}
                      step={0.05}
                      value={velocidadDe(p)}
                      onChange={(e) => ponerVelocidad(p, Number(e.target.value))}
                      onPointerUp={() => void guardarVelocidad(p.id, velocidadDe(p)).catch(() => {})}
                      onBlur={() => void guardarVelocidad(p.id, velocidadDe(p)).catch(() => {})}
                    />
                  </label>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          {tocaRepartir && (
            <button type="button" className="boton" onClick={() => void repartir()}>
              Reintentar
            </button>
          )}
        </div>
      )}
      {generando && (
        <div className="progreso">
          <p role="status">
            Generando voces: {generando.hechas} de {generando.total}
          </p>
          <progress value={generando.hechas} max={generando.total} />
        </div>
      )}
      {!faltanVoces && dudosos.length === 0 && piezas && !generando && (
        faltan.length > 0 ? (
          <button
            type="button"
            className="boton principal"
            disabled={ocupado}
            onClick={() => void ejecutar(() => generar(faltan), 'No se han podido generar las voces.')}
          >
            Generar voces
          </button>
        ) : (
          <button type="button" className="boton principal" disabled={ocupado} onClick={empezar}>
            {ocupado ? 'Un momento…' : 'Empezar'}
          </button>
        )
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
