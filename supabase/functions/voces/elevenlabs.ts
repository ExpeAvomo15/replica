import { MODELO_VOZ } from '../_compartido/audio.ts'
import { ErrorHttp } from '../_compartido/peticion.ts'
import type { Genero, Voz } from './elegir.ts'

const API = 'https://api.elevenlabs.io/v1'
const ESPERAS_MS = [1500, 3000, 6000]

/** Traduce el error a algo que se pueda arreglar. Nunca incluye el texto enviado. */
function explicar(estado: number, codigo: string): string {
  if (/permission/.test(codigo)) {
    return 'La clave de ElevenLabs necesita permiso de "Text to Speech" y de lectura de voces.'
  }
  if (/quota|credit/.test(codigo) || (estado === 402 && !/plan|subscription/.test(codigo))) {
    return 'No queda saldo en ElevenLabs.'
  }
  if (estado === 402 || /subscription|plan|feature|voice_access/.test(codigo)) {
    return 'Tu plan de ElevenLabs no permite usar esta voz por API. Hace falta un plan de pago.'
  }
  if (estado === 401) return 'La clave de ElevenLabs no es válida. Revisa el secreto.'
  if (/voice_not_found/.test(codigo) || estado === 404) {
    return 'Esa voz ya no está disponible. Pulsa "Cambiar voz".'
  }
  if (estado === 429) return 'ElevenLabs está saturado. Prueba en un minuto.'
  if (estado >= 500) return 'ElevenLabs no está disponible ahora mismo. Prueba en unos minutos.'
  return `ElevenLabs ha rechazado la petición (${estado}).`
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function crearElevenLabs(
  clave: string | undefined,
  pedir: typeof fetch = fetch,
  esperar = dormir,
) {
  async function llamar(ruta: string, opciones: RequestInit = {}): Promise<Response> {
    if (!clave?.trim()) {
      throw new ErrorHttp(503, 'Falta la clave de ElevenLabs en los secretos de Supabase.')
    }
    for (let intento = 0; ; intento++) {
      const r = await pedir(`${API}${ruta}`, {
        ...opciones,
        headers: { 'xi-api-key': clave.trim(), 'content-type': 'application/json' },
      }).catch(() => null)
      if (r?.ok) return r
      const cuerpo = (await r?.json().catch(() => null)) as {
        detail?: { code?: string; status?: string }
      } | null
      const codigo = `${cuerpo?.detail?.code ?? ''} ${cuerpo?.detail?.status ?? ''}`
      const estado = r?.status ?? 503
      const espera = ESPERAS_MS[intento]
      if (espera !== undefined && estado === 429 && !/quota|credit/.test(codigo)) {
        await esperar(espera)
        continue
      }
      console.error('elevenlabs', estado, codigo.trim().slice(0, 80))
      throw new ErrorHttp(502, explicar(estado, codigo))
    }
  }

  return {
    async voces(genero: Genero, locale: string): Promise<Voz[]> {
      const buscar = async (extra: Record<string, string>) => {
        const filtros = new URLSearchParams({
          page_size: '100',
          language: 'es',
          gender: genero === 'mujer' ? 'female' : 'male',
          sort: 'usage_character_count_1y',
          ...extra,
        })
        const r = await llamar(`/shared-voices?${filtros}`)
        return ((await r.json()) as { voices?: Voz[] }).voices ?? []
      }
      // Las del país y, por si son pocas, las demás en español.
      return (await Promise.all([buscar({ locale }), buscar({})])).flat()
    },

    async sintetizar(vozId: string, texto: string): Promise<ArrayBuffer> {
      const r = await llamar(
        `/text-to-speech/${encodeURIComponent(vozId)}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          body: JSON.stringify({
            text: texto,
            model_id: MODELO_VOZ,
            language_code: 'es',
            // Más baja, más expresiva y menos locutor.
            voice_settings: { stability: 0.4, similarity_boost: 0.75 },
          }),
        },
      )
      return r.arrayBuffer()
    },
  }
}
export type ElevenLabs = ReturnType<typeof crearElevenLabs>
