import type { Estado } from '../datos/tipos'

const TEXTO: Record<Estado, string> = {
  subida: 'Subida',
  procesando: 'Procesando',
  lista: 'Lista',
  error: 'Error',
}

export function EtiquetaEstado({ estado }: { estado: Estado }) {
  return <span className={`etiqueta estado-${estado}`}>{TEXTO[estado]}</span>
}
