/** Deja una toma lista para el ensayo: sin silencios en los extremos y al mismo volumen. */
import type { Audio } from '../datos/tipos'
import { ErrorVisible } from '../lib/errores'

const TRAMO_S = 0.01
/** Aire que se deja alrededor de la voz: ahí caben una "s" o una "t" flojas. */
const ANTES_S = 0.15
const DESPUES_S = 0.25
/** Un golpe suelto dura menos: no cuenta como voz. */
const TRAMOS_SEGUIDOS = 3
/** Por debajo de esto no hay nadie hablando. */
const VOZ_MINIMA = 0.001
const VOLUMEN_OBJETIVO = 0.1
const GANANCIA_MAXIMA = 30
const FUNDIDO_S = 0.005

const energia = (m: Float32Array, desde: number, hasta: number) => {
  let suma = 0
  for (let i = desde; i < hasta; i++) suma += m[i]! * m[i]!
  return suma
}

/** Redondea los picos en vez de bajar la frase entera. */
const suavizar = (x: number) => {
  const a = Math.abs(x)
  return a <= 0.7 ? x : Math.sign(x) * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3))
}

export function prepararAudio(muestras: Float32Array, frecuencia: number): Audio {
  const tramo = Math.max(1, Math.round(frecuencia * TRAMO_S))
  const volumenes: number[] = []
  for (let i = 0; i + tramo <= muestras.length; i += tramo) {
    volumenes.push(Math.sqrt(energia(muestras, i, i + tramo) / tramo))
  }
  const orden = [...volumenes].sort((a, b) => a - b)
  const ruido = orden[Math.floor(orden.length * 0.1)] ?? 0
  const voz = orden[Math.floor(orden.length * 0.95)] ?? 0
  const soloRuido = voz < ruido * 2 && voz < 0.01
  // Manda el ruido de la sala, pero nunca tanto como para dar por silencio una voz floja.
  const umbral = Math.max(Math.min(ruido * 2.5, voz * 0.08), voz * 0.01)
  const suena = volumenes.map((v) => v > umbral)
  const seguidos = (i: number) => suena.slice(i, i + TRAMOS_SEGUIDOS).every(Boolean)

  let primero = 0
  const ultimoInicio = volumenes.length - TRAMOS_SEGUIDOS
  while (primero <= ultimoInicio && !seguidos(primero)) primero++
  if (voz < VOZ_MINIMA || soloRuido || primero > ultimoInicio) {
    throw new ErrorVisible('No se te ha oído. Acércate al micro y repite la frase.')
  }
  let ultimo = ultimoInicio
  while (!seguidos(ultimo)) ultimo--

  const desde = Math.max(0, primero * tramo - Math.round(ANTES_S * frecuencia))
  const hasta = Math.min(
    muestras.length,
    (ultimo + TRAMOS_SEGUIDOS) * tramo + Math.round(DESPUES_S * frecuencia),
  )

  // El volumen se mide solo donde hay voz: las pausas no lo falsean.
  const conVoz = volumenes.filter((v, i) => i >= primero && v > voz * 0.1)
  const medio = Math.sqrt(conVoz.reduce((s, v) => s + v * v, 0) / conVoz.length)
  const ganancia = Math.min(VOLUMEN_OBJETIVO / medio, GANANCIA_MAXIMA)

  const salida = new Int16Array(hasta - desde)
  const fundido = Math.max(1, Math.round(FUNDIDO_S * frecuencia))
  for (let i = 0; i < salida.length; i++) {
    const borde = Math.min(1, i / fundido, (salida.length - 1 - i) / fundido)
    salida[i] = Math.round(suavizar(muestras[desde + i]! * ganancia) * borde * 32767)
  }
  return { muestras: salida, frecuencia }
}
