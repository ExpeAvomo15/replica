import { useState } from 'react'
import type { FormEvent } from 'react'
import { borrarLinea, guardarLinea } from '../datos/escena'
import type { Linea, Personaje, TipoLinea } from '../datos/tipos'
import { usarAccion } from '../lib/usarAccion'
import { Dialogo } from './Dialogo'

const TIPOS: [TipoLinea, string][] = [
  ['dialogo', 'Diálogo'],
  ['acotacion', 'Acotación'],
  ['encabezado', 'Encabezado'],
]

interface Props {
  separataId: string
  personajes: Personaje[]
  /** La línea que se corrige, o el hueco donde va la nueva. */
  donde: { linea: Linea } | { despuesDe: string | null }
  alCerrar: () => void
  alGuardar: () => Promise<void>
}

export function EditorLinea({ separataId, personajes, donde, alCerrar, alGuardar }: Props) {
  const linea = 'linea' in donde ? donde.linea : null
  const [tipo, setTipo] = useState<TipoLinea>(linea?.tipo ?? 'dialogo')
  const [texto, setTexto] = useState(linea?.texto ?? '')
  const [acotacion, setAcotacion] = useState(linea?.acotacion ?? '')
  const [quienes, setQuienes] = useState<string[]>(linea?.personajes ?? [])
  const [confirmar, setConfirmar] = useState(false)
  const { ocupado, error, setError, ejecutar } = usarAccion()

  async function terminar(accion: () => Promise<void>, siFalla: string) {
    const bien = await ejecutar(async () => {
      await accion()
      await alGuardar()
    }, siFalla)
    if (bien) alCerrar()
  }

  function guardar(evento: FormEvent) {
    evento.preventDefault()
    if (!texto.trim()) return setError('Escribe el texto de la línea.')
    const esDialogo = tipo === 'dialogo'
    void terminar(
      () =>
        guardarLinea(
          separataId,
          'linea' in donde ? { id: donde.linea.id } : { despuesDe: donde.despuesDe },
          {
            tipo,
            texto,
            acotacion: esDialogo ? acotacion : null,
            personajes: esDialogo ? quienes : [],
          },
        ),
      'No se ha podido guardar.',
    )
  }

  return (
    <Dialogo
      titulo={linea ? 'Corregir línea' : 'Añadir línea'}
      ocupado={ocupado}
      alCerrar={alCerrar}
    >
      <form onSubmit={guardar} noValidate>
        <label className="campo">
          Tipo
          <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoLinea)}>
            {TIPOS.map(([valor, nombre]) => (
              <option key={valor} value={valor}>{nombre}</option>
            ))}
          </select>
        </label>
        {tipo === 'dialogo' && (
          <fieldset className="quienes">
            <legend>¿Quién lo dice?</legend>
            {personajes.map((p) => (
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
        )}
        <label className="campo">
          Texto
          <textarea
            rows={4}
            maxLength={20000}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </label>
        {tipo === 'dialogo' && (
          <label className="campo">
            Acotación de la frase (opcional)
            <input
              type="text"
              maxLength={2000}
              placeholder="(susurrando)"
              value={acotacion}
              onChange={(e) => setAcotacion(e.target.value)}
            />
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="acciones">
          <button type="button" className="boton" onClick={alCerrar} disabled={ocupado}>
            Cancelar
          </button>
          <button className="boton principal" disabled={ocupado}>
            {ocupado ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
        {linea && (
          <button
            type="button"
            className="boton"
            disabled={ocupado}
            onClick={() =>
              confirmar
                ? void terminar(() => borrarLinea(linea.id), 'No se ha podido borrar.')
                : setConfirmar(true)
            }
          >
            {confirmar ? 'Sí, borrar esta línea' : 'Borrar línea'}
          </button>
        )}
      </form>
    </Dialogo>
  )
}
