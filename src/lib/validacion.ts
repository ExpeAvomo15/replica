export const MAX_BYTES_PDF = 10 * 1024 * 1024
export const MAX_TEXTO = 200_000
export const MAX_TITULO = 200

/** Devuelve el problema, o null si el PDF vale. Mira el contenido, no el nombre. */
export async function problemaDelPdf(archivo: File): Promise<string | null> {
  if (archivo.size === 0) return 'El archivo está vacío.'
  if (archivo.size > MAX_BYTES_PDF) {
    const mb = (archivo.size / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })
    return `El PDF pesa ${mb} MB y el máximo son 10 MB.`
  }
  try {
    const inicio = new TextDecoder('latin1').decode(await archivo.slice(0, 1024).arrayBuffer())
    return inicio.includes('%PDF-') ? null : 'Ese archivo no es un PDF.'
  } catch {
    return 'No se puede leer el archivo. Vuelve a elegirlo.'
  }
}

export function tituloDesdeArchivo(nombre: string): string {
  return nombre
    .replace(/\.pdf$/i, '')
    .replace(/[_\s]+/g, ' ')
    .trim()
    .slice(0, MAX_TITULO)
}
