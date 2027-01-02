import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { analizar } from './analizar.ts'
import { crearLlamada } from './claude.ts'
import { autorizar, ErrorHttp, leerPeticion } from './peticion.ts'
import { responderConLatido } from './respuesta.ts'

declare const Deno: {
  env: { get(nombre: string): string | undefined }
  serve(atender: (peticion: Request) => Promise<Response>): void
}

/** El plan gratuito corta el proceso a los 150 s de arrancar, no de cada petición. */
const ARRANQUE = Date.now()
const LIMITE_MS = 140_000

const responder = (estado: number, mensaje: string) =>
  Response.json({ mensaje }, { status: estado, headers: corsHeaders })

// Supabase solo se usa para comprobar la sesión. El guion no se guarda ni se registra.
Deno.serve(async (peticion) => {
  if (peticion.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (peticion.method !== 'POST') return responder(405, 'Método no permitido.')
  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')!)['default'],
      { auth: { persistSession: false, autoRefreshToken: false } },
    )
    await autorizar(
      peticion.headers.get('Authorization'),
      Deno.env.get('USUARIO_PERMITIDO_ID'),
      async (token) => (await supabase.auth.getUser(token)).data.user?.id ?? null,
    )
    const { documento, intento } = await leerPeticion(peticion)
    const corte = new AbortController()
    const tarea = analizar(documento, intento, {
      limite: ARRANQUE + LIMITE_MS,
      cancelado: corte.signal,
      llamar: crearLlamada(new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? null })),
    })
    return responderConLatido(tarea, corsHeaders, () => corte.abort())
  } catch (error) {
    if (error instanceof ErrorHttp) return responder(error.estado, error.message)
    // Ni el error ni su mensaje: podrían llevar contenido.
    console.error('analizar-separata: error inesperado')
    return responder(500, 'No se ha podido empezar el análisis.')
  }
})
