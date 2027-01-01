import { Buffer } from 'node:buffer'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { analizar } from './analizar.ts'
import { calcularCoste, crearLlamada, MODELO } from './claude.ts'
import { autorizar, ErrorHttp, leerPeticion } from '../_compartido/peticion.ts'

declare const Deno: {
  env: { get(nombre: string): string | undefined }
  serve(atender: (peticion: Request) => Promise<Response>): void
}
declare const EdgeRuntime: { waitUntil(tarea: Promise<unknown>): void }

/** El plan gratuito corta el proceso a los 150 s de arrancar, no de cada petición. */
const ARRANQUE = Date.now()
const LIMITE_MS = 140_000

const responder = (estado: number, cuerpo: unknown) =>
  Response.json(cuerpo, { status: estado, headers: corsHeaders })

Deno.serve(async (peticion) => {
  if (peticion.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (peticion.method !== 'POST') return responder(405, { mensaje: 'Método no permitido.' })
  try {
    const autorizacion = peticion.headers.get('Authorization')
    // Actúa con la sesión del usuario: RLS sigue mandando.
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')!)['default'],
      {
        global: { headers: { Authorization: autorizacion ?? '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )
    await autorizar(autorizacion, Deno.env.get('USUARIO_PERMITIDO_ID'), async (token) => {
      const { data } = await supabase.auth.getUser(token)
      return data.user?.id ?? null
    })
    const { separataId, reintento } = await leerPeticion(peticion)

    const { data: separata, error } = await supabase
      .from('separatas')
      .select('ruta_archivo, texto_original')
      .eq('id', separataId)
      .maybeSingle()
    if (error) throw error
    if (!separata) throw new ErrorHttp(404, 'Esa separata no existe.')

    const reserva = await supabase.rpc('reservar_analisis', {
      p_separata: separataId,
      p_reintento: reintento,
    })
    if (reserva.error) throw reserva.error
    const analisisId = reserva.data as string | null
    if (!analisisId) throw new ErrorHttp(409, 'Esta separata ya se está analizando.')

    const ejecutar = async (funcion: string, argumentos: Record<string, unknown>) => {
      const { error } = await supabase.rpc(funcion, {
        p_separata: separataId,
        p_analisis: analisisId,
        ...argumentos,
      })
      if (error) throw error
    }

    EdgeRuntime.waitUntil(
      analizar(reintento ? 2 : 1, {
        limite: ARRANQUE + LIMITE_MS,
        llamar: crearLlamada(new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? null })),
        leerDocumento: async () => {
          if (!separata.ruta_archivo) return { tipo: 'texto', texto: separata.texto_original }
          const pdf = await supabase.storage.from('separatas').download(separata.ruta_archivo)
          if (pdf.error) throw pdf.error
          const base64 = Buffer.from(await pdf.data.arrayBuffer()).toString('base64')
          return { tipo: 'pdf', base64 }
        },
        guardar: (escena) => ejecutar('guardar_analisis', { p_resultado: escena }),
        fallar: (mensaje, reintentar) =>
          ejecutar('fallar_analisis', { p_mensaje: mensaje, p_reintentar: reintentar }),
        registrar: async (r) => {
          // Solo números y resultado: nunca texto de la separata.
          console.log(JSON.stringify({ separata: separataId, ...r }))
          const { error } = await supabase.from('analisis').insert({
            separata_id: separataId,
            intento: r.intento,
            modelo: MODELO,
            resultado: r.resultado,
            tokens_entrada: r.tokensEntrada,
            tokens_salida: r.tokensSalida,
            coste_usd: calcularCoste(r.tokensEntrada, r.tokensSalida),
            duracion_ms: Math.round(r.duracionMs),
          })
          if (error) throw error
        },
      }),
    )
    return responder(202, { estado: 'procesando' })
  } catch (error) {
    if (error instanceof ErrorHttp) return responder(error.estado, { mensaje: error.message })
    console.error('analizar-separata: error inesperado', (error as { code?: string })?.code ?? '')
    return responder(500, { mensaje: 'No se ha podido empezar el análisis.' })
  }
})
