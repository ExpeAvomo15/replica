import { sinTildes } from '../_compartido/audio.ts'

export type Genero = 'mujer' | 'hombre'
type Franja = 'young' | 'middle' | 'old'

/** Lo que se usa de cada voz de la biblioteca de ElevenLabs. */
export interface Voz {
  voice_id: string
  name: string
  gender?: string | null
  age?: string | null
  accent?: string | null
  locale?: string | null
  use_case?: string | null
  rate?: number | null
  usage_character_count_1y?: number | null
}

export interface Papel {
  genero: Genero
  edad: string | null
  acento: string | null
}

/** "unos 40", "adolescente", "70 años" → franja de edad de la biblioteca. */
export function franjaDeEdad(edad: string | null): Franja {
  const t = sinTildes(edad ?? '')
  const anios = Number(/\d+/.exec(t)?.[0] ?? NaN)
  if (!Number.isNaN(anios)) return anios < 35 ? 'young' : anios < 60 ? 'middle' : 'old'
  if (/mayor|ancian|viej|abuel|jubilad/.test(t)) return 'old'
  if (/nin|adolesc|joven|veinte|chic/.test(t)) return 'young'
  return 'middle'
}

const PAISES: [RegExp, string][] = [
  [/argentin|porten/, 'es-AR'],
  [/mexican|mejican/, 'es-MX'],
  [/colombian/, 'es-CO'],
  [/chilen/, 'es-CL'],
  [/peruan/, 'es-PE'],
  [/venezolan/, 'es-VE'],
  [/cuban/, 'es-CU'],
]
/** España salvo que la separata pida otro acento de habla hispana. */
export const localeDe = (acento: string | null) =>
  PAISES.find(([patron]) => patron.test(sinTildes(acento ?? '')))?.[1] ?? 'es-ES'

const franjaDeVoz = (v: Voz): Franja =>
  /old/.test(v.age ?? '') ? 'old' : /young/.test(v.age ?? '') ? 'young' : 'middle'
/** Actor, no locutor: primero voces de conversación y de personaje. */
const NATURAL = /conversational|character|social|entertainment/
const LOCUTOR = /advert|news|informative|narrat/

/** De más a menos adecuada. Nunca cambia el género. */
export function ordenarVoces(voces: readonly Voz[], papel: Papel): Voz[] {
  const genero = papel.genero === 'mujer' ? 'female' : 'male'
  const locale = localeDe(papel.acento)
  const franja = franjaDeEdad(papel.edad)
  const puntos = (v: Voz) => {
    const deAqui =
      v.locale === locale || (locale === 'es-ES' && /peninsular|castil/i.test(v.accent ?? ''))
    const edad = franjaDeVoz(v)
    const uso = v.use_case ?? ''
    return (
      (deAqui ? 100 : 0) +
      (edad === franja ? 40 : edad === 'middle' || franja === 'middle' ? 15 : 0) +
      (NATURAL.test(uso) ? 20 : LOCUTOR.test(uso) ? 0 : 10) +
      Math.min(Math.log10((v.usage_character_count_1y ?? 0) + 1), 9)
    )
  }
  const vistas = new Set<string>()
  return voces
    .filter((v) => {
      // Las voces con tarifa propia cuestan más: fuera.
      if (v.gender !== genero || (v.rate ?? 1) > 1 || vistas.has(v.voice_id)) return false
      vistas.add(v.voice_id)
      return true
    })
    .sort((a, b) => puntos(b) - puntos(a) || a.voice_id.localeCompare(b.voice_id))
}

/** La siguiente a la actual que no tenga otro personaje; da la vuelta al llegar al final. */
export function siguienteVoz(
  ordenadas: readonly Voz[],
  actual: string | null,
  ocupadas: ReadonlySet<string>,
): Voz | null {
  const desde = ordenadas.findIndex((v) => v.voice_id === actual) + 1
  const vuelta = [...ordenadas.slice(desde), ...ordenadas.slice(0, desde)]
  return vuelta.find((v) => v.voice_id !== actual && !ocupadas.has(v.voice_id)) ?? null
}
