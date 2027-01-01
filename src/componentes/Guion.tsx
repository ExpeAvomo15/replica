import { useState } from 'react'
import type { FormEvent } from 'react'
import { corregirLinea } from '../datos/escena'
import type { Escena, Linea, Separata } from '../datos/tipos'
import { esMia } from '../lib/replicas'
import { usarAccion } from '../lib/usarAccion'
import { Dialogo } from './Dialogo'

interface Props {
  separata: Separata
  escena: Escena
  recargar: () => Promise<void>
}

export const quienDice = (escena: Escena, linea: Linea) =>
  escena.personajes
    .filter((p) => linea.personajes.includes(p.id))
    .map((p) => p.nombre)
    .join(' y ') || 'Sin asignar'

/** La escena completa. Tocar una frase permite corregirla. */
export function Guion({ separata, escena, recargar }: Props) {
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
                className={esMia(l, separata.mi_personaje_id) ? 'linea mia' : 'linea'}
                onClick={() => setEditando(l)}
              >
                <span className="quien">
                  {quienDice(escena, l)}
                  {l.acotacion && <span className="indicacion"> {l.acotacion}</span>}
                </span>
                <span className="texto">{l.texto}</span>
              </button>
            </li>
          ) : (
            <li key={l.id} className={l.tipo}>{l.texto}</li>
          ),
        )}
      </ol>
      {editando && (
        <Corregir
          separataId={separata.id}
          escena={escena}
          linea={editando}
          recargar={recargar}
          alCerrar={() => setEditando(null)}
        />
      )}
    </section>
  )
}

interface PropsCorregir {
  separataId: string
  escena: Escena
  linea: Linea
  recargar: () => Promise<void>
  alCerrar: () => void
}

function Corregir({ separataId, escena, linea, recargar, alCerrar }: PropsCorregir) {
  const [texto, setTexto] = useState(linea.texto)
  const [quienes, setQuienes] = useState(linea.personajes)
  const { ocupado, error, setError, ejecutar } = usarAccion()

  async function guardar(evento: FormEvent) {
    evento.preventDefault()
    if (!texto.trim()) return setError('Escribe la frase.')
    if (!quienes.length) return setError('Marca quién la dice.')
    const bien = await ejecutar(async () => {
      await corregirLinea(separataId, linea, texto, quienes)
      await recargar()
    }, 'No se ha podido guardar.')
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
