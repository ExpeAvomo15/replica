import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { crearEscena } from '../datos/dispositivo'
import { analizarGuion } from '../datos/guion'
import type { Escena } from '../datos/tipos'
import { usarAccion } from '../lib/usarAccion'
import { MAX_TEXTO, problemaDelPdf } from '../lib/validacion'
import { Progreso } from './Progreso'

interface Props {
  alPreparar: (escena: Escena) => void
}

export function NuevaSeparata({ alPreparar }: Props) {
  const [tipo, setTipo] = useState<'pdf' | 'texto'>('pdf')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [texto, setTexto] = useState('')
  const { ocupado, error, setError, ejecutar } = usarAccion()

  async function elegirArchivo(evento: ChangeEvent<HTMLInputElement>) {
    const campo = evento.target
    const elegido = campo.files?.[0]
    campo.value = '' // permite volver a elegir el mismo archivo
    if (!elegido) return
    const problema = await problemaDelPdf(elegido)
    setError(problema ?? '')
    if (!problema) setArchivo(elegido)
  }

  async function preparar(evento: FormEvent) {
    evento.preventDefault()
    if (tipo === 'pdf' && !archivo) return setError('Elige el PDF de la separata.')
    if (tipo === 'texto' && !texto.trim()) return setError('Pega el texto de la escena.')
    await ejecutar(async () => {
      const escena = await analizarGuion(
        tipo === 'pdf' && archivo ? { tipo: 'pdf', archivo } : { tipo: 'texto', texto },
      )
      await crearEscena(escena)
      alPreparar(escena)
    }, 'No se ha podido preparar la escena.')
  }

  // El formulario conserva lo elegido: si falla, basta con volver a tocar el botón.
  if (ocupado) return <Progreso />
  return (
    <form onSubmit={(e) => void preparar(e)} noValidate>
      <h1>Tu separata</h1>
      <fieldset>
        <div className="selector" role="radiogroup" aria-label="Origen de la separata">
          {(['pdf', 'texto'] as const).map((t) => (
            <label key={t}>
              <input type="radio" name="tipo" checked={tipo === t} onChange={() => setTipo(t)} />
              <span>{t === 'pdf' ? 'Subir PDF' : 'Pegar texto'}</span>
            </label>
          ))}
        </div>

        {tipo === 'pdf' ? (
          <label className="zona-archivo">
            <input
              type="file"
              accept="application/pdf,.pdf"
              aria-label="PDF de la separata"
              onChange={(e) => void elegirArchivo(e)}
            />
            <strong>{archivo ? archivo.name : 'Elegir PDF'}</strong>
            <span>{archivo ? 'Toca para cambiarlo' : 'Máximo 10 MB'}</span>
          </label>
        ) : (
          <label className="campo">
            Texto de la escena
            <textarea
              rows={10}
              maxLength={MAX_TEXTO}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
          </label>
        )}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="boton principal">Preparar escena</button>
    </form>
  )
}
