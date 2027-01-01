import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { guardarSeparata } from '../datos/separatas'
import type { TipoOrigen } from '../datos/tipos'
import { explicarError } from '../lib/errores'
import { MAX_TEXTO, MAX_TITULO, problemaDelPdf, tituloDesdeArchivo } from '../lib/validacion'

export function NuevaSeparata({ userId }: { userId: string }) {
  const navegar = useNavigate()
  // El mismo id en todos los reintentos: repetir no crea duplicados.
  const [id] = useState(() => crypto.randomUUID())
  const [tipo, setTipo] = useState<TipoOrigen>('pdf')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [texto, setTexto] = useState('')
  const [titulo, setTitulo] = useState('')
  const [proyecto, setProyecto] = useState('')
  const [fecha, setFecha] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [fallo, setFallo] = useState(false)

  async function elegirArchivo(evento: ChangeEvent<HTMLInputElement>) {
    const campo = evento.target
    const elegido = campo.files?.[0]
    campo.value = '' // permite volver a elegir el mismo archivo
    if (!elegido) return
    setError('')
    const problema = await problemaDelPdf(elegido)
    if (problema) {
      setError(problema)
      return
    }
    setArchivo(elegido)
    setTitulo((t) => t || tituloDesdeArchivo(elegido.name))
  }

  async function guardar(evento: FormEvent) {
    evento.preventDefault()
    setError('')
    setFallo(false)
    if (!titulo.trim()) return setError('Ponle un título.')
    if (tipo === 'pdf' && !archivo) return setError('Elige el PDF de la separata.')
    if (tipo === 'texto' && !texto.trim()) return setError('Pega el texto de la escena.')

    setGuardando(true)
    try {
      await guardarSeparata(userId, id, {
        titulo,
        proyecto,
        fechaLimite: fecha || null,
        original: tipo === 'pdf' && archivo ? { tipo: 'pdf', archivo } : { tipo: 'texto', texto },
      })
      navegar(`/separata/${id}`, { replace: true })
    } catch (e) {
      setError(`${explicarError(e, 'No se ha podido guardar.')} Tus datos siguen aquí.`)
      setFallo(true)
      setGuardando(false)
    }
  }

  return (
    <main className="pantalla con-barra">
      <header className="cabecera">
        <h1>Nueva separata</h1>
        {!guardando && <Link className="enlace" to="/">Cancelar</Link>}
      </header>

      <form onSubmit={guardar} noValidate>
        <fieldset disabled={guardando}>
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

          <label className="campo">
            Título
            <input
              type="text"
              maxLength={MAX_TITULO}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
            />
          </label>
          <label className="campo">
            Proyecto (opcional)
            <input
              type="text"
              maxLength={MAX_TITULO}
              value={proyecto}
              onChange={(e) => setProyecto(e.target.value)}
            />
          </label>
          <label className="campo">
            Fecha límite (opcional)
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </label>
        </fieldset>

        <div className="barra">
          {error && <p className="error" role="alert">{error}</p>}
          <button className="boton principal" disabled={guardando}>
            {guardando ? 'Guardando…' : fallo ? 'Reintentar' : 'Guardar separata'}
          </button>
        </div>
      </form>
    </main>
  )
}
