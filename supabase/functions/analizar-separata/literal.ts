/** Comprueba que una frase está en el original y la devuelve tal como allí aparece. */

const EQUIVALE: Record<string, string> = {
  '“': '"', '”': '"', '«': '"', '»': '"', '„': '"',
  '‘': "'", '’': "'", '´': "'", '`': "'",
  '–': '-', '—': '-', '―': '-', '‑': '-',
  '…': '...',
}
const INVISIBLE = /[\u00ad\u200b-\u200d\ufeff]/
const LETRA = /[\p{L}\p{N}]/u
/** Cabecera, número de página y "(CONT.)" caben de sobra entre las dos mitades. */
const SALTO_MAXIMO = 400

interface Normalizado {
  texto: string
  /** Para cada carácter normalizado, su posición en el original. */
  posicion: number[]
}

function normalizar(original: string): Normalizado {
  let texto = ''
  const posicion: number[] = []
  for (let i = 0; i < original.length; i++) {
    const c = original[i]!
    if (INVISIBLE.test(c)) continue
    const nuevo = /\s/.test(c) ? (texto.endsWith(' ') ? '' : ' ') : (EQUIVALE[c] ?? c)
    for (const n of nuevo) {
      texto += n
      posicion.push(i)
    }
  }
  return { texto, posicion }
}

export function crearBuscador(originalCrudo: string): (frase: string) => string | null {
  const original = originalCrudo.normalize('NFC')
  const n = normalizar(original)

  /** Busca respetando palabras completas: "No" no vale dentro de "Noche". */
  function buscar(aguja: string, desde: number, hasta = Infinity): number {
    for (let i = n.texto.indexOf(aguja, desde); i !== -1; i = n.texto.indexOf(aguja, i + 1)) {
      if (i > hasta) return -1
      const fin = i + aguja.length
      const pegadoAntes = LETRA.test(aguja[0]!) && LETRA.test(n.texto[i - 1] ?? ' ')
      const pegadoDespues = LETRA.test(aguja.at(-1)!) && LETRA.test(n.texto[fin] ?? ' ')
      if (!pegadoAntes && !pegadoDespues) return i
    }
    return -1
  }
  const copiar = (inicio: number, largo: number) =>
    original
      .slice(n.posicion[inicio], n.posicion[inicio + largo - 1]! + 1)
      .replace(/\s+/g, ' ')

  return (frase) => {
    const aguja = normalizar(frase.normalize('NFC')).texto.trim()
    if (!aguja) return null
    const entera = buscar(aguja, 0)
    if (entera !== -1) return copiar(entera, aguja.length)

    // Réplica partida por un salto de página: dos trozos cercanos, en orden.
    for (let corte = aguja.lastIndexOf(' '); corte > 0; corte = aguja.lastIndexOf(' ', corte - 1)) {
      const a = aguja.slice(0, corte)
      const b = aguja.slice(corte + 1)
      for (let i = buscar(a, 0); i !== -1; i = buscar(a, i + 1)) {
        const fin = i + a.length
        const j = buscar(b, fin, fin + SALTO_MAXIMO)
        if (j !== -1) return `${copiar(i, a.length)} ${copiar(j, b.length)}`
      }
    }
    return null
  }
}
