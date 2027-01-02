import { calcularCoste } from './claude.ts'
import type { Documento, Final, RespuestaClaude } from './claude.ts'
import type { Escena } from './esquema.ts'
import { EscenaNoValida, validarEscena } from './validar.ts'
import type { Motivo } from './validar.ts'

type Problema = Exclude<Final, 'completa'> | Motivo | 'larga'

const MENSAJE: Record<Problema, string> = {
  cortada: 'La separata es demasiado larga para analizarla de una vez. Divídela en escenas.',
  larga: 'La separata es demasiado larga para analizarla de una vez. Divídela en escenas.',
  tiempo: 'El análisis ha tardado demasiado. Vuelve a intentarlo.',
  esquema: 'Claude ha devuelto una respuesta incompleta. Vuelve a intentarlo.',
  no_literal: 'Claude no ha copiado los diálogos tal cual. Vuelve a intentarlo.',
  sin_dialogo: 'No he encontrado diálogos en esta separata.',
  rechazada: 'Claude ha rechazado analizar este texto.',
  pdf_ilegible: 'Claude no puede leer este PDF. Comprueba que se abre y que no tiene contraseña.',
  configuracion: 'Hay un problema con la clave o el saldo de Claude. Revísalo en su consola.',
  servicio: 'Claude no está disponible ahora mismo. Prueba en unos minutos.',
}
/** Solo lo que puede salir bien a la segunda. */
const REINTENTABLE: ReadonlySet<Problema> = new Set([
  'cortada', 'tiempo', 'esquema', 'no_literal', 'servicio',
])

/** Con menos margen no merece la pena repetir aquí: lo relanza la app. */
const MINIMO_PARA_REINTENTAR_MS = 70_000
const MINIMO_PARA_EMPEZAR_MS = 45_000
/** Si tuvo todo este tiempo y no acabó, repetir solo gastaría más. */
const VENTANA_COMPLETA_MS = 120_000

/** Solo números: nunca lleva texto del guion. */
export interface RegistroIntento {
  intento: number
  resultado: 'bien' | Problema
  tokensEntrada: number
  tokensSalida: number
  costeUsd: number
  duracionMs: number
}

/** Lo que se responde a la app. No se guarda en ninguna parte. */
export type Resultado = { intentos: RegistroIntento[] } & (
  | { escena: Escena }
  | { mensaje: string; reintentar: boolean }
)

export interface Dependencias {
  llamar: (documento: Documento, senal: AbortSignal) => Promise<RespuestaClaude>
  /** Momento (ms) en que hay que haber terminado de llamar a Claude. */
  limite: number
  /** Se activa si la app deja de esperar: no se sigue gastando. */
  cancelado?: AbortSignal
  ahora?: () => number
}

/** Dos intentos como máximo, contando el que pueda relanzar la app. */
export async function analizar(
  documento: Documento,
  primerIntento: 1 | 2,
  d: Dependencias,
): Promise<Resultado> {
  const ahora = d.ahora ?? Date.now
  const intentos: RegistroIntento[] = []
  const fallar = (problema: Problema, reintentar: boolean): Resultado => ({
    mensaje: MENSAJE[problema], reintentar, intentos,
  })
  for (let intento = primerIntento; ; intento = 2) {
    const inicio = ahora()
    const margen = Math.max(d.limite - inicio, 0)
    // Proceso ya gastado por otra petición: que la app lo relance, sin pagar una llamada.
    if (primerIntento === 1 && intento === 1 && margen < MINIMO_PARA_EMPEZAR_MS) {
      return fallar('tiempo', true)
    }
    const reloj = AbortSignal.timeout(margen)
    const r = await d.llamar(documento, d.cancelado ? AbortSignal.any([reloj, d.cancelado]) : reloj)

    let escena: Escena | null = null
    let problema: Problema | null = null
    if (r.final === 'completa') {
      try {
        escena = validarEscena(r.escena, documento.tipo === 'texto' ? documento.texto : null)
      } catch (e) {
        problema = e instanceof EscenaNoValida ? e.motivo : 'esquema'
      }
    } else {
      problema = r.final === 'tiempo' && margen >= VENTANA_COMPLETA_MS ? 'larga' : r.final
    }
    intentos.push({
      intento,
      resultado: problema ?? 'bien',
      tokensEntrada: r.tokensEntrada,
      tokensSalida: r.tokensSalida,
      costeUsd: calcularCoste(r.tokensEntrada, r.tokensSalida),
      duracionMs: Math.round(ahora() - inicio),
    })

    if (escena) return { escena, intentos }
    const fallo = problema ?? 'esquema'
    if (!REINTENTABLE.has(fallo) || intento === 2 || d.cancelado?.aborted) return fallar(fallo, false)
    if (d.limite - ahora() < MINIMO_PARA_REINTENTAR_MS) return fallar(fallo, true)
  }
}
