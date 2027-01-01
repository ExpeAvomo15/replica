import { createClient } from '@supabase/supabase-js'
import type { BaseDeDatos } from '../datos/tipos'

const url = import.meta.env.VITE_SUPABASE_URL
const clave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !clave) {
  throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY. Mira .env.example.')
}

export const supabase = createClient<BaseDeDatos>(url, clave, {
  // El hash de la URL es de HashRouter: Supabase no debe interpretarlo.
  auth: { detectSessionInUrl: false },
})
