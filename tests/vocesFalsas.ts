/** Un speechSynthesis de mentira, con los nombres que dan Edge y Windows de verdad. */
type Voz = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'voiceURI'>
export const voz = (name: string, lang: string, localService: boolean, voiceURI = name): Voz => ({
  name, lang, localService, voiceURI,
})
export const EDGE: Voz[] = [
  voz('Microsoft Helena - Spanish (Spain)', 'es-ES', true),
  voz('Microsoft Laura - Spanish (Spain)', 'es-ES', true),
  voz('Microsoft Pablo - Spanish (Spain)', 'es-ES', true),
  voz('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false),
  voz('Microsoft Dalia Online (Natural) - Spanish (Mexico)', 'es-MX', false),
  voz('Microsoft Jorge Online (Natural) - Spanish (Mexico)', 'es-MX', false),
  voz('Microsoft Elvira Online (Natural) - Spanish (Spain)', 'es-ES', false),
  voz('Microsoft Álvaro Online (Natural) - Spanish (Spain)', 'es-ES', false),
  voz('Microsoft Ximena Online (Natural) - Spanish (Spain)', 'es-ES', false),
]

export class Frase {
  voice: Voz | null = null
  lang = ''
  rate = 1
  pitch = 1
  volume = 1
  onstart: (() => void) | null = null
  onboundary: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  text: string
  constructor(text: string) {
    this.text = text
  }
}
type Actuar = (frase: Frase, synth: { speaking: boolean }) => void
/** Lo normal: empieza, acaba y avisa de las dos cosas. */
const normal: Actuar = (frase, synth) => {
  setTimeout(() => frase.onstart?.(), 2)
  setTimeout(() => {
    synth.speaking = false
    frase.onend?.()
  }, 8)
}

export function instalarVoces(iniciales: Voz[], actuar: Actuar = normal) {
  let voces = iniciales
  const frases: Frase[] = []
  const eventos = new EventTarget()
  const synth = Object.assign(eventos, {
    speaking: false,
    pending: false,
    cancelaciones: 0,
    getVoices: () => voces,
    speak(frase: Frase) {
      frases.push(frase)
      if (!frase.text.trim()) return
      synth.speaking = true
      actuar(frase, synth)
    },
    cancel() {
      synth.speaking = false
      synth.cancelaciones++
    },
  })
  Object.assign(globalThis.window ?? Object.assign(globalThis, { window: globalThis }), {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: Frase,
  })
  return {
    synth,
    frases: () => frases.filter((f) => f.text.trim()),
    dichas: () => frases.map((f) => f.text).filter((t) => t.trim()),
    llegan(nuevas: Voz[]) {
      voces = nuevas
      eventos.dispatchEvent(new Event('voiceschanged'))
    },
  }
}
