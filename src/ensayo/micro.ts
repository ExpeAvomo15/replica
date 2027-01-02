/** El micro: graba mis réplicas y, en el ensayo, solo mide el volumen. Nada se envía. */
import { sesionDeAudio } from './altavoz'

/** Sigue grabando un poco tras "Parar", para no comerse la última sílaba. */
const COLA_MS = 200
const ARRANQUE_MS = 1000

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export interface Toma {
  parar: () => Promise<Blob>
  cancelar: () => void
}

export class Micro {
  private readonly datos: Float32Array<ArrayBuffer>
  private constructor(
    private readonly contexto: AudioContext,
    private readonly flujo: MediaStream,
    private readonly fuente: MediaStreamAudioSourceNode,
    private readonly analizador: AnalyserNode,
  ) {
    this.datos = new Float32Array(analizador.fftSize)
  }

  /** Llamar dentro de un toque. null si no hay micro o no se da permiso. */
  static async abrir(contexto: AudioContext): Promise<Micro | null> {
    try {
      // Safari: que el sonido siga saliendo por el altavoz con el micro abierto.
      sesionDeAudio('play-and-record')
      const flujo = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      const analizador = contexto.createAnalyser()
      analizador.fftSize = 2048
      const fuente = contexto.createMediaStreamSource(flujo)
      fuente.connect(analizador)
      const micro = new Micro(contexto, flujo, fuente, analizador)
      micro.escuchar(false)
      return micro
    } catch {
      sesionDeAudio('playback')
      return null
    }
  }

  get vivo() {
    return this.flujo.getAudioTracks().some((t) => t.readyState === 'live')
  }

  /** Mientras suena una grabación, el micro está desactivado. */
  escuchar(si: boolean) {
    for (const t of this.flujo.getAudioTracks()) t.enabled = si
    if (si) this.despertar()
  }

  /** Tras una llamada o un cambio de app, Safari deja el audio suspendido. */
  despertar() {
    if (this.contexto.state !== 'running') void this.contexto.resume().catch(() => {})
  }

  volumen(): number {
    if (this.contexto.state !== 'running') {
      this.despertar()
      return 0
    }
    this.analizador.getFloatTimeDomainData(this.datos)
    let suma = 0
    for (const v of this.datos) suma += v * v
    return Math.sqrt(suma / this.datos.length)
  }

  /** Empieza una toma. Cuando se resuelve, ya está grabando. */
  async grabar(): Promise<Toma> {
    this.escuchar(true)
    // Cada navegador usa su formato: lo que él graba, él lo sabe leer.
    const grabadora = new MediaRecorder(this.flujo, { audioBitsPerSecond: 128_000 })
    const trozos: Blob[] = []
    grabadora.ondataavailable = (e) => void trozos.push(e.data)
    const parada = new Promise<void>((r) => {
      grabadora.onstop = () => r()
    })
    const empezada = new Promise<void>((r) => {
      grabadora.onstart = () => r()
    })
    grabadora.start()
    await Promise.race([empezada, dormir(ARRANQUE_MS)])
    return {
      parar: async () => {
        await dormir(COLA_MS)
        if (grabadora.state !== 'inactive') grabadora.stop()
        await parada
        this.escuchar(false)
        return new Blob(trozos, { type: grabadora.mimeType })
      },
      cancelar: () => {
        if (grabadora.state !== 'inactive') grabadora.stop()
        this.escuchar(false)
      },
    }
  }

  cerrar() {
    for (const t of this.flujo.getTracks()) t.stop()
    this.fuente.disconnect()
    sesionDeAudio('playback')
  }
}
