/** Reproduce los audios. Usa siempre los mismos <audio>, activados con un toque (Safari). */
export interface Sonido {
  url: string
  velocidad: number
}

/** Un instante de silencio en WAV, para activar el sonido dentro del toque. */
function silencio(): string {
  const muestras = 400
  const d = new DataView(new ArrayBuffer(44 + muestras))
  const texto = (en: number, t: string) => [...t].forEach((c, i) => d.setUint8(en + i, c.charCodeAt(0)))
  texto(0, 'RIFF')
  d.setUint32(4, 36 + muestras, true)
  texto(8, 'WAVEfmt ')
  d.setUint32(16, 16, true)
  d.setUint16(20, 1, true)
  d.setUint16(22, 1, true)
  d.setUint32(24, 8000, true)
  d.setUint32(28, 8000, true)
  d.setUint16(32, 1, true)
  d.setUint16(34, 8, true)
  texto(36, 'data')
  d.setUint32(40, muestras, true)
  for (let i = 0; i < muestras; i++) d.setUint8(44 + i, 128)
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...new Uint8Array(d.buffer)))}`
}

function aplicarVelocidad(el: HTMLAudioElement, velocidad: number) {
  el.preservesPitch = true
  ;(el as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true
  el.defaultPlaybackRate = velocidad
  el.playbackRate = velocidad
}

export class Locutor {
  private elementos: HTMLAudioElement[] = []
  private cortar: (() => void) | null = null

  /** Llamar dentro de un toque. `voces`: cuántas pueden sonar a la vez. */
  desbloquear(voces = 1) {
    this.detener()
    while (this.elementos.length < voces) this.elementos.push(new Audio())
    for (const el of this.elementos) {
      el.src = silencio()
      el.play().catch(() => {}) // si no se puede, fallará al reproducir y se avisará
    }
  }

  /** true si ha sonado entero; false si se ha cortado. Lanza si no puede sonar. */
  async reproducir(sonidos: Sonido[]): Promise<boolean> {
    this.detener()
    const cortado = new Promise<false>((resolver) => {
      this.cortar = () => resolver(false)
    })
    const enteros = sonidos.map(({ url, velocidad }, i) => {
      const el = (this.elementos[i] ??= new Audio())
      return new Promise<void>((resolver, rechazar) => {
        el.onended = () => resolver()
        el.onerror = () => rechazar(new Error('audio'))
        el.src = url
        aplicarVelocidad(el, velocidad)
        el.play().catch((e: unknown) => {
          if ((e as Error).name !== 'AbortError') rechazar(e)
        })
      })
    })
    return Promise.race([Promise.all(enteros).then(() => true), cortado])
  }

  cambiarVelocidad(velocidad: number) {
    for (const el of this.elementos) aplicarVelocidad(el, velocidad)
  }

  detener() {
    for (const el of this.elementos) {
      el.onended = null
      el.onerror = null
      el.pause()
    }
    this.cortar?.()
    this.cortar = null
  }
}
