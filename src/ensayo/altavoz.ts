/** Hace sonar mis grabaciones. Un solo contexto de audio, compartido con el micro. */
import type { Audio } from '../datos/tipos'

const VIGILAR_MS = 100
/** Tras una llamada o un cambio de app, el audio puede tardar en volver. */
const DESPERTAR_MS = 1500
const PARADO_MS = 1000
const LATENCIA_MAXIMA_S = 0.5

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

type Sesion = 'auto' | 'playback' | 'play-and-record'
/** Safari: suena por el altavoz aunque el iPhone esté en silencio o el micro abierto. */
const sesion = () => (navigator as Navigator & { audioSession?: { type: string } }).audioSession
export function sesionDeAudio(tipo: Sesion) {
  const actual = sesion()
  if (actual) actual.type = tipo
}

export class Altavoz {
  private actual: AudioContext | null = null
  private orden = 0
  private cortar: (() => void) | null = null

  get contexto(): AudioContext {
    if (!this.actual || this.actual.state === 'closed') this.actual = new AudioContext()
    return this.actual
  }

  /** Llamar dentro de un toque: el iPhone no deja sonar a la app hasta entonces. */
  desbloquear() {
    if (sesion()?.type !== 'play-and-record') sesionDeAudio('playback') // no cortar el micro
    const { contexto } = this
    void contexto.resume().catch(() => {})
    const nada = contexto.createBufferSource()
    nada.buffer = contexto.createBuffer(1, 1, contexto.sampleRate)
    nada.connect(contexto.destination)
    nada.start()
  }

  /** Convierte lo grabado en muestras de un solo canal. */
  async decodificar(toma: Blob): Promise<{ muestras: Float32Array; frecuencia: number }> {
    const audio = await this.contexto.decodeAudioData(await toma.arrayBuffer())
    const muestras = new Float32Array(audio.length)
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const canal = audio.getChannelData(c)
      for (let i = 0; i < muestras.length; i++) muestras[i]! += canal[i]! / audio.numberOfChannels
    }
    return { muestras, frecuencia: audio.sampleRate }
  }

  /** true si ha sonado entera; false si se ha cortado. Lanza si no puede sonar. */
  async reproducir({ muestras, frecuencia }: Audio): Promise<boolean> {
    this.detener()
    const orden = this.orden
    const { contexto } = this
    if (contexto.state !== 'running') {
      await Promise.race([contexto.resume().catch(() => {}), dormir(DESPERTAR_MS)])
      if (orden !== this.orden) return false
      if ((contexto.state as AudioContextState) !== 'running') throw new Error('audio')
    }
    const audio = contexto.createBuffer(1, muestras.length, frecuencia)
    const canal = audio.getChannelData(0)
    for (let i = 0; i < canal.length; i++) canal[i] = muestras[i]! / 32768
    const fuente = contexto.createBufferSource()
    fuente.buffer = audio
    fuente.connect(contexto.destination)
    // Lo que tarda en oírse de verdad, por ejemplo con auriculares Bluetooth.
    const latencia = Math.min(contexto.outputLatency || 0, LATENCIA_MAXIMA_S)

    return new Promise((resolver, rechazar) => {
      const duracionMs = (audio.duration + latencia) * 1000
      const pedida = performance.now()
      let activa = pedida
      const soltar = () => {
        clearInterval(reloj)
        clearTimeout(cierre)
        fuente.onended = null
        fuente.disconnect()
        this.cortar = null
      }
      const acabar = (entera: boolean) => {
        soltar()
        resolver(entera)
      }
      let cierre: ReturnType<typeof setTimeout> | undefined
      // No se fía solo del aviso de fin: si el sistema para el audio, no llega.
      const reloj = setInterval(() => {
        const ahora = performance.now()
        if (contexto.state === 'running') activa = ahora
        if (ahora - activa > PARADO_MS || ahora - pedida > duracionMs + 4000) {
          soltar()
          rechazar(new Error('audio'))
        }
      }, VIGILAR_MS)
      fuente.onended = () => {
        cierre = setTimeout(() => acabar(true), latencia * 1000)
      }
      this.cortar = () => {
        fuente.stop()
        acabar(false)
      }
      fuente.start()
    })
  }

  detener() {
    this.orden++
    this.cortar?.()
  }

  cerrar() {
    this.detener()
    void this.actual?.close().catch(() => {})
    this.actual = null
    sesionDeAudio('auto')
  }
}
