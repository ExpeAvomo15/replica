import { EscenaSchema } from './esquema.ts'
import type { Escena } from './esquema.ts'
import { etiquetas } from '../_compartido/audio.ts'
import { crearBuscador } from './literal.ts'

export type Motivo = 'esquema' | 'sin_dialogo' | 'no_literal'
export class EscenaNoValida extends Error {
  readonly motivo: Motivo
  constructor(motivo: Motivo) {
    super(motivo)
    this.motivo = motivo
  }
}

const MAX_PERSONAJES = 100
const MAX_LINEAS = 900

const MARCA =
  /\s*\((?:v\.?\s?o\.?|o\.?\s?s\.?|o\.?\s?c\.?|off|en off|voz en off|cont(?:\.|'d|’d|inúa|inua|inuación)?|m[aá]s|more)\s*\)\s*$/i

/** "CARLOS (V.O.)" y "CARLOS (CONT.)" son CARLOS. */
export function quitarMarcas(nombre: string): string {
  let limpio = nombre.trim()
  while (MARCA.test(limpio)) limpio = limpio.replace(MARCA, '')
  return limpio.replace(/\s+/g, ' ').trim()
}

const clave = (nombre: string) =>
  nombre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const recortar = (texto: string | null, max: number) => texto?.trim().slice(0, max) || null

/**
 * Comprueba la respuesta aunque venga de una salida estructurada y la deja
 * lista para guardar. `original` solo existe en texto pegado: entonces cada
 * diálogo tiene que estar en él, y se guarda copiado del propio original.
 */
export function validarEscena(respuesta: unknown, original: string | null): Escena {
  const leida = EscenaSchema.safeParse(respuesta)
  if (!leida.success) throw new EscenaNoValida('esquema')
  const { personajes, lineas, resumen } = leida.data

  if (!lineas.some((l) => l.tipo === 'dialogo')) throw new EscenaNoValida('sin_dialogo')
  if (personajes.length > MAX_PERSONAJES || lineas.length > MAX_LINEAS) {
    throw new EscenaNoValida('esquema')
  }

  // Une variantes del mismo nombre que Claude haya dejado separadas.
  const unicos: Escena['personajes'] = []
  const destino = personajes.map((p) => {
    const nombre = quitarMarcas(p.nombre)
    if (!nombre || nombre.length > 200) throw new EscenaNoValida('esquema')
    const ya = unicos.findIndex((u) => clave(u.nombre) === clave(nombre))
    if (ya !== -1) return ya
    return (
      unicos.push({
        nombre,
        sexo: p.sexo,
        edad: recortar(p.edad, 200),
        caracter: recortar(p.caracter, 2000),
        relacion: recortar(p.relacion, 2000),
        acento: recortar(p.acento, 200),
      }) - 1
    )
  })

  const buscar = original === null ? null : crearBuscador(original)
  const limpias = lineas.map((l): Escena['lineas'][number] => {
    const texto = l.texto.trim()
    if (!texto || texto.length > 20_000) throw new EscenaNoValida('esquema')
    const esDialogo = l.tipo === 'dialogo'
    const literal = buscar ? buscar(texto) : texto
    if (esDialogo && literal === null) throw new EscenaNoValida('no_literal')
    const quienes = l.personajes.map((i) => {
      const d = destino[i]
      if (d === undefined) throw new EscenaNoValida('esquema')
      return d
    })
    return {
      tipo: l.tipo,
      personajes: esDialogo ? [...new Set(quienes)] : [],
      acotacion: esDialogo ? recortar(l.acotacion, 2000) : null,
      texto: literal ?? texto,
      direccion: esDialogo ? etiquetas(l.direccion).join(', ') || null : null,
    }
  })

  return { personajes: unicos, lineas: limpias, resumen: resumen.trim().slice(0, 4000) }
}
