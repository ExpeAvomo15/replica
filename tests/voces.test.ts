import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Locutor, trocear } from '../src/ensayo/locutor'
import type { Dicho } from '../src/ensayo/locutor'
import { prepararTurnos } from '../src/ensayo/turnos'
import { describir, repartirVoces, vigilarVoces, vocesEnEspanol } from '../src/ensayo/voces'
import { EDGE, instalarVoces, voz } from './vocesFalsas'

const nombres = (voces: { nombre: string }[]) => voces.map((v) => v.nombre)
const genero = (name: string, lang = 'es-ES', uri = name) =>
  vocesEnEspanol([voz(name, lang, true, uri)])[0]?.genero

describe('lista de voces', () => {
  it('solo español, primero España y dentro de eso las naturales', () => {
    expect(nombres(vocesEnEspanol(EDGE))).toEqual([
      'Elvira', 'Álvaro', 'Ximena', 'Helena', 'Laura', 'Pablo', 'Dalia', 'Jorge',
    ])
  })
  it('reconoce el sexo por el nombre y no lo inventa', () => {
    expect(genero('Microsoft Álvaro Online (Natural) - Spanish (Spain)')).toBe('hombre')
    expect(genero('Mónica')).toBe('mujer')
    expect(genero('Jorge (mejorada)')).toBe('hombre')
    expect(genero('Google español')).toBe('hombre')
    expect(genero('Google español de Estados Unidos', 'es-US')).toBe('mujer')
    expect(genero('Google español 4 (Natural)')).toBe('mujer')
    expect(genero('Android Speech Recognition and Synthesis from Google es-es-x-eef-local')).toBe('hombre')
    for (const n of ['español España', 'Spanish Spain', 'Google español de México', 'Microsoft Zoraida - Spanish (Spain)']) {
      expect(genero(n)).toBeNull()
    }
  })
  it('entiende los idiomas de Android y distingue dispositivo de en línea', () => {
    const [v] = vocesEnEspanol([voz('español España', 'es_ES', true)])
    expect(describir(v!)).toBe('sin identificar · España · en el dispositivo')
    expect(describir(vocesEnEspanol(EDGE)[0]!)).toBe('mujer · España · natural · en línea')
    expect(vocesEnEspanol([voz('x', 'spa_ESP', true)])[0]?.idioma).toBe('es-ES')
    expect(vocesEnEspanol([voz('Estonian', 'et-EE', true)])).toEqual([])
  })
  it('las robóticas del iPhone van al final', () => {
    const iphone = [voz('Eddy (español (España))', 'es-ES', true), voz('Juan', 'es-MX', true), voz('Mónica', 'es-ES', true)]
    expect(nombres(vocesEnEspanol(iphone))).toEqual(['Mónica', 'Juan', 'Eddy (español (España))'])
  })
})

