// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

import { App } from '../src/App'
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

it('el detalle enseña el texto y el hueco de personajes', async () => {
  vi.mocked(datos.obtenerSeparata).mockResolvedValue(separata())
  abrir(`/separata/${ID}`)
  await screen.findByText('El faro')
  expect(document.querySelector('.escena')?.textContent).toBe(ESCENA)
  expect(screen.getByRole('heading', { name: 'Personajes' })).toBeDefined()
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
