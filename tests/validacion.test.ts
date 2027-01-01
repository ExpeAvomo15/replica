import { expect, it } from 'vitest'
import { explicarError } from '../src/lib/errores'
import { MAX_BYTES_PDF, problemaDelPdf, tituloDesdeArchivo } from '../src/lib/validacion'
import { pdfDePrueba } from './escena'

const conTamano = (bytes: number) => {
  const datos = new Uint8Array(bytes)
  datos.set(new TextEncoder().encode('%PDF-1.4'))
  return new File([datos], 'x.pdf')
}

it('acepta un PDF de hasta 10 MB y rechaza el resto', async () => {
  expect(await problemaDelPdf(pdfDePrueba())).toBeNull()
  expect(await problemaDelPdf(conTamano(MAX_BYTES_PDF))).toBeNull()
  expect(await problemaDelPdf(conTamano(MAX_BYTES_PDF + 1))).toContain('10 MB')
  expect(await problemaDelPdf(new File([], 'x.pdf'))).toContain('vacío')
  expect(await problemaDelPdf(new File(['hola'], 'falso.pdf'))).toContain('no es un PDF')
})

it('propone un título a partir del archivo', () => {
  expect(tituloDesdeArchivo('el_faro  v2.PDF')).toBe('el faro v2')
})

it('explica los errores habituales', () => {
  expect(explicarError({ message: 'Failed to fetch' }, 'No se pudo.')).toContain('conexión')
  expect(explicarError({ code: 'invalid_credentials' }, '')).toContain('contraseña')
  expect(explicarError({ statusCode: '413' }, '')).toContain('10 MB')
})
