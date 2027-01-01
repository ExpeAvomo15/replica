// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ANA, ESCENA, ID, LEO, pdfDePrueba, separata } from './escena'
import { crearSupabaseFalso } from './supabaseFalso'

let falso = crearSupabaseFalso()
vi.mock('../src/lib/cliente', () => ({
  get supabase() {
    return falso.supabase
  },
}))

import { anotarPendiente, pendientesDe } from '../src/datos/pendientes'
import { borrarSeparata, guardarSeparata, limpiarPendientes } from '../src/datos/separatas'
import type { Original } from '../src/datos/separatas'

const RUTA = `${ANA}/${ID}/original.pdf`
const conPdf = (): Original => ({ tipo: 'pdf', archivo: pdfDePrueba() })
const AUDIO = `${ANA}/${ID}/linea-abc.mp3`
const nada = () => {
  expect(falso.fichas.size).toBe(0)
  expect(falso.archivos.size).toBe(0)
  expect(falso.audios.size).toBe(0)
}

beforeEach(() => {
  falso = crearSupabaseFalso()
  localStorage.clear()
})

describe('guardar', () => {
  it('guarda PDF y ficha en {user_id}/{separata_id}/', async () => {
    await guardarSeparata(ANA, ID, conPdf())
    expect([...falso.archivos.keys()]).toEqual([RUTA])
    expect(falso.fichas.get(ID)?.ruta_archivo).toBe(RUTA)
    expect(pendientesDe(ANA, 0)).toEqual([])
  })

  it('fija el tipo PDF aunque el móvil no lo informe', async () => {
    const archivo = new File(['%PDF-1.4'], 'x.pdf', { type: '' })
    await guardarSeparata(ANA, ID, { tipo: 'pdf', archivo })
    expect(falso.archivos.get(RUTA)?.type).toBe('application/pdf')
  })

  it('guarda texto sin archivo', async () => {
    await guardarSeparata(ANA, ID, { tipo: 'texto', texto: ESCENA })
    expect(falso.fichas.get(ID)?.texto_original).toBe(ESCENA)
    expect(falso.archivos.size).toBe(0)
  })

  it.each(['antes', 'despues'] as const)('si falla la subida (%s), no queda nada', async (f) => {
    falso.fallos.subir = f
    await expect(guardarSeparata(ANA, ID, conPdf())).rejects.toBeDefined()
    nada()
    expect(pendientesDe(ANA, 0)).toEqual([])
  })

  it('si falla la ficha, retira el archivo; el reintento funciona sin duplicar', async () => {
    falso.fallos.guardar = 'antes'
    await expect(guardarSeparata(ANA, ID, conPdf())).rejects.toBeDefined()
    nada()
    falso.arreglar()
    await guardarSeparata(ANA, ID, conPdf())
    expect(falso.fichas.size).toBe(1)
    expect(falso.archivos.size).toBe(1)
  })

  it('si la ficha se guardó pero se perdió la respuesta, lo da por bueno', async () => {
    falso.fallos.guardar = 'despues'
    await guardarSeparata(ANA, ID, conPdf())
    expect(falso.archivos.has(RUTA)).toBe(true)
  })

  it('sin red para deshacer, lo apunta y lo limpia más tarde', async () => {
    falso.fallos.guardar = 'antes'
    falso.fallos.leer = 'antes'
    await expect(guardarSeparata(ANA, ID, conPdf())).rejects.toBeDefined()
    expect(pendientesDe(ANA, 0)).toEqual([RUTA])
    falso.arreglar()
    anotarPendiente(RUTA, Date.now() - 3_600_000)
    await limpiarPendientes(ANA)
    nada()
    expect(pendientesDe(ANA, 0)).toEqual([])
  })

  it('la limpieza no toca un archivo que su ficha usa, ni subidas recientes o ajenas', async () => {
    await guardarSeparata(ANA, ID, conPdf())
    anotarPendiente(RUTA, 0)
    await limpiarPendientes(ANA)
    expect(falso.archivos.has(RUTA)).toBe(true)
    anotarPendiente(RUTA)
    expect(pendientesDe(ANA, 60_000)).toEqual([])
    expect(pendientesDe(LEO, 0)).toEqual([])
  })
})

describe('borrar', () => {
  const ficha = separata({ tipo_origen: 'pdf', ruta_archivo: RUTA, texto_original: null })
  beforeEach(() => {
    falso.fichas.set(ID, ficha)
    falso.archivos.set(RUTA, pdfDePrueba())
    falso.audios.set(AUDIO, pdfDePrueba())
  })

  it('borra archivo, audios y ficha', async () => {
    await borrarSeparata(ficha)
    nada()
  })

  it('si falla el archivo, conserva la ficha', async () => {
    falso.fallos.retirar = 'antes'
    await expect(borrarSeparata(ficha)).rejects.toBeDefined()
    expect(falso.fichas.has(ID)).toBe(true)
  })

  it('detecta un borrado que no borra nada', async () => {
    falso.retirarSinEfecto()
    await expect(borrarSeparata(ficha)).rejects.toThrow('No se han podido borrar los audios')
    falso.audios.clear()
    await expect(borrarSeparata(ficha)).rejects.toThrow('No se ha podido borrar el archivo')
    expect(falso.fichas.has(ID)).toBe(true)
  })

  it('si falla la ficha tras borrar el archivo, se puede reintentar', async () => {
    falso.fallos.borrarFicha = 'antes'
    await expect(borrarSeparata(ficha)).rejects.toBeDefined()
    falso.arreglar()
    await borrarSeparata(ficha)
    nada()
  })
})
