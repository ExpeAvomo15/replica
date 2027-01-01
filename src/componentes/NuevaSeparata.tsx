import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { guardarSeparata } from '../datos/separatas'
import type { TipoOrigen } from '../datos/tipos'
import { usarAccion } from '../lib/usarAccion'
import { MAX_TEXTO, problemaDelPdf } from '../lib/validacion'

interface Props {
  userId: string
  alGuardar: (id: string) => Promise<void>
}

export function NuevaSeparata({ userId, alGuardar }: Props) {
  // El mismo id en todos los reintentos: repetir no crea duplicados.
  const [id] = useState(() => crypto.randomUUID())
  const [tipo, setTipo] = useState<TipoOrigen>('pdf')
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
    const bien = await ejecutar(
      () =>
        guardarSeparata(
          userId,
          id,
          tipo === 'pdf' && archivo ? { tipo: 'pdf', archivo } : { tipo: 'texto', texto },
        ),
      'No se ha podido guardar.',
    )
    if (bien) await alGuardar(id)
  }

  return (
    <form onSubmit={(e) => void preparar(e)} noValidate>
      <h1>Tu separata</h1>
      <fieldset disabled={ocupado}>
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
      <button className="boton principal" disabled={ocupado}>
        {ocupado ? 'Guardando…' : 'Preparar escena'}
      </button>
    </form>
  )
}
