import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Audio } from '../src/datos/tipos'
import { Motor } from '../src/ensayo/motor'
import type { Situacion, Turno } from '../src/ensayo/motor'
import { DetectorTurno } from '../src/ensayo/turno'

const FRASE = 'Debemos cuatro meses. Cuatro. Y tú lo sabías.' // unos 3 s dicha con calma
const SALA = 0.002
const VOZ = 0.08

/** Pasa tramos [volumen, ms] y dice en qué ms da paso, o null. */
function pasar(d: DetectorTurno, tramos: [number, number][], espera = 800) {
  let t = 0
  for (const [volumen, ms] of tramos) {
    for (let i = 0; i < ms; i += 50) {
      t += 50
      if (d.medir(volumen, 50, espera)) return t
    }
  }
  return null
}
const nuevo = (texto = FRASE) => {
  const d = new DetectorTurno()
  d.empezar(texto)
  return d
}

describe('detector de turno', () => {
  it('no da paso si no he hablado', () => {
    expect(pasar(nuevo(), [[SALA, 60_000]])).toBeNull()
  })
  it('da paso cuando digo la frase y callo lo que dura la espera', () => {
    expect(pasar(nuevo(), [[SALA, 1000], [VOZ, 2600], [SALA, 5000]])).toBe(1000 + 2600 + 800)
    expect(pasar(nuevo(), [[SALA, 1000], [VOZ, 2600], [SALA, 5000]], 2000)).toBe(5600)
  })
  it('respeta una pausa dramática a mitad de frase', () => {
    const fin = pasar(nuevo(), [[SALA, 500], [VOZ, 900], [SALA, 2500], [VOZ, 1500], [SALA, 4000]])
    expect(fin).toBe(500 + 900 + 2500 + 1500 + 800)
  })
  it('si me oye poco, acaba dando paso: no se queda colgado', () => {
    const fin = pasar(nuevo(), [[VOZ, 500], [SALA, 10_000]])!
    expect(fin).toBeGreaterThan(3500)
    expect(fin).toBeLessThan(6500)
  })
  it('una frase de una palabra pasa enseguida, pero no con un golpe', () => {
    expect(pasar(nuevo('No.'), [[SALA, 500], [VOZ, 300], [SALA, 3000]])).toBe(1600)
    expect(pasar(nuevo('No.'), [[SALA, 500], [VOZ, 50], [SALA, 3000]])).toBeNull()
  })
  it('se adapta a una sala ruidosa y a una voz en susurro', () => {
    expect(pasar(nuevo(), [[0.012, 1500], [0.1, 2600], [0.012, 3000]])).toBe(1500 + 2600 + 800)
    expect(pasar(nuevo(), [[0.001, 1500], [0.012, 2600], [0.001, 3000]])).toBe(1500 + 2600 + 800)
  })
})

describe('motor', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  /** La longitud de la grabación dice cuál es. */
  const NOMBRES = ['', 'ana', 'leo', 'ana2']
  const suena = (voz: string, pausaMs = 0) => ({
    audio: { muestras: new Int16Array(NOMBRES.indexOf(voz)), frecuencia: 48_000 }, pausaMs,
  })
  const ESCENA: Turno[] = [
    { lineaId: '1', texto: 'Hola', app: suena('ana') },
    { lineaId: '2', texto: 'Buenas', app: suena('leo') },
    { lineaId: '3', texto: 'No.', app: null },
    { lineaId: '4', texto: '...', app: { audio: null, pausaMs: 0 } },
    { lineaId: '5', texto: 'Ya.', app: suena('ana2') },
  ]
  function montar({ conMicro = true, turnos = ESCENA } = {}) {
    const pasos: string[] = []
    const historia: Situacion[] = []
    let sonando = false
    let escuchando = false
    let volumen = SALA
    let cortar = () => {}
    const altavoz = {
      reproducir: vi.fn(async ({ muestras }: Audio) => {
        expect(escuchando).toBe(false)
        pasos.push(NOMBRES[muestras.length]!)
        sonando = true
        const entero = await new Promise<boolean>((r) => {
          cortar = () => r(false)
          setTimeout(() => r(true), 1000)
        })
        sonando = false
        return entero
      }),
      detener: vi.fn(() => cortar()),
    }
    const micro = {
      escuchar: (si: boolean) => {
        if (si) expect(sonando).toBe(false)
        escuchando = si
      },
      volumen: () => volumen,
      despertar: () => {},
    }
    const motor = new Motor(turnos, altavoz, conMicro ? micro : null, () => 800, (s) => historia.push(s))
    return {
      motor, altavoz, pasos, ahora: () => historia.at(-1)!,
      hablar: async (ms: number) => {
        volumen = VOZ
        await vi.advanceTimersByTimeAsync(ms)
        volumen = SALA
      },
    }
  }
  const pasa = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('hace la escena entera solo con la voz', async () => {
    const m = montar()
    void m.motor.ir(0)
    await pasa(1200)
    expect(m.pasos).toEqual(['ana']) // pausa natural entre dos réplicas seguidas
    await pasa(1500)
    expect(m.pasos).toEqual(['ana', 'leo'])
    expect(m.ahora()).toMatchObject({ indice: 2, fase: 'yo' })
    await pasa(20_000)
    expect(m.ahora().fase).toBe('yo') // espera lo que haga falta
    await m.hablar(500)
    await pasa(5000)
    expect(m.pasos).toEqual(['ana', 'leo', 'ana2'])
    expect(m.ahora()).toMatchObject({ indice: 5, fase: 'fin' })
  })
  it('respeta la pausa antes de hablar', async () => {
    const m = montar({ turnos: [{ lineaId: '1', texto: 'Ya.', app: suena('ana', 1000) }] })
    void m.motor.ir(0)
    await pasa(900)
    expect(m.pasos).toEqual([])
    await pasa(200)
    expect(m.pasos).toEqual(['ana'])
  })
  it('sin micro espera a "Sigue"', async () => {
    const m = montar({ conMicro: false })
    void m.motor.ir(2)
    await pasa(60_000)
    expect(m.ahora()).toMatchObject({ indice: 2, fase: 'yo' })
    m.motor.sigue()
    expect(m.ahora().indice).toBe(3)
  })
  it('pausa, sigue, repite con pie y empieza de nuevo', async () => {
    const m = montar()
    void m.motor.ir(0)
    await pasa(300)
    m.motor.pausar()
    await pasa(10_000)
    expect(m.pasos).toEqual(['ana'])
    expect(m.ahora()).toMatchObject({ indice: 0, fase: 'pausa' })
    m.motor.reanudar()
    await pasa(3000)
    expect(m.ahora()).toMatchObject({ indice: 2, fase: 'yo' })
    m.motor.repetir()
    await pasa(100)
    expect(m.pasos.at(-1)).toBe('leo')
    m.motor.sigue() // dos órdenes seguidas: solo cuenta la última
    void m.motor.ir(0)
    await pasa(100)
    expect(m.pasos.at(-1)).toBe('ana')
    expect(m.ahora()).toMatchObject({ indice: 0, fase: 'app' })
    m.motor.cerrar()
    const total = m.pasos.length
    await pasa(20_000)
    expect(m.pasos).toHaveLength(total)
  })
  it('si no puede sonar, se para y lo dice', async () => {
    const m = montar()
    m.altavoz.reproducir.mockRejectedValueOnce(new Error('x'))
    void m.motor.ir(0)
    await pasa(100)
    expect(m.ahora()).toMatchObject({ indice: 0, fase: 'pausa', aviso: expect.stringContaining('Seguir') })
  })
})
