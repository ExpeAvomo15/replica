import type { Audio } from '../datos/tipos'
import { sePronuncia } from '../lib/replicas'
import type { Altavoz } from './altavoz'
import type { Micro } from './micro'
import { DetectorTurno } from './turno'

export interface Turno {
  lineaId: string
  texto: string
  /** Mi grabación, tras un silencio; null si me toca a mí. Sin audio, solo calla. */
  app: { audio: Audio | null; pausaMs: number } | null
}
export type Fase = 'app' | 'yo' | 'pausa' | 'fin'
export interface Situacion {
  indice: number
  fase: Fase
  aviso: string
}

const ENTRE_REPLICAS_MS = 450
/** "..." en boca de otro: un silencio, no un salto. */
const SILENCIO_MS = 900
/** Lo que tarda en apagarse el eco de la réplica. */
const ECO_MS = 250
const MUESTRA_MS = 50

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Lleva la escena de principio a fin. Cada orden nueva deja sin efecto la anterior. */
export class Motor {
  private orden = 0
  private indice = 0
  private readonly detector = new DetectorTurno()

  constructor(
    private readonly turnos: readonly Turno[],
    private readonly altavoz: Pick<Altavoz, 'reproducir' | 'detener'>,
    private readonly micro: Pick<Micro, 'escuchar' | 'volumen' | 'despertar'> | null,
    private readonly esperaMs: () => number,
    private readonly avisar: (s: Situacion) => void,
  ) {}

  private contar(fase: Fase, aviso = '') {
    this.avisar({ indice: this.indice, fase, aviso })
  }

  private parar(): number {
    this.orden++
    this.altavoz.detener()
    this.micro?.escuchar(false)
    return this.orden
  }

  async ir(indice: number): Promise<void> {
    const orden = this.parar()
    const vigente = () => orden === this.orden
    this.micro?.despertar()
    this.indice = Math.max(0, indice)
    for (let seguida = false; ; this.indice++) {
      const turno = this.turnos[this.indice]
      if (!turno) return this.contar('fin')
      if (turno.app) {
        this.contar('app')
        await dormir(Math.max(seguida ? ENTRE_REPLICAS_MS : 0, turno.app.pausaMs))
        if (!vigente()) return
        try {
          if (turno.app.audio) await this.altavoz.reproducir(turno.app.audio)
          else await dormir(SILENCIO_MS)
        } catch {
          if (vigente()) this.pausar('La grabación no ha podido sonar. Toca Seguir.')
          return
        }
        if (!vigente()) return
        seguida = true
      } else {
        this.contar('yo')
        await this.esperarme(turno.texto, vigente)
        if (!vigente()) return
        seguida = false
      }
    }
  }

  /** Sin micro no termina solo: se avanza con "Sigue". */
  private async esperarme(texto: string, vigente: () => boolean) {
    const { micro } = this
    await dormir(ECO_MS)
    if (!vigente()) return
    if (micro && !sePronuncia(texto)) return dormir(SILENCIO_MS) // "...": solo callar
    micro?.escuchar(true)
    this.detector.empezar(texto)
    let antes = performance.now()
    for (;;) {
      await dormir(MUESTRA_MS)
      if (!vigente()) return
      const ahora = performance.now()
      if (micro && this.detector.medir(micro.volumen(), ahora - antes, this.esperaMs())) break
      antes = ahora
    }
    micro?.escuchar(false)
  }

  sigue() {
    void this.ir(this.indice + 1)
  }

  pausar(aviso = '') {
    this.parar()
    this.contar('pausa', aviso)
  }

  reanudar() {
    void this.ir(this.indice)
  }

  /** Repite la réplica actual; si me toca a mí, desde la que me da el pie. */
  repetir() {
    const anterior = this.indice - 1
    const conPie = this.turnos[this.indice]?.app === null && this.turnos[anterior]?.app
    void this.ir(conPie ? anterior : Math.min(this.indice, this.turnos.length - 1))
  }

  cerrar() {
    this.parar()
  }
}