describe('reparto', () => {
  const papel = (id: string, sexo: string, acento: string | null = null) => ({ id, nombre: id, sexo, acento })
  const voces = vocesEnEspanol(EDGE)
  const quien = (r: ReturnType<typeof repartirVoces>) =>
    Object.fromEntries([...r].map(([id, a]) => [id, `${a.voz.nombre} ${a.tono}`]))

  it('según el sexo y una distinta para cada uno', () => {
    const papeles = [papel('Ana', 'mujer'), papel('Leo', 'hombre'), papel('Raúl', 'hombre'), papel('Eva', 'mujer')]
    expect(quien(repartirVoces(papeles, voces, {}))).toEqual({
      Ana: 'Elvira 1', Leo: 'Álvaro 1', Raúl: 'Pablo 1', Eva: 'Ximena 1',
    })
  })
  it('respeta otro acento si la separata lo indica', () => {
    expect(quien(repartirVoces([papel('Leo', 'hombre', 'mexicano')], voces, {}))).toEqual({ Leo: 'Jorge 1' })
  })
  it('si no llegan, repite con otro tono', () => {
    const pocas = vocesEnEspanol(EDGE.slice(2, 3))
    const r = quien(repartirVoces([papel('A', 'hombre'), papel('B', 'hombre'), papel('C', 'hombre')], pocas, {}))
    expect(r).toEqual({ A: 'Pablo 1', B: 'Pablo 0.88', C: 'Pablo 1.12' })
  })
  it('avisa si falta el sexo, y prefiere una sin identificar', () => {
    const android = vocesEnEspanol([voz('Mónica', 'es-ES', true), voz('español España', 'es_ES', true)])
    const r = repartirVoces([papel('Leo', 'hombre'), papel('Ana', 'mujer')], android, {})
    expect(r.get('Leo')).toMatchObject({ voz: { nombre: 'español España' }, aviso: expect.stringContaining('voz de hombre') })
    expect(r.get('Ana')?.aviso).toBe('')
  })
  it('mi elección manda; si esa voz ya no está, busca otra', () => {
    const dalia = voces.find((v) => v.nombre === 'Dalia')!
    const con = (clave: string) => quien(repartirVoces([papel('Ana', 'mujer')], voces, { Ana: { voz: clave, mia: true } }))
    expect(con(dalia.clave)).toEqual({ Ana: 'Dalia 1' })
    expect(con('ya-no-existe')).toEqual({ Ana: 'Elvira 1' })
  })
  it('mi personaje no tiene voz ni suena, tampoco a la vez que otros', () => {
    const linea = (id: string, personajes: string[], extra = {}) => ({
      id, personajes, texto: `Texto ${id}.`, tipo: 'dialogo' as const, acotacion: '(bajito)',
      ritmo: 'normal' as const, pausa: 'ninguna' as const, ...extra,
    })
    const escena = {
      personajes: [],
      lineas: [
        linea('1', ['yo']), linea('2', ['Ana'], { ritmo: 'lento', pausa: 'larga' }),
        linea('3', ['yo', 'Ana']), linea('4', []), linea('5', ['Ana', 'Leo']),
        linea('6', [], { tipo: 'acotacion' }),
      ],
    }
    const todos = repartirVoces([papel('yo', 'mujer'), papel('Ana', 'mujer'), papel('Leo', 'hombre')], voces, {})
    const turnos = prepararTurnos(escena, 'yo', todos, () => 1.3)
    expect(turnos.map((t) => t.app?.texto ?? null)).toEqual([null, 'Texto 2.', null, null, 'Texto 5.'])
    expect(turnos[1]!.app).toMatchObject({ pausaMs: 1000, velocidad: 1.3 * 0.92 })
    expect(JSON.stringify(turnos.map((t) => t.app))).not.toMatch(/bajito|lento|larga/)
  })
})

it('parte los textos largos por frases, sin perder ni cambiar nada', () => {
  const largo =
    'No pienso volver a esa casa. Lo dije entonces y lo digo ahora, aunque te duela. ¿De verdad ' +
    'quieres que durmamos ahí? Prefiero el coche, prefiero la playa, prefiero cualquier sitio, el que ' +
    `tú digas, antes que ese pasillo oscuro y largo que huele a cerrado. ${'palabra '.repeat(30)}fin.`
  const trozos = trocear(largo)
  expect(trozos.every((t) => t.length <= 120)).toBe(true)
  expect(trozos.join(' ')).toBe(largo)
  expect(trozos[0]).toMatch(/^No pienso .* aunque te duela\. ¿De verdad quieres que durmamos ahí\?$/)
  expect(trocear('Vale. Me voy.')).toEqual(['Vale. Me voy.'])
})

