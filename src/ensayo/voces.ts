/** Las voces en español de este dispositivo y cuál le toca a cada personaje. */
export type Genero = 'mujer' | 'hombre'
export interface Voz {
  clave: string
  nombre: string
  idioma: string
  /** null: sin identificar. La API no lo dice y no se inventa. */
  genero: Genero | null
  /** true: en el dispositivo. false: el texto se manda a Microsoft o Google. */
  local: boolean
  calidad: number
}
type VozNavegador = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'voiceURI' | 'localService'>

const sinTildes = (texto: string) =>
  texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Android escribe "es_ES" o "spa_ESP". */
export function idiomaDe(v: Pick<VozNavegador, 'lang'>): string {
  const [lengua = '', region = ''] = v.lang.split(/[-_]/)
  const es = /^(es|spa)$/i.test(lengua) ? 'es' : lengua.toLowerCase()
  const pais = region.toUpperCase().replace(/^ESP$/, 'ES')
  return pais ? `${es}-${pais}` : es
}
export const claveDe = (v: Pick<VozNavegador, 'voiceURI' | 'lang'>) => `${v.voiceURI}|${v.lang}`

const lista = (nombres: string) => new Set(nombres.split(' '))
/** Edge, Windows y Apple. Contrastada con la lista pública readium/speech. */
const MUJERES = lista(
  'elvira ximena helena laura abril estrella irene laia lia triana vera isidora ' +
    'dalia beatriz candela carlota larissa marina nuria renata sabina paulina angelica ' +
    'elena sofia catalina salome maria belkys ramona andrea teresa marta karla yolanda ' +
    'margarita camila karina tania lorena paloma valentina paola ' +
    'monica marisol isabela francisca jimena soledad flo sandy shelley grandma abuela',
)
const HOMBRES = lista(
  'alvaro pablo arnau dario elias nil saul teo tristan ' +
    'jorge cecilio gerardo liberto luciano pelayo yago raul juan ' +
    'tomas marcelo lorenzo gonzalo manuel emilio luis javier andres carlos federico ' +
    'roberto alex victor mario rodrigo alonso mateo sebastian diego ' +
    'eddy reed rocko grandpa abuelo',
)
/** Voces de Google en Android, por su código. */
const CODIGOS: Record<string, Genero> = {
  'es-es-x-eea': 'mujer', 'es-es-x-eec': 'mujer', 'es-es-x-eed': 'hombre',
  'es-es-x-eee': 'mujer', 'es-es-x-eef': 'hombre',
  'es-us-x-esc': 'mujer', 'es-us-x-sfb': 'mujer', 'es-us-x-esd': 'hombre',
  'es-us-x-esf': 'hombre',
}
/** Voces de Google en Chrome y ChromeOS: "Google español", "Google español 3 (Natural)"… */
const GOOGLE: [RegExp, (Genero | undefined)[]][] = [
  [/^(?:google|chrome os) espanol de estados unidos ?(\d?)/, ['mujer', 'mujer', 'mujer', 'hombre', 'hombre']],
  [/^(?:google|chrome os) espanol ?(\d?)(?: \(|$)/, ['hombre', 'mujer', 'mujer', 'hombre', 'mujer', 'hombre']],
]
/** Voces sintéticas antiguas de Apple: solo si no hay otra. */
const ROBOTICAS = lista('eddy flo grandma grandpa abuela abuelo reed rocko sandy shelley')

const limpiar = (nombre: string) =>
  nombre
    .replace(/^Microsoft\s+/i, '')
    .replace(/^Android Speech Recognition and Synthesis from\s+/i, '')
    .replace(/\s+Online\b.*$/i, '')
    .replace(/\s+-\s+\S.*$/, '')
    .trim()

function generoDe(v: VozNavegador): Genero | null {
  const nombre = sinTildes(v.name)
  for (const [patron, generos] of GOOGLE) {
    const numero = patron.exec(nombre)?.[1]
    if (numero !== undefined) return generos[Number(numero)] ?? null
  }
  const codigo = /es-(?:es|us)-x-[a-z]{3}/.exec(`${nombre} ${v.voiceURI.toLowerCase()}`)?.[0]
  if (codigo) return CODIGOS[codigo] ?? null
  const propio = /^[a-z]+/.exec(sinTildes(limpiar(v.name)))?.[0] ?? ''
  if (MUJERES.has(propio)) return 'mujer'
  return HOMBRES.has(propio) ? 'hombre' : null
}

function calidadDe(v: VozNavegador): number {
  const todo = sinTildes(`${v.name} ${v.voiceURI}`)
  if (/natural|neural|premium|enhanced|mejorad/.test(todo)) return 2
  if (ROBOTICAS.has(/^[a-z]+/.exec(sinTildes(v.name))?.[0] ?? '')) return -1
  return /google/.test(todo) ? 1 : 0
}

const PAISES: [RegExp, string][] = [
  [/mexican|mejican/, 'es-MX'], [/argentin|porten/, 'es-AR'], [/colombian/, 'es-CO'],
  [/chilen/, 'es-CL'], [/cuban/, 'es-CU'], [/venezolan/, 'es-VE'], [/peruan/, 'es-PE'],
]
/** Primero España, salvo que la separata indique otro acento; dentro de eso, las mejores. */
export function ordenarVoces(voces: readonly Voz[], acento: string | null = null): Voz[] {
  const pedido = PAISES.find(([patron]) => patron.test(sinTildes(acento ?? '')))?.[1]
  const puntos = (v: Voz) =>
    (v.calidad < 0 ? 0 : 1000) +
    (v.idioma === pedido ? 200 : v.idioma === 'es-ES' ? 100 : 0) +
    v.calidad
  return [...voces].sort((a, b) => puntos(b) - puntos(a))
}

export function vocesEnEspanol(voces: readonly VozNavegador[]): Voz[] {
  const unicas = new Map<string, Voz>()
  for (const v of voces) {
    const idioma = idiomaDe(v)
    if (idioma.split('-')[0] !== 'es' || unicas.has(claveDe(v))) continue
    unicas.set(claveDe(v), {
      clave: claveDe(v),
      nombre: limpiar(v.name),
      idioma,
      genero: generoDe(v),
      local: v.localService,
      calidad: calidadDe(v),
    })
  }
  return ordenarVoces([...unicas.values()])
}

export const dondeSuena = (v: Voz) => (v.local ? 'en el dispositivo' : 'en línea')
export function describir(v: Voz): string {
  const region = v.idioma.split('-')[1]
  let pais = ''
  try {
    pais = region ? (new Intl.DisplayNames('es', { type: 'region' }).of(region) ?? '') : ''
  } catch {
    // Región desconocida: se queda sin país.
  }
  return [v.genero ?? 'sin identificar', pais, v.calidad === 2 ? 'natural' : '', dondeSuena(v)]
    .filter(Boolean)
    .join(' · ')
}

const ESPERA_VOCES_MS = 5000
/** Avisa con las voces cuando llegan, que puede ser tarde y por partes. Vacío: no hay. */
export function vigilarVoces(avisar: (voces: Voz[]) => void): () => void {
  const synth = window.speechSynthesis as SpeechSynthesis | undefined
  if (!synth) {
    avisar([])
    return () => {}
  }
  const leer = () => {
    const voces = vocesEnEspanol(synth.getVoices())
    if (voces.length) avisar(voces)
    return voces.length > 0
  }
  // Safari no siempre lanza el evento: al principio también se pregunta.
  const hasta = Date.now() + ESPERA_VOCES_MS
  const reloj = setInterval(() => {
    if (leer()) return clearInterval(reloj)
    if (Date.now() < hasta) return
    clearInterval(reloj)
    avisar([])
  }, 250)
  if (leer()) clearInterval(reloj)
  synth.addEventListener?.('voiceschanged', leer)
  return () => {
    clearInterval(reloj)
    synth.removeEventListener?.('voiceschanged', leer)
  }
}

// ------------------------------------------------------------- Reparto
/** Lo elegido en este dispositivo para cada personaje. */
export interface Eleccion {
  voz?: string
  /** La he escogido yo; si no, es la que tenía al cambiar otra. */
  mia?: boolean
  velocidad?: number
}
export type Elecciones = Record<string, Eleccion>
interface Papel {
  id: string
  nombre: string
  sexo: string
  acento: string | null
}
export interface Asignada {
  voz: Voz
  tono: number
  aviso: string
}

const TONOS = { hombre: [1, 0.88, 1.12, 0.8, 1.2], mujer: [1, 1.12, 0.88, 1.2, 0.8] }

/** Una voz distinta para cada uno; si no llegan, se repite con otro tono. */
export function repartirVoces(
  papeles: readonly Papel[],
  voces: readonly Voz[],
  elecciones: Elecciones,
): Map<string, Asignada> {
  const suya = new Map<string, Voz>()
  for (const p of papeles) {
    const elegida = voces.find((v) => v.clave === elecciones[p.id]?.voz)
    if (elegida) suya.set(p.id, elegida)
  }
  const usos = (v: Voz) => [...suya.values()].filter((x) => x.clave === v.clave).length
  for (const p of papeles) {
    if (suya.has(p.id)) continue
    const orden = ordenarVoces(voces, p.acento)
    const grupos = [
      orden.filter((v) => v.genero === p.sexo),
      orden.filter((v) => v.genero === null),
      orden,
    ]
    const candidatas = grupos.find((g) => g.length) ?? []
    const menosUsada = Math.min(...candidatas.map(usos))
    const voz = candidatas.find((v) => usos(v) === menosUsada)
    if (voz) suya.set(p.id, voz)
  }

  const reparto = new Map<string, Asignada>()
  for (const p of papeles) {
    const voz = suya.get(p.id)
    if (!voz) continue
    const ocupados = [...reparto.values()].filter((a) => a.voz.clave === voz.clave)
    const tonos = TONOS[p.sexo === 'hombre' ? 'hombre' : 'mujer']
    const tono = tonos.find((t) => !ocupados.some((a) => a.tono === t)) ?? 1
    const falta = !voces.some((v) => v.genero === p.sexo)
    const aviso =
      falta && voz.genero !== p.sexo && !elecciones[p.id]?.mia
        ? `No encuentro ninguna voz de ${p.sexo} en español en este dispositivo. ${p.nombre} sonará con «${voz.nombre}».`
        : ''
    reparto.set(p.id, { voz, tono, aviso })
  }
  return reparto
}

const CLAVE = 'replica:voces'
export function leerElecciones(): Elecciones {
  try {
    const leidas: unknown = JSON.parse(localStorage.getItem(CLAVE) ?? '{}')
    return leidas && typeof leidas === 'object' ? (leidas as Elecciones) : {}
  } catch {
    return {}
  }
}
/** Solo las de la escena actual: las de otras ya no existen. */
export function guardarElecciones(elecciones: Elecciones, personajes: readonly { id: string }[]) {
  const actuales = personajes.flatMap(({ id }) => (elecciones[id] ? [[id, elecciones[id]]] : []))
  try {
    localStorage.setItem(CLAVE, JSON.stringify(Object.fromEntries(actuales)))
  } catch {
    // Navegación privada sin almacenamiento: vale para esta sesión.
  }
}
