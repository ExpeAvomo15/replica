import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { supabase } from './lib/cliente'
import { Login } from './pantallas/Login'
import { Principal } from './pantallas/Principal'

export function App() {
  // undefined: aún no se sabe si hay sesión guardada.
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_evento, nueva) => setSesion(nueva))
    return () => data.subscription.unsubscribe()
  }, [])

  if (sesion === undefined) return <p className="pantalla aviso" role="status">Cargando…</p>
  if (sesion === null) return <Login />
  return <Principal key={sesion.user.id} userId={sesion.user.id} />
}
