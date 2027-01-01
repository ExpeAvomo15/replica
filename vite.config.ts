import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

/** Corta la compilación si faltan datos o si alguien pone una clave secreta. */
function comprobarEntorno(entorno: Record<string, string>) {
  const url = entorno['VITE_SUPABASE_URL'] ?? ''
  const clave = entorno['VITE_SUPABASE_PUBLISHABLE_KEY'] ?? ''
  if (!/^https?:\/\/[^/]+$/.test(url)) {
    throw new Error('VITE_SUPABASE_URL falta o no es válida (ejemplo: https://abc.supabase.co).')
  }
  if (!clave.startsWith('sb_publishable_')) {
    throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY debe ser la clave pública (sb_publishable_...).')
  }
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') comprobarEntorno(loadEnv(mode, process.cwd(), 'VITE_'))
  return {
    base: '/replica/',
    plugins: [react()],
    test: {
      include: ['tests/**/*.test.{ts,tsx}'],
      restoreMocks: true,
    },
  }
})
