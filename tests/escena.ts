import type { Separata } from '../src/datos/tipos'

/** Escena inventada para las pruebas. No es una separata real. */
export const ESCENA = `INT. FARO ABANDONADO - NOCHE

NEREA
¿Oyes eso? La sirena lleva apagada veinte años.

BRUNO
Entonces alguien ha subido antes que nosotros.

NEREA
O nunca llegó a bajar.`

export const ANA = '11111111-1111-4111-8111-111111111111'
export const LEO = '22222222-2222-4222-8222-222222222222'
export const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

export const pdfDePrueba = (nombre = 'el_faro.pdf') =>
  new File(['%PDF-1.4\n% escena inventada\n%%EOF'], nombre, { type: 'application/pdf' })

export function separata(cambios: Partial<Separata> = {}): Separata {
  return {
    id: ID,
    user_id: ANA,
    titulo: 'El faro',
    proyecto: 'Corto inventado',
    fecha_limite: null,
    tipo_origen: 'texto',
    ruta_archivo: null,
    texto_original: ESCENA,
    estado: 'subida',
    mensaje_error: null,
    creada_en: '2027-01-01T10:00:00Z',
    actualizada_en: '2027-01-01T10:00:00Z',
    mi_personaje_id: null,
    resumen: null,
    analisis_id: null,
    analisis_iniciado_en: null,
    analisis_intento: 0,
    analisis_reintentar: false,
    ...cambios,
  }
}
