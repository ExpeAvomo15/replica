// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EDGE, instalarVoces } from './vocesFalsas'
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
  guardarSexo: vi.fn(),
}))
vi.mock('../src/ensayo/micro', () => ({ Micro: { abrir: vi.fn() } }))

import { App } from '../src/App'
import * as escena from '../src/datos/escena'
import * as datos from '../src/datos/separatas'
import type { Personaje, Separata } from '../src/datos/tipos'
import { Micro } from '../src/ensayo/micro'

const personaje = (id: string, nombre: string, cambios: Partial<Personaje> = {}): Personaje => ({
  id, nombre, orden: 1, user_id: 'yo', separata_id: ID, sexo: 'mujer', edad: null, caracter: null,
  relacion: null, acento: null, ...cambios,
})
const linea = (id: string, texto: string, personajes: string[], acotacion: string | null = null) => ({
  id, texto, personajes, acotacion, ritmo: 'normal' as const, pausa: 'ninguna' as const, tipo: 'dialogo' as const,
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

let navegador: ReturnType<typeof instalarVoces>
beforeEach(() => {
  for (const f of [...Object.values(datos), ...Object.values(escena)]) {
    if (vi.isMockFunction(f)) f.mockReset().mockResolvedValue(undefined)
  }
  vi.mocked(Micro.abrir).mockReset().mockResolvedValue(null)
  auth.sesion = { user: { id: 'yo' } }
  localStorage.clear()
  navegador = instalarVoces(EDGE)
  // jsdom no implementa los diálogos modales.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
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
  expect(screen.getByRole('dialog').textContent).toContain('su PDF')
  vi.mocked(datos.obtenerActual).mockResolvedValue(null)
  await userEvent.click(await boton('Borrar'))
  expect(await boton('Preparar escena')).toBeDefined()
  expect(datos.borrarSeparata).toHaveBeenCalledOnce()
})

describe('voces', () => {
  const [n, b, l] = ESCENA_LISTA.personajes as [Personaje, Personaje, Personaje]

  it('si no sabe el sexo, lo pregunta antes de dar voz', async () => {
    lista(
      { mi_personaje_id: 'b' },
      { ...ESCENA_LISTA, personajes: [{ ...n, sexo: 'sin determinar' }, b, l] },
    )
    render(<App />)
    expect(await screen.findByText('¿Qué voz tiene NEREA?')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Empezar' })).toBeNull()
    await userEvent.click(await boton('De mujer'))
    expect(escena.guardarSexo).toHaveBeenCalledWith('n', 'mujer')
  })

  it('espera a las voces si llegan tarde', async () => {
    navegador = instalarVoces([])
    lista({ mi_personaje_id: 'b' })
    render(<App />)
    expect(await screen.findByText('Buscando voces…')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Empezar' })).toBeNull()
    act(() => navegador.llegan(EDGE))
    expect(await screen.findByText('Elvira · en línea')).toBeDefined()
    expect(screen.getByText('Ximena · en línea')).toBeDefined()
    expect(await boton('Empezar')).toBeDefined()
  })

  it('avisa si no hay voz del sexo del personaje', async () => {
    navegador = instalarVoces(EDGE.filter((v) => !/Pablo|lvaro|Jorge/.test(v.name)))
    lista({ mi_personaje_id: 'b' }, { ...ESCENA_LISTA, personajes: [n, b, { ...l, sexo: 'hombre' }] })
    render(<App />)
    expect(await screen.findByText(/No encuentro ninguna voz de hombre.*LOLA sonará con/)).toBeDefined()
  })

  it('cambiar voz enseña todas las españolas y recuerda voz y velocidad', async () => {
    lista({ mi_personaje_id: 'b' })
    render(<App />)
    await userEvent.click(await boton('Cambiar voz de LOLA'))
    const opciones = within(screen.getByRole('dialog')).getAllByRole('button')
    expect(opciones).toHaveLength(EDGE.filter((v) => v.lang.startsWith('es')).length + 1)
    await userEvent.click(await boton(/^Dalia.*mujer · México · natural · en línea/))
    fireEvent.change(screen.getByLabelText('Velocidad de LOLA'), { target: { value: '1.2' } })
    cleanup()
    render(<App />)
    expect(await screen.findByText('Dalia · en línea')).toBeDefined()
    expect(screen.getByText('Elvira · en línea')).toBeDefined() // NEREA conserva la suya
    expect(screen.getByLabelText<HTMLInputElement>('Velocidad de LOLA').value).toBe('1.2')
  })

  it('escuchar dice una frase de ese personaje, sin acotación', async () => {
    lista({ mi_personaje_id: 'b' })
    render(<App />)
    await userEvent.click(await boton('Escuchar a NEREA'))
    await waitFor(() => expect(navegador.dichas()).toEqual(['¿Oyes eso?']))
  })
})

it('ensaya la escena: mi personaje no suena nunca y la barra espaciadora da paso', async () => {
  lista({ mi_personaje_id: 'b' })
  render(<App />)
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
  expect(navegador.dichas()).toEqual(['¿Oyes eso?', 'Esperadme.'])
})
