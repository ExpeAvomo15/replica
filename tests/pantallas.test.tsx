// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ESCENA, ID, pdfDePrueba, separata } from './escena'

const auth = vi.hoisted(() => ({ sesion: null as unknown }))
vi.mock('../src/lib/cliente', () => ({
  supabase: {
    auth: {
      onAuthStateChange: (avisar: (e: string, s: unknown) => void) => {
        avisar('INITIAL_SESSION', auth.sesion)
        return { data: { subscription: { unsubscribe() {} } } }
      },
      signOut: vi.fn(),
    },
  },
}))
vi.mock('../src/datos/separatas', () => ({
  obtenerActual: vi.fn(),
  guardarSeparata: vi.fn(),
  borrarSeparata: vi.fn(),
  limpiarPendientes: vi.fn(),
}))
vi.mock('../src/datos/escena', () => ({
  liberarAtascados: vi.fn(),
  obtenerEscena: vi.fn(),
  pedirAnalisis: vi.fn(),
  elegirPersonaje: vi.fn(),
  corregirLinea: vi.fn(),
}))
vi.mock('../src/datos/voces', async (original) => ({
  ...(await original<typeof import('../src/datos/voces')>()),
  audiosListos: vi.fn(),
  repartirVoces: vi.fn(),
  cambiarVoz: vi.fn(),
  generarAudio: vi.fn(),
  urlDeAudio: vi.fn(),
  guardarVelocidad: vi.fn(),
  guardarSexo: vi.fn(),
}))
vi.mock('../src/ensayo/micro', () => ({ Micro: { abrir: vi.fn() } }))

import { App } from '../src/App'
import * as escena from '../src/datos/escena'
import * as datos from '../src/datos/separatas'
import type { Personaje, Separata } from '../src/datos/tipos'
import * as voces from '../src/datos/voces'
import { Micro } from '../src/ensayo/micro'

const personaje = (id: string, nombre: string, cambios: Partial<Personaje> = {}): Personaje => ({
  id, nombre, orden: 1, user_id: 'yo', separata_id: ID, sexo: 'mujer', edad: null, caracter: null,
  relacion: null, acento: null, voz_id: `voz-${id}`, voz_nombre: `Voz de ${id}`, velocidad: 1, ...cambios,
})
const linea = (id: string, texto: string, personajes: string[], acotacion: string | null = null) => ({
  id, texto, personajes, acotacion, direccion: 'whispers', tipo: 'dialogo' as const,
})
const ESCENA_LISTA = {
  personajes: [personaje('n', 'NEREA'), personaje('b', 'BRUNO'), personaje('l', 'LOLA')],
  lineas: [
    { ...linea('1', 'INT. FARO', []), tipo: 'encabezado' as const },
    linea('2', '¿Oyes eso?', ['n'], '(susurrando)'),
    linea('3', 'No.', ['b']),
    linea('4', '¡Corre!', ['n', 'b']),
    linea('5', 'Esperadme.', ['l']),
  ],
}
const lista = (cambios: Partial<Separata> = {}, e = ESCENA_LISTA) => {
  vi.mocked(datos.obtenerActual).mockResolvedValue(separata({ estado: 'lista', ...cambios }))
  vi.mocked(escena.obtenerEscena).mockResolvedValue(e)
}
const boton = (name: string | RegExp) => screen.findByRole('button', { name })

