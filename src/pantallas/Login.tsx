import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/cliente'
import { explicarError } from '../lib/errores'

export function Login() {
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [entrando, setEntrando] = useState(false)
  const [error, setError] = useState('')

  async function entrar(evento: FormEvent) {
    evento.preventDefault()
    setEntrando(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: clave })
    // Si va bien, App cambia de pantalla al recibir la sesión.
    if (error) {
      setError(explicarError(error, 'No se ha podido entrar.'))
      setEntrando(false)
    }
  }

  return (
    <main className="pantalla login">
      <h1 className="marca">Réplica</h1>
      <p className="entradilla">Ensaya tu casting con quien te dé la réplica.</p>
      <form onSubmit={entrar}>
        <label className="campo">
          Email
          <input
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="campo">
          Contraseña
          <input
            type="password"
            autoComplete="current-password"
            required
            value={clave}
            onChange={(e) => setClave(e.target.value)}
          />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="boton principal" disabled={entrando}>
          {entrando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  )
}
