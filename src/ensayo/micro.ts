/** Mide el volumen de mi voz en el propio dispositivo. No graba ni envía nada. */
export class Micro {
  private readonly datos: Float32Array<ArrayBuffer>
  private constructor(
    private readonly contexto: AudioContext,
    private readonly flujo: MediaStream,
    private readonly analizador: AnalyserNode,
  ) {
    this.datos = new Float32Array(analizador.fftSize)
  }

  /** Llamar dentro de un toque. null si no hay micro o no se da permiso. */
  static async abrir(): Promise<Micro | null> {
    let contexto: AudioContext | null = null
    try {
      contexto = new AudioContext()
      void contexto.resume()
      // Safari: que el sonido siga saliendo por el altavoz con el micro abierto.
      const sesion = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
      if (sesion) sesion.type = 'play-and-record'
      const flujo = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      const analizador = contexto.createAnalyser()
      analizador.fftSize = 2048
      contexto.createMediaStreamSource(flujo).connect(analizador)
      const micro = new Micro(contexto, flujo, analizador)
      micro.escuchar(false)
      return micro
    } catch {
      void contexto?.close().catch(() => {})
      return null
    }
  }

  get vivo() {
    return this.flujo.getAudioTracks().some((t) => t.readyState === 'live')
  }

  /** Mientras suena la réplica, el micro está desactivado. */
  escuchar(si: boolean) {
    for (const t of this.flujo.getAudioTracks()) t.enabled = si
    if (si) this.despertar() // en iPhone, la voz de la app puede dejarlo suspendido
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

  cerrar() {
    for (const t of this.flujo.getTracks()) t.stop()
    void this.contexto.close().catch(() => {})
    const sesion = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
    if (sesion) sesion.type = 'auto'
  }
}
