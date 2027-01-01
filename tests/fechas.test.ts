import { expect, it } from 'vitest'
import { describirPlazo, estaVencida, hoyLocal, ordenarPorPlazo } from '../src/lib/fechas'

const HOY = '2027-01-10'

it('ordena: próximas, sin fecha y vencidas al final', () => {
  const s = (fecha_limite: string | null, creada_en = '2027-01-01T00:00:00Z') => ({
    fecha_limite,
    creada_en,
  })
  const lista = [s('2027-01-02'), s(null), s('2027-03-01'), s('2027-01-09'), s(HOY), s('2027-01-11')]
  expect(ordenarPorPlazo(lista, HOY).map((x) => x.fecha_limite)).toEqual([
    HOY,
    '2027-01-11',
    '2027-03-01',
    null,
    '2027-01-09',
    '2027-01-02',
  ])
  const sinFecha = [s(null, '2027-01-01T00:00:00Z'), s(null, '2027-01-05T00:00:00Z')]
  expect(ordenarPorPlazo(sinFecha, HOY)[0]?.creada_en).toBe('2027-01-05T00:00:00Z')
})

it('la que vence hoy no está vencida', () => {
  expect(estaVencida(HOY, HOY)).toBe(false)
  expect(estaVencida('2027-01-09', HOY)).toBe(true)
  expect(estaVencida(null, HOY)).toBe(false)
})

it('describe el plazo', () => {
  const plazos = [null, HOY, '2027-01-11', '2027-01-13', '2027-01-09', '2027-01-05']
  expect(plazos.map((f) => describirPlazo(f, HOY))).toEqual([
    'Sin fecha',
    'Hoy',
    'Mañana',
    'En 3 días',
    'Venció ayer',
    'Venció hace 5 días',
  ])
})

it('usa el día local, no el UTC', () => {
  expect(hoyLocal(new Date(2027, 0, 5, 0, 30))).toBe('2027-01-05')
  expect(hoyLocal(new Date(2027, 0, 5, 23, 30))).toBe('2027-01-05')
})
