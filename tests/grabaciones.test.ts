import { expect, it } from 'vitest'
import type { Escena, Grabacion } from '../src/datos/tipos'
import { prepararTurnos } from '../src/ensayo/turnos'
import { dondeSeguir, estadoDeFrase, estaGuardado, papelesPorGrabar } from '../src/lib/grabaciones'
import { ESCENA_LISTA } from './escena'

const escena: Escena = { ...ESCENA_LISTA, miPersonajeId: 'b' }
const grabar = (...ids: string[]) =>
  new Map<string, Grabacion>(
    ids.map((id) => [id, {
      lineaId: id,
      texto: escena.lineas.find((l) => l.id === id)!.texto,
      audio: { muestras: new Int16Array(Number(id)), frecuencia: 48_000 },
    }]),
  )
const TODAS = grabar('2', '5', '6', '8')

it('pide solo las frases de los demás, y las compartidas una sola vez', () => {
  const pide = (yo: string) =>
    papelesPorGrabar({ ...escena, miPersonajeId: yo }).map((p) => [p.personaje.nombre, p.lineas.map((l) => l.id)])
  expect(pide('b')).toEqual([['NEREA', ['2', '6', '8']], ['LOLA', ['5']]])
  expect(pide('l')).toEqual([['NEREA', ['2', '4', '8']], ['BRUNO', ['3']]])
  expect(papelesPorGrabar({ ...escena, miPersonajeId: null })).toEqual([])
})

it('si cambia el texto, toca volver a grabarla', () => {
  const linea = escena.lineas[1]!
  expect(estadoDeFrase(linea, new Map())).toBe('sin grabar')
  expect(estadoDeFrase(linea, TODAS)).toBe('grabada')
  expect(estadoDeFrase({ ...linea, texto: 'Otra' }, TODAS)).toBe('volver a grabar')
})

it('sigue donde lo dejé y solo está guardado si lo cierro con todo grabado', () => {
  const nerea = papelesPorGrabar(escena)[0]!
  expect(dondeSeguir(nerea, escena, grabar('2'))).toBe(1)
  expect(dondeSeguir(nerea, escena, TODAS)).toBe(2)
  expect(estaGuardado(nerea, escena, TODAS)).toBe(false)
  const cerrada = { ...escena, guardados: ['n'] }
  expect(estaGuardado(nerea, cerrada, TODAS)).toBe(true)
  expect(dondeSeguir(nerea, cerrada, TODAS)).toBe(0)
  expect(estaGuardado(nerea, cerrada, grabar('2'))).toBe(false)
})

it('en el ensayo cada grabación va en su sitio y mi personaje no suena nunca', () => {
  const turnos = prepararTurnos(escena, grabar('2', '3', '4', '5', '6', '8')) // sobran dos mías antiguas
  expect(turnos.map((t) => [t.lineaId, t.app && (t.app.audio?.muestras.length ?? 'silencio')])).toEqual([
    ['2', 2], ['3', null], ['4', null], ['5', 5], ['6', 6], ['7', 'silencio'], ['8', 8],
  ])
  expect(() => prepararTurnos(escena, grabar('2'))).toThrow('Falta alguna frase')
})
