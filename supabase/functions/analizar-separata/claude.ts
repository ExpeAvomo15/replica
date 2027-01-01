import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { EscenaSchema } from './esquema.ts'
import { INDICACIONES, PETICION } from './indicaciones.ts'

export const MODELO = 'claude-sonnet-5-6'
const USD_POR_TOKEN_ENTRADA = 2 / 1_000_000
const USD_POR_TOKEN_SALIDA = 10 / 1_000_000

export type Documento = { tipo: 'pdf'; base64: string } | { tipo: 'texto'; texto: string }

/** Cómo acabó la llamada. Solo "completa" trae una respuesta utilizable. */
export type Final =
  | 'completa'
  | 'cortada'
  | 'esquema'
  | 'rechazada'
  | 'tiempo'
  | 'pdf_ilegible'
  | 'configuracion'
  | 'servicio'

export interface RespuestaClaude {
  final: Final
  escena: unknown
  tokensEntrada: number
  tokensSalida: number
}

export const calcularCoste = (entrada: number, salida: number) =>
  entrada * USD_POR_TOKEN_ENTRADA + salida * USD_POR_TOKEN_SALIDA

const { type, schema } = zodOutputFormat(EscenaSchema)

function clasificarError(error: unknown, senal: AbortSignal): Final {
  if (senal.aborted) return 'tiempo'
  if (error instanceof Anthropic.AuthenticationError) return 'configuracion'
  if (error instanceof Anthropic.PermissionDeniedError) return 'configuracion'
  if (error instanceof Anthropic.NotFoundError) return 'configuracion'
  if (error instanceof Anthropic.BadRequestError) {
    // La falta de saldo también llega como 400.
    return /credit balance/i.test(error.message) ? 'configuracion' : 'pdf_ilegible'
  }
  return 'servicio'
}

export function crearLlamada(cliente: Anthropic) {
  return async (documento: Documento, senal: AbortSignal): Promise<RespuestaClaude> => {
    let tokensEntrada = 0
    let tokensSalida = 0
    const terminar = (final: Final, escena: unknown = null) => ({
      final, escena, tokensEntrada, tokensSalida,
    })
    try {
      const flujo = cliente.messages.stream(
        {
          model: MODELO,
          max_tokens: 32_000,
          system: INDICACIONES,
          output_config: { effort: 'low', format: { type, schema } },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'document',
                  source:
                    documento.tipo === 'pdf'
                      ? { type: 'base64', media_type: 'application/pdf', data: documento.base64 }
                      : { type: 'text', media_type: 'text/plain', data: documento.texto },
                },
                { type: 'text', text: PETICION },
              ],
            },
          ],
        },
        { signal: senal, maxRetries: 1 },
      )
      // Se apuntan al vuelo: si se corta, queda constancia de lo ya gastado.
      flujo.on('streamEvent', (evento) => {
        if (evento.type === 'message_start') tokensEntrada = evento.message.usage.input_tokens
        if (evento.type === 'message_delta') tokensSalida = evento.usage.output_tokens
      })
      const mensaje = await flujo.finalMessage()
      tokensEntrada = mensaje.usage.input_tokens
      tokensSalida = mensaje.usage.output_tokens

      switch (mensaje.stop_reason) {
        case 'end_turn':
          break
        case 'max_tokens':
          return terminar('cortada')
        case 'refusal':
          return terminar('rechazada')
        default:
          return terminar('esquema')
      }
      const texto = mensaje.content.findLast((b) => b.type === 'text')?.text ?? ''
      try {
        return terminar('completa', JSON.parse(texto))
      } catch {
        return terminar('esquema')
      }
    } catch (error) {
      return terminar(clasificarError(error, senal))
    }
  }
}
