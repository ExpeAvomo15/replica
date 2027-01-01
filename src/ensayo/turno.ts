/** Decide cuándo he terminado mi frase, solo con el volumen del micro. */

/** Quien habla deprisa dice unos 20 caracteres por segundo. */
const CARACTERES_POR_SEGUNDO = 20
/** Parte de la frase que tiene que haber sonado para dar paso sin esperar más. */
const PARTE_MINIMA = 0.85
/** Si se ha oído poco, hace falta hasta este silencio de más: será una pausa. */
const ESPERA_EXTRA_MS = 5000
const VOZ_MINIMA_MS = 150
/** Huecos entre sílabas: no cuentan como silencio. */
const COLA_MS = 120
const UMBRAL_MINIMO = 0.006
const UMBRAL_INICIAL = 0.015
const MUESTRAS_RUIDO = 160

export const vozEsperadaMs = (texto: string) =>
  Math.max(VOZ_MINIMA_MS, (texto.trim().length / CARACTERES_POR_SEGUNDO) * 1000 * PARTE_MINIMA)

export class DetectorTurno {
  /** Volúmenes recientes, de todos mis turnos: los más bajos son el ruido de la sala. */
  private volumenes: number[] = []
  private esperada = 0
  private hablado = 0
  private silencio = 0

  empezar(texto: string) {
    this.esperada = vozEsperadaMs(texto)
    this.hablado = 0
    this.silencio = 0
  }

  private umbral(): number {
    if (this.volumenes.length < 20) return UMBRAL_INICIAL
    const orden = [...this.volumenes].sort((a, b) => a - b)
    return Math.max(UMBRAL_MINIMO, orden[Math.floor(orden.length * 0.1)]! * 3)
  }

  /** Una medida del volumen cada `ms`. Devuelve true cuando toca dar paso. */
  medir(volumen: number, ms: number, esperaMs: number): boolean {
    const hayVoz = volumen > this.umbral()
    this.volumenes.push(volumen)
    if (this.volumenes.length > MUESTRAS_RUIDO) this.volumenes.shift()

    if (hayVoz) {
      this.hablado += ms
      this.silencio = 0
      return false
    }
    this.silencio += ms
    if (this.silencio <= COLA_MS) this.hablado += ms
    if (this.hablado < VOZ_MINIMA_MS + COLA_MS) return false
    const falta = Math.max(0, 1 - this.hablado / this.esperada)
    return this.silencio >= esperaMs + falta * ESPERA_EXTRA_MS
  }
}
