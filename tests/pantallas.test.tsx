// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Audio, Escena } from '../src/datos/tipos'
import { ANA, ESCENA, ESCENA_LISTA, pdfDePrueba } from './escena'

vi.hoisted(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://prueba.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_prueba')
})

/** El sonido de mentira: cada toma dura distinto, y así se sabe cuál suena. */
const audio = vi.hoisted(() => ({ tomas: 0, sonadas: [] as number[], sinMicro: false }))
vi.mock('../src/ensayo/altavoz', () => ({
  Altavoz: class {
    contexto = {}
    desbloquear() {}
    detener() {}
    cerrar() {}
    async decodificar() {
      audio.tomas++
      const muestras = Float32Array.from({ length: 4800 * audio.tomas }, (_, i) => 0.2 * Math.sin(i / 20))
      return { muestras, frecuencia: 48_000 }
    }
    async reproducir({ muestras }: Audio) {
      audio.sonadas.push(Math.round(muestras.length / 4800))
      return true
    }
  },
}))
vi.mock('../src/ensayo/micro', () => ({
  Micro: {
    abrir: async () =>
      audio.sinMicro
        ? null
        : {
            vivo: true, escuchar() {}, despertar() {}, volumen: () => 0, cerrar() {},
            grabar: async () => ({ parar: async () => new Blob(['x']), cancelar() {} }),
          },
  },
}))

import { App } from '../src/App'
import { borrarTodo, crearEscena, guardarGrabacion, leerTodo } from '../src/datos/dispositivo'
import { supabase } from '../src/lib/cliente'

interface Peticion { metodo: string; url: string; cuerpo: unknown }
let peticiones: Peticion[] = []
/** Lo que responde la función de análisis, en orden. */
let respuestas: (() => Response)[] = []
const USUARIO = { id: ANA, aud: 'authenticated', email: 'x@prueba.test', app_metadata: {}, user_metadata: {}, created_at: '' }
const falsoFetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entrada instanceof Request ? entrada.url : entrada)
  peticiones.push({ metodo: init?.method ?? 'GET', url, cuerpo: init?.body })
  if (url.includes('/auth/v1/token')) {
    const expires_at = Math.round(Date.now() / 1000) + 3600
    return Response.json({
      access_token: `a.${btoa(JSON.stringify({ sub: ANA, exp: expires_at }))}.c`,
      refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user: USUARIO,
    })
  }
  if (url.includes('/functions/v1/analizar-separata')) return respuestas.shift()!()
  return Response.json({ error: 'no permitido' }, { status: 500 })
}
/** La escena de prueba, como la devuelve la función: quién habla va por posición. */
const comoRespuesta = ({ personajes, lineas }: Escena) => ({
  escena: {
    personajes: personajes.map(({ nombre }) => ({ nombre })),
    lineas: lineas.map(({ id: _, ...l }) => ({
      ...l, personajes: l.personajes.map((q) => personajes.findIndex((p) => p.id === q)),
    })),
  },
  intentos: [],
})
const boton = (name: string | RegExp) => screen.findByRole('button', { name })
const tocar = async (name: string | RegExp) => userEvent.click(await boton(name))
const bases = async () => (await indexedDB.databases()).map((b) => b.name)

async function entrar() {
  await supabase.auth.signInWithPassword({ email: 'x@prueba.test', password: 'x' })
  peticiones = []
}
async function grabarFrase(ultima: boolean) {
  await userEvent.click(await boton('Grabar'))
  await tocar('Parar')
  await tocar(ultima ? 'Finalizar y guardar personaje' : 'Siguiente')
}

beforeEach(async () => {
  vi.stubGlobal('fetch', falsoFetch)
  await borrarTodo()
  localStorage.clear()
  peticiones = []
  respuestas = [() => Response.json(comoRespuesta(ESCENA_LISTA))]
  Object.assign(audio, { tomas: 0, sonadas: [], sinMicro: false })
  // jsdom no implementa los diálogos modales.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(async () => {
  cleanup()
  await supabase.auth.signOut({ scope: 'local' })
  vi.unstubAllGlobals()
})

it('sin sesión enseña el login', async () => {
  render(<App />)
  expect(await boton('Entrar')).toBeDefined()
})

