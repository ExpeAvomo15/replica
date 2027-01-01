import { expect, it } from 'vitest'
import type { Linea } from '../src/datos/tipos'
import { contarReplicas, esMia, lineasQueDiceLaApp } from '../src/lib/replicas'

const linea = (id: string, tipo: Linea['tipo'], personajes: string[]): Linea => ({
  id, tipo, personajes, texto: `texto ${id}`, acotacion: '(susurrando)', ritmo: 'lento', pausa: 'larga',
})
const LINEAS = [
  linea('encabezado', 'encabezado', []),
  linea('mia', 'dialogo', ['yo']),
  linea('otra', 'dialogo', ['ana']),
  linea('accion', 'acotacion', []),
  linea('juntos', 'dialogo', ['ana', 'yo']),
  linea('otros-dos', 'dialogo', ['ana', 'luis']),
  linea('sin-dueño', 'dialogo', []),
  linea('otra-2', 'dialogo', ['luis']),
]
const dichas = (mio: string | null, lineas = LINEAS) => lineasQueDiceLaApp(lineas, mio).map((l) => l.id)

it('la app dice solo los diálogos de otros, en orden', () => {
  expect(dichas('yo')).toEqual(['otra', 'otros-dos', 'otra-2'])
})

it('nunca dice una frase mía, sea cual sea mi personaje', () => {
  for (const mio of ['yo', 'ana', 'luis']) {
    const suyas = lineasQueDiceLaApp(LINEAS, mio)
    expect(suyas.some((l) => l.personajes.includes(mio))).toBe(false)
    expect(suyas.every((l) => l.tipo === 'dialogo')).toBe(true)
  }
})

it('una acotación no se dice aunque tenga personaje por error', () => {
  expect(dichas('yo', [linea('x', 'acotacion', ['ana']), linea('y', 'encabezado', ['ana'])])).toEqual([])
})

it('sin personaje elegido no dice nada', () => {
  expect(dichas(null)).toEqual([])
  expect(dichas('')).toEqual([])
})

it('reconoce y cuenta mis réplicas, también las compartidas', () => {
  expect(contarReplicas(LINEAS, 'yo')).toBe(2)
  expect(esMia(LINEAS[3]!, 'yo')).toBe(false)
  expect(esMia(LINEAS[1]!, null)).toBe(false)
})
