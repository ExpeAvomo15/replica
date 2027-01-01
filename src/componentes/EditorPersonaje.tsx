import { useState } from 'react'
import type { FormEvent } from 'react'
import { guardarPersonaje, unirPersonajes } from '../datos/escena'
import type { Rasgos } from '../datos/escena'
import type { Personaje, Sexo } from '../datos/tipos'
import { usarAccion } from '../lib/usarAccion'
import { Dialogo } from './Dialogo'

const SEXOS: Sexo[] = ['mujer', 'hombre', 'otro', 'sin determinar']
const TEXTOS = [
  ['edad', 'Edad aproximada', 200],
  ['caracter', 'Carácter', 2000],
  ['relacion', 'Relación con los demás', 2000],
  ['acento', 'Acento', 200],
] as const

interface Props {
  personaje: Personaje
  otros: Personaje[]
  alCerrar: () => void
  alGuardar: () => Promise<void>
}

export function EditorPersonaje({ personaje, otros, alCerrar, alGuardar }: Props) {
  const [rasgos, setRasgos] = useState<Rasgos>({
    nombre: personaje.nombre,
    sexo: personaje.sexo,
    edad: personaje.edad,
    caracter: personaje.caracter,
    relacion: personaje.relacion,
    acento: personaje.acento,
  })
  const [unirCon, setUnirCon] = useState('')
  const { ocupado, error, setError, ejecutar } = usarAccion()
  const destino = otros.find((o) => o.id === unirCon)

  async function terminar(accion: () => Promise<void>, siFalla: string) {
    const bien = await ejecutar(async () => {
      await accion()
      await alGuardar()
    }, siFalla)
    if (bien) alCerrar()
  }

  function guardar(evento: FormEvent) {
    evento.preventDefault()
    const nombre = rasgos.nombre.trim()
    if (!nombre) return setError('El personaje necesita un nombre.')
    const limpio = (t: string | null) => t?.trim() || null
    void terminar(
      () =>
        guardarPersonaje(personaje.id, {
          nombre,
          sexo: rasgos.sexo,
          edad: limpio(rasgos.edad),
          caracter: limpio(rasgos.caracter),
          relacion: limpio(rasgos.relacion),
          acento: limpio(rasgos.acento),
        }),
      'No se ha podido guardar.',
    )
  }

  return (
    <Dialogo titulo={`Editar a ${personaje.nombre}`} ocupado={ocupado} alCerrar={alCerrar}>
      <form onSubmit={guardar} noValidate>
        <label className="campo">
          Nombre
          <input
            type="text"
            maxLength={200}
            value={rasgos.nombre}
            onChange={(e) => setRasgos({ ...rasgos, nombre: e.target.value })}
          />
        </label>
        <label className="campo">
          Sexo
          <select
            value={rasgos.sexo}
            onChange={(e) => setRasgos({ ...rasgos, sexo: e.target.value as Sexo })}
          >
            {SEXOS.map((s) => (
              <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>
            ))}
          </select>
        </label>
        {TEXTOS.map(([campo, etiqueta, max]) => (
          <label className="campo" key={campo}>
            {etiqueta}
            <input
              type="text"
              maxLength={max}
              value={rasgos[campo] ?? ''}
              onChange={(e) => setRasgos({ ...rasgos, [campo]: e.target.value })}
            />
          </label>
        ))}
        {otros.length > 0 && (
          <div className="unir">
            <label className="campo">
              ¿Está repetido? Únelo con
              <select value={unirCon} onChange={(e) => setUnirCon(e.target.value)}>
                <option value="">Ninguno</option>
                {otros.map((o) => (
                  <option key={o.id} value={o.id}>{o.nombre}</option>
                ))}
              </select>
            </label>
            {destino && (
              <>
                <p>
                  Las frases de {personaje.nombre} pasan a {destino.nombre} y {personaje.nombre}{' '}
                  desaparece. No se puede deshacer.
                </p>
                <button
                  type="button"
                  className="boton"
                  disabled={ocupado}
                  onClick={() =>
                    void terminar(
                      () => unirPersonajes(personaje.id, destino.id),
                      'No se han podido unir.',
                    )
                  }
                >
                  Unir con {destino.nombre}
                </button>
              </>
            )}
          </div>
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
      </form>
    </Dialogo>
  )
}
