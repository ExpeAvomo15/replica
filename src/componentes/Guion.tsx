import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Escena, Grabaciones, Linea } from '../datos/tipos'
import { estadoDeFrase } from '../lib/grabaciones'
import { esMia, lineasQueDiceLaApp, sePronuncia } from '../lib/replicas'
import { usarAccion } from '../lib/usarAccion'
import { Dialogo } from './Dialogo'

interface Props {
  escena: Escena
  grabaciones: Grabaciones
  cambiar: (nueva: Escena) => Promise<void>
  /** Abre la grabación justo en esa frase. */
  alGrabar: (linea: Linea) => void
}

export const quienDice = (escena: Escena, linea: Linea) =>
  escena.personajes
    .filter((p) => linea.personajes.includes(p.id))
    .map((p) => p.nombre)
    .join(' y ') || 'Sin asignar'

/** La escena completa. Tocar una frase permite corregirla o repetir su grabación. */
export function Guion({ escena, grabaciones, cambiar, alGrabar }: Props) {
  const seGraban = new Set(
    lineasQueDiceLaApp(escena.lineas, escena.miPersonajeId)
      .filter((l) => sePronuncia(l.texto))
      .map((l) => l.id),
  )
  const estado = (l: Linea) => (seGraban.has(l.id) ? estadoDeFrase(l, grabaciones) : null)
  const [editando, setEditando] = useState<Linea | null>(null)
  return (
    <section>
      <h2>Escena</h2>
      <ol className="guion">
        {escena.lineas.map((l) =>
          l.tipo === 'dialogo' ? (
            <li key={l.id}>
              <button
                type="button"
                className={esMia(l, escena.miPersonajeId) ? 'linea mia' : 'linea'}
                onClick={() => setEditando(l)}
              >
                <span className="quien">
                  {quienDice(escena, l)}
                  {l.acotacion && <span className="indicacion"> {l.acotacion}</span>}
                </span>
                <span className="texto">{l.texto}</span>
                {estado(l) === 'volver a grabar' && <strong className="marca-frase">Volver a grabar</strong>}
              </button>
            </li>
          ) : (
            <li key={l.id} className={l.tipo}>{l.texto}</li>
          ),
        )}
      </ol>
      {editando && (
        <Corregir
          escena={escena}
          linea={editando}
          cambiar={cambiar}
          botonGrabar={
            { grabada: 'Repetir grabación', 'volver a grabar': 'Volver a grabar', 'sin grabar': '' }[
              estado(editando) ?? 'sin grabar'
            ]
          }
          alGrabar={() => {
            setEditando(null)
            alGrabar(editando)
          }}
          alCerrar={() => setEditando(null)}
        />
      )}
    </section>
  )
}

interface PropsCorregir {
  escena: Escena
  linea: Linea
  cambiar: (nueva: Escena) => Promise<void>
  /** Vacío si la frase todavía no tiene grabación. */
  botonGrabar: string
  alGrabar: () => void
  alCerrar: () => void
}

function Corregir({ escena, linea, cambiar, botonGrabar, alGrabar, alCerrar }: PropsCorregir) {
  const [texto, setTexto] = useState(linea.texto)
  const [quienes, setQuienes] = useState(linea.personajes)
  const { ocupado, error, setError, ejecutar } = usarAccion()

  async function guardar(evento: FormEvent) {
    evento.preventDefault()
    if (!texto.trim()) return setError('Escribe la frase.')
    if (!quienes.length) return setError('Marca quién la dice.')
    const corregida = { ...linea, texto: texto.trim(), personajes: quienes }
    const bien = await ejecutar(
      () =>
        cambiar({
          ...escena,
          lineas: escena.lineas.map((l) => (l.id === linea.id ? corregida : l)),
        }),
      'No se ha podido guardar.',
    )
    if (bien) alCerrar()
  }

  return (
    <Dialogo titulo="Corregir frase" ocupado={ocupado} alCerrar={alCerrar}>
      <form onSubmit={(e) => void guardar(e)} noValidate>
        <label className="campo">
          Frase
          <textarea
            rows={4}
            maxLength={20000}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </label>
        <fieldset className="quienes">
          <legend>¿Quién la dice?</legend>
          {escena.personajes.map((p) => (
            <label key={p.id} className="casilla">
              <input
                type="checkbox"
                checked={quienes.includes(p.id)}
                onChange={(e) =>
                  setQuienes(
                    e.target.checked ? [...quienes, p.id] : quienes.filter((q) => q !== p.id),
                  )
                }
              />
              {p.nombre}
            </label>
          ))}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        {botonGrabar && (
          <button
            type="button"
            className="boton"
            disabled={ocupado || texto !== linea.texto || quienes !== linea.personajes}
            onClick={alGrabar}
          >
            {botonGrabar}
          </button>
        )}
        <div className="acciones">
          <button type="button" className="boton" onClick={alCerrar} disabled={ocupado}>
            Cancelar
          </button>
          <button className="boton principal" disabled={ocupado}>
            {ocupado ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Dialogo>
  )
}