describe('locutor', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const pasa = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  const dicho = (texto: string): Dicho => ({ texto, voz: `${EDGE[0]!.name}|es-ES`, velocidad: 1.1, tono: 0.88, pausaMs: 0 })
  function decir(texto: string, actuar?: Parameters<typeof instalarVoces>[1]) {
    const nav = instalarVoces(EDGE, actuar)
    const locutor = new Locutor()
    let fin: unknown = 'sigue'
    void locutor.reproducir(dicho(texto)).then((r) => (fin = r), () => (fin = 'error'))
    return { nav, locutor, fin: () => fin }
  }

  it('dice la frase con su voz, velocidad y tono', async () => {
    const d = decir('Hola.')
    await pasa(100)
    expect(d.fin()).toBe(true)
    expect(d.nav.frases()[0]).toMatchObject({ text: 'Hola.', voice: EDGE[0], lang: 'es-ES', rate: 1.1, pitch: 0.88 })
  })
  it('si no llega el aviso de fin pero la voz ha callado, sigue', async () => {
    const d = decir('Hola.', (f, s) => {
      f.onstart?.()
      setTimeout(() => (s.speaking = false), 800)
    })
    await pasa(700)
    expect(d.fin()).toBe('sigue')
    await pasa(1800)
    expect(d.fin()).toBe(true)
  })
  it('si dice que habla para siempre, corta al tiempo máximo', async () => {
    const d = decir('Hola, buenas tardes.', (f) => f.onstart?.())
    await pasa(4000)
    expect(d.fin()).toBe('sigue')
    await pasa(4000)
    expect(d.fin()).toBe(true)
    expect(d.nav.synth.speaking).toBe(false) // callada antes de abrir el micro
  })
  it('no corta una voz muy lenta que sigue sonando', async () => {
    const d = decir('Hola.', (f, s) => {
      f.onstart?.()
      const palabras = setInterval(() => f.onboundary?.(), 2000)
      setTimeout(() => {
        clearInterval(palabras)
        s.speaking = false
        f.onend?.()
      }, 40_000)
    })
    await pasa(39_000)
    expect(d.fin()).toBe('sigue')
    await pasa(2000)
    expect(d.fin()).toBe(true)
  })
  it('espera a una voz en línea que tarda en arrancar', async () => {
    const d = decir('Hola.', (f, s) => {
      setTimeout(() => f.onstart?.(), 6000)
      setTimeout(() => {
        s.speaking = false
        f.onend?.()
      }, 7000)
    })
    await pasa(6500)
    expect(d.fin()).toBe('sigue')
    await pasa(1000)
    expect(d.fin()).toBe(true)
    expect(d.nav.dichas()).toHaveLength(1)
  })
  it('si se pierde la primera vez, lo repite; si no, avisa', async () => {
    let veces = 0
    const d = decir('Hola.', (f, s) => {
      s.speaking = false
      if (++veces === 2) setTimeout(() => f.onend?.(), 10)
    })
    await pasa(3000)
    expect(d.fin()).toBe(true)
    const mudo = decir('Hola.', (_f, s) => void (s.speaking = false))
    await pasa(4000)
    expect(mudo.fin()).toBe('error')
  })
  it('un texto largo suena por trozos y detener lo corta', async () => {
    const d = decir('Esta frase es una de tantas. '.repeat(12))
    await pasa(1000)
    expect(d.nav.dichas().length).toBe(3)
    expect(d.fin()).toBe(true)
    const otro = decir('Esta frase es una de tantas. '.repeat(12), (f) => f.onstart?.())
    await pasa(100)
    otro.locutor.detener()
    await pasa(60_000)
    expect(otro.fin()).toBe(false)
    expect(otro.nav.dichas()).toHaveLength(1)
  })
})

describe('carga de voces', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  it('avisa cuando llegan, aunque sea por partes o sin evento', () => {
    const nav = instalarVoces([])
    const avisos: number[] = []
    const parar = vigilarVoces((v) => avisos.push(v.length))
    vi.advanceTimersByTime(1000)
    expect(avisos).toEqual([])
    nav.llegan(EDGE.slice(0, 3))
    nav.llegan(EDGE)
    parar()
    nav.llegan(EDGE)
    expect(avisos.filter((n, i) => n !== avisos[i - 1])).toEqual([3, 8])
  })
  it('si no llegan en 5 s, dice que no hay', () => {
    instalarVoces([])
    const avisar = vi.fn()
    vigilarVoces(avisar)
    vi.advanceTimersByTime(6000)
    expect(avisar).toHaveBeenCalledExactlyOnceWith([])
  })
})
