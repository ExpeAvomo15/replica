import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const clave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !clave) {
  throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY. Mira .env.example.')
}

/** Solo para la sesión y para llamar a la función: no hay tablas ni archivos. */
export const supabase = createClient(url, clave, {
  // No se entra por enlaces: la dirección nunca trae una sesión.
  auth: { detectSessionInUrl: false },
})
