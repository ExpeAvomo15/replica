import type { Documento, Final, RespuestaClaude } from './claude.ts'
import type { Escena } from './esquema.ts'
import { EscenaNoValida, validarEscena } from './validar.ts'
import type { Motivo } from './validar.ts'

type Problema = Exclude<Final, 'completa'> | Motivo | 'larga' | 'guardar'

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
  guardar: 'El análisis terminó, pero no se ha podido guardar. Vuelve a intentarlo.',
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

export interface RegistroIntento {
  intento: number
  resultado: 'bien' | Problema
  tokensEntrada: number
  tokensSalida: number
  duracionMs: number
}

export interface Dependencias {
  leerDocumento: () => Promise<Documento>
  llamar: (documento: Documento, senal: AbortSignal) => Promise<RespuestaClaude>
  guardar: (escena: Escena) => Promise<void>
  fallar: (mensaje: string, reintentar: boolean) => Promise<void>
  registrar: (intento: RegistroIntento) => Promise<void>
  /** Momento (ms) en que hay que haber terminado de llamar a Claude. */
  limite: number
  ahora?: () => number
}

/** Dos intentos como máximo, contando el que pueda relanzar la app. Nunca lanza. */
export async function analizar(primerIntento: 1 | 2, d: Dependencias): Promise<void> {
  const ahora = d.ahora ?? Date.now
  try {
    const documento = await d.leerDocumento()
    for (let intento = primerIntento; ; intento = 2) {
      const inicio = ahora()
      const margen = Math.max(d.limite - inicio, 0)
      // Proceso ya gastado por otra petición: que la app lo relance, sin pagar una llamada.
      if (primerIntento === 1 && intento === 1 && margen < MINIMO_PARA_EMPEZAR_MS) {
        return await d.fallar(MENSAJE.tiempo, true)
      }
      const r = await d.llamar(documento, AbortSignal.timeout(margen))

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

      await d
        .registrar({
          intento,
          resultado: problema ?? 'bien',
          tokensEntrada: r.tokensEntrada,
          tokensSalida: r.tokensSalida,
          duracionMs: ahora() - inicio,
        })
        .catch(() => {})

      if (escena) {
        await d.guardar(escena).catch(() => d.fallar(MENSAJE.guardar, false))
        return
      }
      const fallo = problema ?? 'esquema'
      if (!REINTENTABLE.has(fallo) || intento === 2) return await d.fallar(MENSAJE[fallo], false)
      if (d.limite - ahora() < MINIMO_PARA_REINTENTAR_MS) return await d.fallar(MENSAJE[fallo], true)
    }
  } catch {
    await d.fallar('No se ha podido leer la separata. Vuelve a intentarlo.', false).catch(() => {})
  }
}
