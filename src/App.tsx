import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { Link, Route, Routes } from 'react-router'
import { supabase } from './lib/cliente'
import { Detalle } from './pantallas/Detalle'
import { Login } from './pantallas/Login'
import { MisSeparatas } from './pantallas/MisSeparatas'
import { NuevaSeparata } from './pantallas/NuevaSeparata'

export function App() {
  // undefined: aún no se sabe si hay sesión guardada.
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_evento, nueva) => setSesion(nueva))
    return () => data.subscription.unsubscribe()
  }, [])

  if (sesion === undefined) return <p className="pantalla aviso" role="status">Cargando…</p>
  // Sin sesión, cualquier dirección enseña el login; al entrar se sigue donde se estaba.
  if (sesion === null) return <Login />

  const userId = sesion.user.id
  return (
    <Routes>
      <Route index element={<MisSeparatas userId={userId} />} />
      <Route path="nueva" element={<NuevaSeparata userId={userId} />} />
      <Route path="separata/:id" element={<Detalle />} />
      <Route path="*" element={<NoEncontrada />} />
    </Routes>
  )
}

function NoEncontrada() {
  return (
    <main className="pantalla">
      <h1>Esta página no existe</h1>
      <Link className="boton principal" to="/">
        Ir a mis separatas
      </Link>
    </main>
  )
}
