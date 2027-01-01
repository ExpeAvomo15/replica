import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { EscenaDePrueba } from './escenas.ts'

/** Los PDF se crean al momento y no se guardan: en el repo no entra ninguno. */
const ANCHO = 595
const ALTO = 842
const MARGEN = 70
const CUERPO = 12
const COLUMNAS = 62

function partir(texto: string): string[] {
  return texto.split('\n').flatMap((parrafo) => {
    const filas: string[] = ['']
    for (const palabra of parrafo.split(' ')) {
      const actual = filas.at(-1)!
      if (actual && actual.length + 1 + palabra.length > COLUMNAS) filas.push(palabra)
      else filas[filas.length - 1] = actual ? `${actual} ${palabra}` : palabra
    }
    return filas
  })
}

const pie = (i: number, total: number) => `Página ${i + 1} de ${total}`
const MARCA_DE_AGUA = 'ACTOR DE PRUEBA'

export async function pdfConTexto(e: EscenaDePrueba): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const letra = await pdf.embedFont(StandardFonts.Courier)
  e.paginas.forEach((texto, i) => {
    const hoja = pdf.addPage([ANCHO, ALTO])
    const poner = (t: string, y: number, size = CUERPO, opacity = 1) =>
      hoja.drawText(t, { x: MARGEN, y, size, font: letra, opacity })
    poner(MARCA_DE_AGUA, ALTO / 2, 40, 0.12)
    poner(e.cabecera, ALTO - 40, 9)
    partir(texto).forEach((fila, n) => poner(fila, ALTO - 80 - n * 14))
    poner(pie(i, e.paginas.length), 30, 9)
  })
  return pdf.save()
}

/** Solo imagen, algo torcida, gris y con motas, como salida de un escáner. */
export async function pdfEscaneado(e: EscenaDePrueba): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const escala = 2
  for (const [i, texto] of e.paginas.entries()) {
    const lienzo = createCanvas(ANCHO * escala, ALTO * escala)
    const c = lienzo.getContext('2d')
    c.fillStyle = '#efede8'
    c.fillRect(0, 0, lienzo.width, lienzo.height)
    c.scale(escala, escala)
    c.rotate(0.008)
    c.fillStyle = 'rgba(0,0,0,0.1)'
    c.font = '40px monospace'
    c.fillText(MARCA_DE_AGUA, MARGEN, ALTO / 2)
    c.fillStyle = '#333'
    c.font = '9px monospace'
    c.fillText(e.cabecera, MARGEN, 40)
    c.fillText(pie(i, e.paginas.length), MARGEN, ALTO - 30)
    c.font = `${CUERPO}px monospace`
    partir(texto).forEach((fila, n) => c.fillText(fila, MARGEN, 80 + n * 14))
    for (let m = 0; m < 400; m++) {
      // Motas siempre iguales: la prueba tiene que ser repetible.
      c.fillRect((m * 7919) % ANCHO, (m * 104729) % ALTO, 0.6, 0.6)
    }
    const imagen = await pdf.embedJpg(await lienzo.encode('jpeg', 70))
    pdf.addPage([ANCHO, ALTO]).drawImage(imagen, { x: 0, y: 0, width: ANCHO, height: ALTO })
  }
  return pdf.save()
}