describe('la escena entera', () => {
  it('sube, graba, ensaya y borra; a Supabase no se escribe nada y en el dispositivo no queda nada', async () => {
    await entrar()
    localStorage.setItem('replica:espera', '1.2')
    render(<App />)

    await userEvent.click(await screen.findByLabelText('Pegar texto'))
    fireEvent.change(screen.getByLabelText('Texto de la escena'), { target: { value: ESCENA } })
    await tocar('Preparar escena')
    await tocar(/^BRUNO.*2 réplicas/)

    // Sin grabar todo no se puede empezar.
    expect(screen.queryByRole('button', { name: 'Empezar' })).toBeNull()
    await tocar('Grabar a NEREA')
    expect(screen.getByRole('dialog').textContent).toContain('1 de 3')
    await grabarFrase(false)
    // La frase anterior de la escena da el pie.
    expect(document.querySelector('dialog .siguiente')?.textContent).toContain('Esperadme.')
    expect(document.querySelector('dialog .actual .quien')?.textContent).toBe('NEREA y LOLA')
    await grabarFrase(false)
    await grabarFrase(true)
    expect(await screen.findByText('Guardado')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Empezar' })).toBeNull()
    await tocar('Grabar a LOLA')
    await grabarFrase(true)

    await tocar('Empezar')
    const ensayo = within(await screen.findByRole('dialog', { name: 'Ensayo' }))
    await waitFor(() => expect(ensayo.getByText('Te toca')).toBeDefined())
    expect(document.querySelector('.actual .texto')?.textContent).toBe('No.')
    fireEvent.keyDown(window, { code: 'Space' })
    await waitFor(() => expect(document.querySelector('.actual .texto')?.textContent).toBe('¡Corre!'))
    await userEvent.click(ensayo.getByRole('button', { name: 'Sigue' }))
    await waitFor(() => expect(ensayo.getByText('Fin de la escena')).toBeDefined(), { timeout: 5000 })
    // 2, 5, 6 y 8, cada una con su toma: LOLA se grabó la última.
    expect(audio.sonadas).toEqual([1, 4, 2, 3])
    await userEvent.click(ensayo.getByRole('button', { name: 'Salir del ensayo' }))

    // Una sola llamada en toda la escena: a la función, sin tablas ni archivos.
    expect(peticiones.map((p) => `${p.metodo} ${new URL(p.url).pathname}`)).toEqual([
      'POST /functions/v1/analizar-separata',
    ])
    expect((peticiones[0]!.cuerpo as FormData).get('texto')).toBe(ESCENA)

    expect((await leerTodo())?.grabaciones.size).toBe(4)
    localStorage.setItem('replica:voces', '{}') // resto de una versión anterior
    await tocar('Réplica terminada')
    expect((await leerTodo())?.grabaciones.size).toBe(4) // todavía pregunta
    await tocar('Borrar todo')
    expect(await screen.findByText('Todo borrado')).toBeDefined()
    expect(await boton('Preparar escena')).toBeDefined()

    expect(await bases()).toEqual([])
    expect(sessionStorage).toHaveLength(0)
    const claves = Object.keys(localStorage)
    expect(claves.filter((c) => !c.startsWith('sb-'))).toEqual(['replica:espera'])
    expect(claves.filter((c) => c.startsWith('sb-')).length).toBeGreaterThan(0) // sigue la sesión
    for (const c of claves) expect(localStorage.getItem(c)).not.toMatch(/Oyes|NEREA|Esperadme/)
    expect(document.body.textContent).not.toMatch(/NEREA|Esperadme/)
    expect(peticiones).toHaveLength(1)
  }, 20_000)
})

it('ni la app ni la función saben escribir en Supabase', () => {
  const leer = (carpeta: string) =>
    readdirSync(carpeta, { recursive: true, encoding: 'utf8' })
      .filter((a) => /\.tsx?$/.test(a))
      .map((a) => readFileSync(`${carpeta}/${a}`, 'utf8'))
      .join('\n')
  const app = leer('src')
  const funcion = leer('supabase/functions')
  for (const codigo of [app, funcion]) {
    expect(codigo).not.toMatch(/supabase\s*\.(from|rpc|storage|schema|channel)\b|service_role/i)
  }
  expect(app).not.toMatch(/speechSynthesis|ElevenLabs/i)
  expect(funcion.match(/console\.\w+\(.*/g)).toEqual(["console.error('analizar-separata: error inesperado')"])
})

describe('subir', () => {
  it('si falla, conserva el PDF y basta con volver a tocar', async () => {
    await entrar()
    respuestas.unshift(() => Response.json({ mensaje: 'Claude no está disponible.', reintentar: false }))
    render(<App />)
    await userEvent.upload(await screen.findByLabelText('PDF de la separata'), pdfDePrueba())
    await tocar('Preparar escena')
    expect((await screen.findByRole('alert')).textContent).toContain('no está disponible')
    expect(await leerTodo()).toBeNull()
    await tocar('Preparar escena')
    expect(await screen.findByText('¿Quién eres tú?')).toBeDefined()
    expect((peticiones[1]!.cuerpo as FormData).get('pdf')).toBeInstanceOf(File)
  })
  it('relanza una sola vez el segundo intento si la función lo pide', async () => {
    await entrar()
    const otra = () => Response.json({ mensaje: 'Ha tardado demasiado.', reintentar: true })
    respuestas = [otra, otra]
    render(<App />)
    await userEvent.upload(await screen.findByLabelText('PDF de la separata'), pdfDePrueba())
    await tocar('Preparar escena')
    expect((await screen.findByRole('alert')).textContent).toBe('Ha tardado demasiado.')
    expect(peticiones.map((p) => (p.cuerpo as FormData).get('intento'))).toEqual(['1', '2'])
  })
  it('explica el rechazo de la función', async () => {
    await entrar()
    respuestas = [() => Response.json({ mensaje: 'Este usuario no puede.' }, { status: 403 })]
    render(<App />)
    await userEvent.upload(await screen.findByLabelText('PDF de la separata'), pdfDePrueba())
    await tocar('Preparar escena')
    expect((await screen.findByRole('alert')).textContent).toBe('Este usuario no puede.')
  })
})

describe('a medias', () => {
  const toma = (lineaId: string, texto: string) => ({
    lineaId, texto, audio: { muestras: new Int16Array(4800), frecuencia: 48_000 },
  })
  async function abrirAMedias(cambios: Partial<Escena> = {}) {
    await entrar()
    const e = { ...ESCENA_LISTA, miPersonajeId: 'b', guardados: ['n', 'l'], ...cambios }
    await crearEscena(e)
    for (const id of ['2', '5', '6', '8']) {
      await guardarGrabacion(e.id, toma(id, e.lineas.find((l) => l.id === id)!.texto))
    }
    render(<App />)
    await screen.findByText('Tienes una réplica sin terminar')
  }

  it('al volver pregunta, y "Borrar todo" no deja nada', async () => {
    await abrirAMedias()
    expect(screen.queryByText('Eres BRUNO')).toBeNull()
    await tocar('Borrar todo')
    expect(await screen.findByText('Todo borrado')).toBeDefined()
    expect(await bases()).toEqual([])
  })

  it('"Continuar" sigue en la frase donde lo dejé', async () => {
    await entrar()
    await crearEscena({ ...ESCENA_LISTA, miPersonajeId: 'b' })
    await guardarGrabacion('escena-1', toma('2', '¿Oyes eso?'))
    render(<App />)
    await tocar('Continuar')
    expect(await screen.findByText('1 de 3')).toBeDefined()
    await tocar('Grabar a NEREA')
    expect(screen.getByRole('dialog').textContent).toContain('2 de 3')
    expect(document.querySelector('dialog .actual .texto')?.textContent).toBe('¡Cuidado!')
  })

  it('corregir el texto marca la frase y basta con grabar esa', async () => {
    await abrirAMedias()
    await tocar('Continuar')
    expect(await boton('Empezar')).toBeDefined()
    await tocar(/Ya está/)
    const dialogo = within(screen.getByRole('dialog'))
    await userEvent.type(dialogo.getByLabelText('Frase'), ' Vamos.')
    await userEvent.click(dialogo.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Volver a grabar: 1')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Empezar' })).toBeNull()

    await tocar(/Ya está. Vamos.*Volver a grabar/)
    await tocar('Volver a grabar')
    expect(screen.getByRole('dialog').textContent).toContain('3 de 3')
    await userEvent.click(await boton('Grabar'))
    await tocar('Parar')
    await boton('Repetir')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salir' }))
    expect(await boton('Empezar')).toBeDefined()
    expect((await leerTodo())!.grabaciones.get('8')!.texto).toBe('Ya está. Vamos.')
  })

  it('si no puede borrar, lo dice y no finge', async () => {
    await abrirAMedias()
    const original = indexedDB.deleteDatabase
    const espia = vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
      throw new Error('x')
    })
    await tocar('Borrar todo')
    expect((await screen.findByRole('alert')).textContent).toContain('No se ha podido borrar todo')
    expect(screen.queryByText('Todo borrado')).toBeNull()
    espia.mockImplementation(original.bind(indexedDB))
  })

  it('lo borrado en otra pestaña no reaparece al guardar', async () => {
    await abrirAMedias()
    await borrarTodo()
    await expect(guardarGrabacion('escena-1', toma('2', 'x'))).rejects.toThrow('ya no está')
    expect(await leerTodo()).toBeNull()
  })

  it('sin permiso de micro lo explica y no pierde nada', async () => {
    audio.sinMicro = true
    await abrirAMedias({ guardados: [] })
    await tocar('Continuar')
    await tocar('Grabar a LOLA')
    await tocar('Repetir')
    expect((await screen.findByRole('alert')).textContent).toContain('micro')
    expect((await leerTodo())!.grabaciones.size).toBe(4)
  })
})