const sonidos: string[] = []
beforeEach(() => {
  for (const f of [...Object.values(datos), ...Object.values(escena), ...Object.values(voces)]) {
    if (vi.isMockFunction(f)) f.mockReset().mockResolvedValue(undefined)
  }
  vi.mocked(Micro.abrir).mockReset().mockResolvedValue(null)
  auth.sesion = { user: { id: 'yo' } }
  vi.mocked(voces.audiosListos).mockResolvedValue(new Set())
  vi.mocked(voces.urlDeAudio).mockImplementation(async (ruta) => `blob:${ruta}`)
  sonidos.length = 0
  // jsdom no implementa ni los diálogos modales ni el audio.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  HTMLMediaElement.prototype.pause = () => {}
  HTMLMediaElement.prototype.play = async function () {
    if (this.src.startsWith('blob:')) {
      sonidos.push(this.src)
      setTimeout(() => this.onended?.(new Event('ended')), 5)
    }
  }
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('sin sesión enseña el login y no pide datos', () => {
  auth.sesion = null
  render(<App />)
  expect(screen.getByRole('button', { name: 'Entrar' })).toBeDefined()
  expect(datos.obtenerActual).not.toHaveBeenCalled()
})

describe('subir', () => {
  it('guarda, analiza y enseña el progreso con un solo botón', async () => {
    vi.mocked(datos.obtenerActual)
      .mockResolvedValueOnce(null)
      .mockResolvedValue(separata({ estado: 'procesando' }))
    render(<App />)
    await userEvent.click(await screen.findByLabelText('Pegar texto'))
    fireEvent.change(screen.getByLabelText('Texto de la escena'), { target: { value: ESCENA } })
    await userEvent.click(await boton('Preparar escena'))
    expect(await screen.findByText('Preparando la escena…')).toBeDefined()
    const [usuario, id, original] = vi.mocked(datos.guardarSeparata).mock.calls[0]!
    expect([usuario, original]).toEqual(['yo', { tipo: 'texto', texto: ESCENA }])
    expect(escena.pedirAnalisis).toHaveBeenCalledExactlyOnceWith(id)
  })

  it('si falla al guardar, conserva el PDF y reintenta con el mismo id', async () => {
    vi.mocked(datos.obtenerActual).mockResolvedValue(null)
    vi.mocked(datos.guardarSeparata).mockRejectedValueOnce({ message: 'Failed to fetch' })
    render(<App />)
    await userEvent.upload(await screen.findByLabelText('PDF de la separata'), pdfDePrueba())
    await userEvent.click(await boton('Preparar escena'))
    expect((await screen.findByRole('alert')).textContent).toContain('conexión')
    expect(escena.pedirAnalisis).not.toHaveBeenCalled()
    await userEvent.click(await boton('Preparar escena'))
    await waitFor(() => expect(datos.guardarSeparata).toHaveBeenCalledTimes(2))
    const [primera, segunda] = vi.mocked(datos.guardarSeparata).mock.calls
    expect(segunda).toEqual(primera)
  })

  it('relanza una sola vez el segundo intento si lo ha visto empezar', async () => {
    vi.useFakeTimers()
    vi.mocked(datos.obtenerActual)
      .mockResolvedValueOnce(separata({ estado: 'procesando' }))
      .mockResolvedValue(
        separata({ estado: 'error', mensaje_error: 'Fallo', analisis_reintentar: true }),
      )
    render(<App />)
    for (let i = 0; i < 7; i++) await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(escena.pedirAnalisis).toHaveBeenCalledExactlyOnceWith(ID, true)
  })

  it('al abrir un error antiguo no gasta nada: espera al botón', async () => {
    vi.mocked(datos.obtenerActual).mockResolvedValue(
      separata({ estado: 'error', mensaje_error: 'Fallo antiguo', analisis_reintentar: true }),
    )
    render(<App />)
    expect(await screen.findByText('Fallo antiguo')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined()
    expect(escena.pedirAnalisis).not.toHaveBeenCalled()
  })
})

it('pregunta quién soy y no enseña nada más', async () => {
  lista()
  render(<App />)
  await userEvent.click(await boton(/^NEREA.*2 réplicas/))
  expect(escena.elegirPersonaje).toHaveBeenCalledWith(ID, 'n')
  expect(voces.repartirVoces).not.toHaveBeenCalled()
  expect(screen.queryByText('Escena')).toBeNull()
})

it('resalta mis frases, también las compartidas', async () => {
  lista({ mi_personaje_id: 'b' })
  render(<App />)
  await screen.findByText('Eres BRUNO')
  const mias = [...document.querySelectorAll('.linea.mia .texto')].map((e) => e.textContent)
  expect(mias).toEqual(['No.', '¡Corre!'])
})

it('tocar una frase permite corregirla y cambiar quién la dice', async () => {
  lista({ mi_personaje_id: 'b' })
  render(<App />)
  await userEvent.click(await boton(/Esperadme/))
  const dialogo = within(screen.getByRole('dialog'))
  await userEvent.type(dialogo.getByLabelText('Frase'), ' Ya.')
  await userEvent.click(dialogo.getByLabelText('NEREA'))
  await userEvent.click(dialogo.getByLabelText('LOLA'))
  await userEvent.click(dialogo.getByRole('button', { name: 'Guardar' }))
  expect(escena.corregirLinea).toHaveBeenCalledWith(ID, ESCENA_LISTA.lineas[4], 'Esperadme. Ya.', ['n'])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('"Nueva separata" pide confirmación antes de borrar', async () => {
  lista({ mi_personaje_id: 'b' })
  render(<App />)
  await userEvent.click(await boton('Nueva separata'))
  expect(datos.borrarSeparata).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog').textContent).toContain('su PDF y sus audios')
  vi.mocked(datos.obtenerActual).mockResolvedValue(null)
  await userEvent.click(await boton('Borrar'))
  expect(await boton('Preparar escena')).toBeDefined()
  expect(datos.borrarSeparata).toHaveBeenCalledOnce()
})

describe('voces', () => {
  const sinVoz = { voz_id: null, voz_nombre: null }
  it('reparte las voces solo una vez, sin gastar', async () => {
    const [n, b, l] = ESCENA_LISTA.personajes as [Personaje, Personaje, Personaje]
    lista({ mi_personaje_id: 'b' }, { ...ESCENA_LISTA, personajes: [{ ...n, ...sinVoz }, b, l] })
    render(<App />)
    await waitFor(() => expect(voces.repartirVoces).toHaveBeenCalledExactlyOnceWith(ID))
    expect(voces.generarAudio).not.toHaveBeenCalled()
  })

  it('si no sabe el sexo, lo pregunta antes de buscar voz', async () => {
    const [n, b, l] = ESCENA_LISTA.personajes as [Personaje, Personaje, Personaje]
    lista(
      { mi_personaje_id: 'b' },
      { ...ESCENA_LISTA, personajes: [{ ...n, ...sinVoz, sexo: 'sin determinar' }, b, l] },
    )
    render(<App />)
    expect(await screen.findByText('¿Qué voz tiene NEREA?')).toBeDefined()
    expect(voces.repartirVoces).not.toHaveBeenCalled()
    await userEvent.click(await boton('De mujer'))
    expect(voces.guardarSexo).toHaveBeenCalledWith('n', 'mujer')
  })

  it('genera solo lo que falta, nunca lo mío, y luego deja empezar', async () => {
    lista({ mi_personaje_id: 'b' })
    render(<App />)
    await userEvent.click(await boton('Generar voces'))
    expect(await boton('Empezar')).toBeDefined()
    const pedidas = vi.mocked(voces.generarAudio).mock.calls.map(([, p]) => `${p.lineaId}${p.personajeId}`)
    expect(pedidas.sort()).toEqual(['2n', '5l'])
  })

  it('si falla una voz, para y lo explica sin seguir gastando', async () => {
    lista({ mi_personaje_id: 'l' })
    vi.mocked(voces.generarAudio).mockRejectedValue({ message: 'Failed to fetch' })
    render(<App />)
    await userEvent.click(await boton('Generar voces'))
    expect((await screen.findByRole('alert')).textContent).toContain('conexión')
    expect(vi.mocked(voces.generarAudio).mock.calls.length).toBeLessThanOrEqual(2)
    expect(await boton('Generar voces')).toBeDefined()
  })

  it('escuchar genera una sola frase de ese personaje', async () => {
    lista({ mi_personaje_id: 'b' })
    render(<App />)
    await userEvent.click(await boton('Escuchar a LOLA'))
    await waitFor(() => expect(sonidos).toHaveLength(1))
    expect(voces.generarAudio).toHaveBeenCalledOnce()
    expect(sonidos[0]).toContain('/5-')
  })
})

it('ensaya la escena: mi personaje no suena nunca y la barra espaciadora da paso', async () => {
  lista({ mi_personaje_id: 'b' })
  render(<App />)
  await userEvent.click(await boton('Generar voces'))
  await userEvent.click(await boton('Empezar'))
  const ensayo = within(await screen.findByRole('dialog', { name: 'Ensayo' }))
  await waitFor(() => expect(ensayo.getByText('Te toca')).toBeDefined())
  expect(document.querySelector('.actual .texto')?.textContent).toBe('No.')
  expect(document.querySelector('.siguiente')?.textContent).toContain('¡Corre!')
  expect(ensayo.getByText(/Sin micro/)).toBeDefined()

  fireEvent.keyDown(window, { code: 'Space' })
  await waitFor(() =>
    expect(document.querySelector('.actual .texto')?.textContent).toBe('¡Corre!'),
  )
  await userEvent.click(ensayo.getByRole('button', { name: 'Sigue' }))
  await waitFor(() => expect(ensayo.getByText('Fin de la escena')).toBeDefined())
  expect(sonidos.map((s) => /\/(\d)-/.exec(s)?.[1])).toEqual(['2', '5'])
})
