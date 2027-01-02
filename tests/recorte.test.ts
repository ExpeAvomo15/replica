import { expect, it } from 'vitest'
import { prepararAudio } from '../src/ensayo/recorte'

const HZ = 48_000
/** Azar repetible. */
function azar() {
  let s = 1
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1
}
/** Tramos [segundos, volumen] de tono, sobre un ruido de sala. */
function toma(tramos: [number, number][], ruido = 0.001): Float32Array {
  const r = azar()
  return Float32Array.from(
    tramos.flatMap(([s, v]) =>
      Array.from({ length: Math.round(s * HZ) }, (_, i) => v * Math.sin(i * 0.03) + ruido * r()),
    ),
  )
}
const segundos = (m: Int16Array) => m.length / HZ
/** Volumen del centro, en la parte con voz. */
const volumen = (m: Int16Array, desde = 0.2, hasta = 0.5) => {
  const parte = m.slice(desde * HZ, hasta * HZ)
  return Math.sqrt(parte.reduce((s, v) => s + (v / 32768) ** 2, 0) / parte.length)
}

it('quita el silencio de los extremos y deja aire alrededor de la voz', () => {
  const { muestras, frecuencia } = prepararAudio(toma([[2, 0], [1, 0.2], [3, 0]]), HZ)
  expect(frecuencia).toBe(HZ)
  expect(segundos(muestras)).toBeCloseTo(0.15 + 1 + 0.25, 1)
})

it('no se come un principio ni un final flojos, ni una pausa dramática', () => {
  const floja = toma([[1, 0], [0.2, 0.012], [0.8, 0.2], [2, 0], [0.8, 0.2], [0.3, 0.012], [1, 0]])
  const { muestras } = prepararAudio(floja, HZ)
  expect(segundos(muestras)).toBeCloseTo(0.15 + 0.2 + 0.8 + 2 + 0.8 + 0.3 + 0.25, 1)
})

it('si empiezo a hablar sin esperar, no quita nada de voz', () => {
  const { muestras } = prepararAudio(toma([[1.5, 0.2]]), HZ)
  expect(segundos(muestras)).toBeCloseTo(1.5, 1)
})

it('un golpe suelto al tocar "Parar" no cuenta como voz', () => {
  const { muestras } = prepararAudio(toma([[1, 0], [1, 0.2], [2, 0], [0.015, 0.5], [0.1, 0]]), HZ)
  expect(segundos(muestras)).toBeLessThan(1.6)
})

it('iguala un susurro y un grito, sin saturar', () => {
  const susurro = prepararAudio(toma([[0.5, 0], [1, 0.01], [0.5, 0]], 0.0003), HZ).muestras
  const grito = prepararAudio(toma([[0.5, 0], [1, 0.9], [0.5, 0]]), HZ).muestras
  expect(volumen(susurro)).toBeCloseTo(0.1, 2)
  expect(volumen(grito)).toBeCloseTo(0.1, 2)
  const picos = toma([[0.5, 0], [1, 0.02], [0.02, 0.9], [1, 0.02], [0.5, 0]])
  expect(Math.max(...prepararAudio(picos, HZ).muestras)).toBeLessThan(32767)
})

it('si no se ha oído nada, lo dice', () => {
  for (const nada of [new Float32Array(0), new Float32Array(HZ), toma([[2, 0]], 0.0005), toma([[2, 0]], 0.005)]) {
    expect(() => prepararAudio(nada, HZ)).toThrow('No se te ha oído')
  }
})
