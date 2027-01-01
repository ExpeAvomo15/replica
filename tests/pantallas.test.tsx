// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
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
  SEGUNDOS_URL: 600,
  listarSeparatas: vi.fn(),
  obtenerSeparata: vi.fn(),
  guardarSeparata: vi.fn(),
  borrarSeparata: vi.fn(),
  limpiarPendientes: vi.fn(async () => {}),
  firmarUrl: vi.fn(),
}))

vi.mock('../src/datos/escena', () => ({
  liberarAtascados: vi.fn(async () => {}),
  obtenerEscena: vi.fn(),
  pedirAnalisis: vi.fn(),
  elegirPersonaje: vi.fn(),
  guardarPersonaje: vi.fn(),
  unirPersonajes: vi.fn(),
  guardarLinea: vi.fn(),
  moverLinea: vi.fn(),
  borrarLinea: vi.fn(),
}))

import { App } from '../src/App'
import * as escena from '../src/datos/escena'
import * as datos from '../src/datos/separatas'

const abrir = (ruta: string) =>
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <App />
    </MemoryRouter>,
  )

beforeEach(() => {
  auth.sesion = { user: { id: 'yo' } }
  vi.mocked(datos.limpiarPendientes).mockResolvedValue()
  vi.mocked(escena.liberarAtascados).mockResolvedValue()
  vi.mocked(escena.obtenerEscena).mockResolvedValue({ personajes: [], lineas: [] })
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

it.each(['/', '/nueva', `/separata/${ID}`])('sin sesión, %s enseña el login', (ruta) => {
  auth.sesion = null
  abrir(ruta)
  expect(screen.getByRole('button', { name: 'Entrar' })).toBeDefined()
  expect(datos.listarSeparatas).not.toHaveBeenCalled()
  expect(datos.obtenerSeparata).not.toHaveBeenCalled()
})

it('lista vacía', async () => {
  vi.mocked(datos.listarSeparatas).mockResolvedValue([])
  abrir('/')
  expect(await screen.findByText('Aún no hay nada que ensayar.')).toBeDefined()
})

it('ordena, marca las vencidas y borra solo tras confirmar', async () => {
  vi.mocked(datos.listarSeparatas).mockResolvedValue([
    separata({ id: '1', titulo: 'Antigua', fecha_limite: '2001-01-01' }),
    separata({ id: '2', titulo: 'Sin prisa' }),
    separata({ id: '3', titulo: 'Próxima', fecha_limite: '2999-01-01' }),
  ])
  vi.mocked(datos.borrarSeparata).mockResolvedValue()
  abrir('/')
  const filas = await screen.findAllByRole('listitem')
  expect(filas.map((f) => within(f).getByRole('link').querySelector('.titulo')?.textContent)).toEqual([
    'Próxima',
    'Sin prisa',
    'Antigua',
  ])
  expect(screen.getAllByText('Vencida')).toHaveLength(1)
  expect(within(filas[2]!).getByText('Vencida')).toBeDefined()

  await userEvent.click(screen.getByRole('button', { name: 'Borrar Antigua' }))
  expect(datos.borrarSeparata).not.toHaveBeenCalled()
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Borrar' }))
  await waitFor(() => expect(screen.queryByText('Antigua')).toBeNull())
  expect(datos.borrarSeparata).toHaveBeenCalledOnce()
})

it('si falla al guardar, conserva todo y reintenta con el mismo id', async () => {
  vi.mocked(datos.guardarSeparata)
    .mockRejectedValueOnce({ message: 'Failed to fetch' })
    .mockResolvedValueOnce()
  vi.mocked(datos.obtenerSeparata).mockResolvedValue(separata())
  abrir('/nueva')
  await userEvent.upload(screen.getByLabelText('PDF de la separata'), pdfDePrueba())
  await waitFor(() =>
    expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe('el faro'),
  )
  await userEvent.type(screen.getByLabelText('Proyecto (opcional)'), 'Corto')
  await userEvent.click(screen.getByRole('button', { name: 'Guardar separata' }))

  expect((await screen.findByRole('alert')).textContent).toContain('Tus datos siguen aquí')
  expect(screen.getByText('el_faro.pdf')).toBeDefined()
  await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  await waitFor(() => expect(datos.guardarSeparata).toHaveBeenCalledTimes(2))
  const [primera, segunda] = vi.mocked(datos.guardarSeparata).mock.calls
  expect(segunda).toEqual(primera)
})

it('el detalle sin analizar enseña el texto y el botón Analizar', async () => {
  vi.mocked(datos.obtenerSeparata).mockResolvedValue(separata())
  abrir(`/separata/${ID}`)
  await screen.findByText('El faro')
  expect(document.querySelector('.escena')?.textContent).toBe(ESCENA)
  expect(screen.getByRole('button', { name: 'Analizar' })).toBeDefined()
})

describe('análisis', () => {
  const personaje = (id: string, nombre: string, orden: number) => ({
    id, nombre, orden, user_id: 'yo', separata_id: ID, sexo: 'mujer' as const,
    edad: 'unos 30', caracter: 'Directa.', relacion: null, acento: null,
  })
  const ESCENA_LISTA = {
    personajes: [personaje('n', 'NEREA', 1), personaje('b', 'BRUNO', 2)],
    lineas: [
      { id: '1', tipo: 'encabezado' as const, texto: 'INT. FARO', acotacion: null, personajes: [] },
      { id: '2', tipo: 'dialogo' as const, texto: '¿Oyes eso?', acotacion: '(susurrando)', personajes: ['n'] },
      { id: '3', tipo: 'dialogo' as const, texto: 'No.', acotacion: null, personajes: ['b'] },
      { id: '4', tipo: 'dialogo' as const, texto: '¡Corre!', acotacion: null, personajes: ['n', 'b'] },
    ],
  }
  const lista = (cambios = {}) => {
    vi.mocked(datos.obtenerSeparata).mockResolvedValue(
      separata({ estado: 'lista', resumen: 'Un faro.', ...cambios }),
    )
    vi.mocked(escena.obtenerEscena).mockResolvedValue(ESCENA_LISTA)
  }

  it('pide el análisis y enseña el progreso', async () => {
    vi.mocked(datos.obtenerSeparata)
      .mockResolvedValueOnce(separata())
      .mockResolvedValue(separata({ estado: 'procesando' }))
    vi.mocked(escena.pedirAnalisis).mockResolvedValue()
    abrir(`/separata/${ID}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Analizar' }))
    expect(await screen.findByText('Claude está leyendo la separata…')).toBeDefined()
    expect(escena.pedirAnalisis).toHaveBeenCalledExactlyOnceWith(ID)
    expect(screen.queryByRole('button', { name: 'Analizar' })).toBeNull()
  })

  it('relanza una sola vez el segundo intento si lo ha visto empezar', async () => {
    vi.useFakeTimers()
    const error = separata({ estado: 'error', mensaje_error: 'Fallo', analisis_reintentar: true })
    vi.mocked(datos.obtenerSeparata)
      .mockResolvedValueOnce(separata({ estado: 'procesando' }))
      .mockResolvedValue(error)
    vi.mocked(escena.pedirAnalisis).mockResolvedValue()
    abrir(`/separata/${ID}`)
    for (let i = 0; i < 7; i++) await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(escena.pedirAnalisis).toHaveBeenCalledExactlyOnceWith(ID, true)
  })

  it('al abrir un error antiguo no gasta nada: espera al botón', async () => {
    vi.mocked(datos.obtenerSeparata).mockResolvedValue(
      separata({ estado: 'error', mensaje_error: 'Fallo antiguo', analisis_reintentar: true }),
    )
    abrir(`/separata/${ID}`)
    expect(await screen.findByText('Fallo antiguo')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined()
    expect(escena.pedirAnalisis).not.toHaveBeenCalled()
  })

  it('elijo personaje en las tarjetas', async () => {
    lista()
    vi.mocked(escena.elegirPersonaje).mockResolvedValue()
    abrir(`/separata/${ID}`)
    const tarjeta = await screen.findByRole('button', { name: /^NEREA.*2 réplicas/ })
    await userEvent.click(tarjeta)
    expect(escena.elegirPersonaje).toHaveBeenCalledWith(ID, 'n')
  })

  it('resalta mis frases, también las compartidas, y distingue las demás', async () => {
    lista({ mi_personaje_id: 'b' })
    abrir(`/separata/${ID}`)
    await screen.findByText('Eres tú')
    const mias = [...document.querySelectorAll('.linea.mia .texto')].map((e) => e.textContent)
    expect(mias).toEqual(['No.', '¡Corre!'])
    expect(document.querySelectorAll('.linea.encabezado')).toHaveLength(1)
    expect(screen.getByText('NEREA y BRUNO')).toBeDefined()
  })

  it('volver a analizar pide confirmación', async () => {
    lista()
    vi.mocked(escena.pedirAnalisis).mockResolvedValue()
    abrir(`/separata/${ID}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Volver a analizar' }))
    expect(escena.pedirAnalisis).not.toHaveBeenCalled()
    const dialogo = screen.getByRole('dialog')
    expect(dialogo.textContent).toContain('se borran tus correcciones')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Analizar' }))
    await waitFor(() => expect(escena.pedirAnalisis).toHaveBeenCalledOnce())
  })

  it('corrige, añade, mueve y borra líneas', async () => {
    lista()
    for (const f of [escena.guardarLinea, escena.moverLinea, escena.borrarLinea]) {
      vi.mocked(f).mockResolvedValue()
    }
    abrir(`/separata/${ID}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Corregir' }))
    const fila = () => within(screen.getByText('No.').closest('li')!)

    await userEvent.click(fila().getByRole('button', { name: 'Subir' }))
    expect(escena.moverLinea).toHaveBeenCalledWith('3', true)

    await userEvent.click(fila().getByRole('button', { name: 'Editar' }))
    await userEvent.click(screen.getByLabelText('NEREA'))
    await userEvent.click(screen.getByLabelText('BRUNO'))
    await userEvent.type(screen.getByLabelText('Texto'), ' Nada.')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(escena.guardarLinea).toHaveBeenCalledWith(
      ID,
      { id: '3' },
      { tipo: 'dialogo', texto: 'No. Nada.', acotacion: '', personajes: ['n'] },
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await userEvent.click(fila().getByRole('button', { name: 'Añadir debajo' }))
    await userEvent.type(screen.getByLabelText('Texto'), 'Nueva')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(vi.mocked(escena.guardarLinea).mock.lastCall?.[1]).toEqual({ despuesDe: '3' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await userEvent.click(fila().getByRole('button', { name: 'Editar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Borrar línea' }))
    expect(escena.borrarLinea).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Sí, borrar esta línea' }))
    expect(escena.borrarLinea).toHaveBeenCalledWith('3')
  })

  it('edita rasgos y une personajes duplicados', async () => {
    lista()
    vi.mocked(escena.guardarPersonaje).mockResolvedValue()
    vi.mocked(escena.unirPersonajes).mockResolvedValue()
    abrir(`/separata/${ID}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Editar a BRUNO' }))
    await userEvent.selectOptions(screen.getByLabelText('Sexo'), 'hombre')
    await userEvent.type(screen.getByLabelText('Acento'), 'andaluz')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(escena.guardarPersonaje).toHaveBeenCalledWith(
      'b',
      expect.objectContaining({ sexo: 'hombre', acento: 'andaluz', relacion: null }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Editar a BRUNO' }))
    await userEvent.selectOptions(screen.getByLabelText('¿Está repetido? Únelo con'), 'n')
    await userEvent.click(screen.getByRole('button', { name: 'Unir con NEREA' }))
    expect(escena.unirPersonajes).toHaveBeenCalledWith('b', 'n')
  })
})

describe('abrir el PDF', () => {
  const conPdf = separata({ tipo_origen: 'pdf', ruta_archivo: `yo/${ID}/original.pdf` })
  const enlace = () => screen.findByRole('link', { name: 'Abrir PDF' })
  const pestana = () => ({
    opener: {} as unknown,
    document: { title: '' },
    location: { replace: vi.fn() },
    close: vi.fn(),
  })
  const simularPestana = (p: ReturnType<typeof pestana> | null) =>
    vi.spyOn(window, 'open').mockReturnValue(p as unknown as Window | null)

  beforeEach(() => vi.mocked(datos.obtenerSeparata).mockResolvedValue(conPdf))

  it('con la URL lista es un enlace normal', async () => {
    vi.mocked(datos.firmarUrl).mockResolvedValue('https://firmada.test/1')
    const open = simularPestana(null)
    abrir(`/separata/${ID}`)
    const a = await enlace()
    await waitFor(() => expect(a.getAttribute('href')).toBe('https://firmada.test/1'))
    expect(a.getAttribute('target')).toBe('_blank')
    fireEvent.click(a)
    expect(open).not.toHaveBeenCalled()
  })

  it('sin URL todavía, abre la pestaña en el toque y luego carga el PDF', async () => {
    let resolver = (_: string) => {}
    vi.mocked(datos.firmarUrl).mockReturnValue(new Promise((r) => (resolver = r)))
    const p = pestana()
    const open = simularPestana(p)
    abrir(`/separata/${ID}`)
    expect(fireEvent.click(await enlace())).toBe(false)
    expect(open).toHaveBeenCalledOnce() // síncrono, dentro del toque
    expect(p.opener).toBeNull()
    resolver('https://firmada.test/2')
    await waitFor(() => expect(p.location.replace).toHaveBeenCalledWith('https://firmada.test/2'))
  })

  it('si ha caducado, la renueva al tocar', async () => {
    vi.mocked(datos.firmarUrl).mockResolvedValue('https://firmada.test/vieja')
    const p = pestana()
    simularPestana(p)
    abrir(`/separata/${ID}`)
    const a = await enlace()
    await waitFor(() => expect(a.getAttribute('href')).toBe('https://firmada.test/vieja'))
    vi.mocked(datos.firmarUrl).mockResolvedValue('https://firmada.test/nueva')
    const ahora = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(ahora + 11 * 60_000)
    fireEvent.click(a)
    await waitFor(() => expect(p.location.replace).toHaveBeenCalledWith('https://firmada.test/nueva'))
  })

  it('si no se puede firmar, cierra la pestaña y lo explica', async () => {
    vi.mocked(datos.firmarUrl).mockRejectedValue({ message: 'Failed to fetch' })
    const p = pestana()
    simularPestana(p)
    abrir(`/separata/${ID}`)
    fireEvent.click(await enlace())
    expect((await screen.findByRole('alert')).textContent).toContain('conexión')
    expect(p.close).toHaveBeenCalled()
  })
})
