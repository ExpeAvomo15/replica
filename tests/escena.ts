import type { Escena, Linea } from '../src/datos/tipos'

/** Escena inventada para las pruebas. No es una separata real. */
export const ESCENA = `INT. FARO ABANDONADO - NOCHE

NEREA
¿Oyes eso? La sirena lleva apagada veinte años.

BRUNO
Entonces alguien ha subido antes que nosotros.

NEREA
O nunca llegó a bajar.`

export const ANA = '11111111-1111-4111-8111-111111111111'
export const LEO = '22222222-2222-4222-8222-222222222222'

export const pdfDePrueba = (nombre = 'el_faro.pdf') =>
  new File(['%PDF-1.4\n% escena inventada\n%%EOF'], nombre, { type: 'application/pdf' })

const linea = (id: string, texto: string, personajes: string[], acotacion: string | null = null): Linea => ({
  id, texto, personajes, acotacion, pausa: 'ninguna', tipo: 'dialogo',
})
export const ESCENA_LISTA: Escena = {
  id: 'escena-1',
  miPersonajeId: null,
  guardados: [],
  personajes: [{ id: 'n', nombre: 'NEREA' }, { id: 'b', nombre: 'BRUNO' }, { id: 'l', nombre: 'LOLA' }],
  lineas: [
    { ...linea('1', 'INT. FARO', []), tipo: 'encabezado' },
    linea('2', '¿Oyes eso?', ['n'], '(susurrando)'),
    linea('3', 'No.', ['b']),
    linea('4', '¡Corre!', ['n', 'b']),
    linea('5', 'Esperadme.', ['l']),
    linea('6', '¡Cuidado!', ['l', 'n']),
    linea('7', '...', ['l']),
    linea('8', 'Ya está.', ['n']),
  ],
}
