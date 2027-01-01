/** Dice las réplicas con las voces del navegador (speechSynthesis) y cubre sus fallos conocidos. */
import { claveDe, idiomaDe } from './voces'

export interface Dicho {
  texto: string
  /** Clave de la voz en este dispositivo. */
  voz: string
  velocidad: number
  tono: number
  /** Silencio antes de hablar. Lo aplica el motor. */
  pausaMs: number
}

/** Algunas voces en línea de Chrome se cortan a los 15 s: cada trozo dura bastante menos. */
const MAX_TROZO = 120
const VIGILAR_MS = 100
/** Las voces en línea pueden tardar en empezar. */
const ARRANQUE_MS = 12_000
const CALLADA_MS = 1000
/** Tras la última palabra de la que avisa la voz. */
const SIN_SENAL_MS = 5000
const LETRAS_POR_SEGUNDO = 12

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Duración aproximada. Una cifra se dice en varias sílabas. */
const duracionMs = (texto: string, velocidad: number) =>
  ((texto.length + 5 * (texto.match(/\d/g)?.length ?? 0)) / LETRAS_POR_SEGUNDO / velocidad) * 1000

/** Parte un texto largo por frases y, si una sigue siendo larga, por comas o palabras. */
export function trocear(texto: string, max = MAX_TROZO): string[] {
  const limpio = texto.replace(/[[\]*_]/g, ' ').replace(/\s+/g, ' ').trim()
  if (limpio.length <= max) return limpio ? [limpio] : []
  let trozos = [limpio]
  for (const corte of [/(.*?[.!?…]+["»”')]*)\s+/g, /(.*?[,;:])\s+/g, /(\S+)\s+/g]) {
    trozos = trozos.flatMap((t) => {
      if (t.length <= max) return [t]
      const juntos: string[] = []
      for (const parte of t.replace(corte, '$1\n').split('\n')) {
        const anterior = juntos.at(-1)
        if (anterior !== undefined && anterior.length + 1 + parte.length <= max) {
          juntos[juntos.length - 1] = `${anterior} ${parte}`
        } else juntos.push(parte)
      }
      return juntos
    })
  }
  return trozos
}

type Final = 'dicho' | 'mudo' | 'fallo'

export class Locutor {
  private orden = 0
  private cortar: (() => void) | null = null
  /** Se guarda la frase en curso: si el navegador la descarta, no avisa del final. */
  private enCurso: { frase: SpeechSynthesisUtterance; soltar: () => void } | null = null

  private get synth(): SpeechSynthesis {
    return window.speechSynthesis
  }

  /** Llamar dentro de un toque: el iPhone no deja hablar a la app hasta entonces. */
  desbloquear() {
    this.detener()
    const nada = new SpeechSynthesisUtterance(' ')
    nada.volume = 0
    this.synth.speak(nada)
  }

  /** true si se ha dicho entero; false si se ha cortado. Lanza si no puede sonar. */
  async reproducir(dicho: Dicho): Promise<boolean> {
    this.detener()
    const orden = this.orden
    const cortado = new Promise<false>((resolver) => {
      this.cortar = () => resolver(false)
    })
    return Promise.race([this.decir(dicho, () => orden === this.orden), cortado])
  }

  private async decir(dicho: Dicho, vigente: () => boolean): Promise<boolean> {
    await dormir(50) // hablar justo después de cancelar se pierde en algunos navegadores
    for (const trozo of trocear(dicho.texto)) {
      if (!vigente()) return false
      let final = await this.decirTrozo(trozo, dicho)
      if (final === 'mudo' && vigente()) {
        this.synth.cancel()
        await dormir(200)
        if (!vigente()) return false
        final = await this.decirTrozo(trozo, dicho)
      }
      if (!vigente()) return false
      if (final !== 'dicho') {
        this.synth.cancel()
        throw new Error('voz')
      }
    }
    return vigente()
  }

  /** No se fía de que llegue el aviso de fin: también mira si la voz sigue viva. */
  private decirTrozo(texto: string, { voz, velocidad, tono }: Dicho): Promise<Final> {
    const { synth } = this
    const elegida = synth.getVoices().find((v) => claveDe(v) === voz)
    if (!elegida) return Promise.resolve('fallo')
    return new Promise((resolver) => {
      const frase = new SpeechSynthesisUtterance(texto)
      frase.voice = elegida
      frase.lang = idiomaDe(elegida)
      frase.rate = velocidad
      frase.pitch = tono

      const esperada = duracionMs(texto, velocidad)
      const pedida = performance.now()
      let empezada = 0
      let senal = 0
      let palabras = 0
      let activaHasta = pedida
      const soltar = () => {
        clearInterval(reloj)
        frase.onstart = frase.onboundary = frase.onend = frase.onerror = null
        this.enCurso = null
      }
      const acabar = (final: Final) => {
        soltar()
        resolver(final)
      }
      /** El aviso de fin no ha llegado: se cierra para que el micro no oiga restos. */
      const cerrar = (final: Final) => {
        synth.cancel()
        acabar(final)
      }
      const viva = () => {
        senal = performance.now()
        empezada ||= senal
      }
      frase.onstart = viva
      frase.onboundary = () => {
        palabras++
        viva()
      }
      frase.onend = () => acabar('dicho')
      frase.onerror = () => acabar(empezada ? 'fallo' : 'mudo')

      const reloj = setInterval(() => {
        const ahora = performance.now()
        if (synth.speaking || synth.pending) activaHasta = ahora
        const callada = ahora - activaHasta > CALLADA_MS
        if (!empezada) {
          // Hay navegadores que tampoco avisan del principio.
          if (callada) cerrar(activaHasta - pedida > esperada / 2 ? 'dicho' : 'mudo')
          else if (ahora - pedida > ARRANQUE_MS + esperada) cerrar('mudo')
          return
        }
        if (callada && ahora - empezada > esperada) return cerrar('dicho')
        // Mientras avise de cada palabra, sigue sonando y no se corta.
        const margen = palabras > 1 ? SIN_SENAL_MS : 3000 + esperada * 1.8
        if (ahora - senal > margen) cerrar('dicho')
      }, VIGILAR_MS)

      this.enCurso = { frase, soltar }
      synth.speak(frase)
    })
  }

  detener() {
    this.orden++
    this.enCurso?.soltar()
    this.cortar?.()
    this.cortar = null
    this.synth?.cancel()
  }
}
