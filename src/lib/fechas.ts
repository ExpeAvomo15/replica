/** Fecha local en AAAA-MM-DD. No usa UTC: a la 1:00 en España ya es "hoy". */
export function hoyLocal(ahora = new Date()): string {
  const mes = String(ahora.getMonth() + 1).padStart(2, '0')
  const dia = String(ahora.getDate()).padStart(2, '0')
  return `${ahora.getFullYear()}-${mes}-${dia}`
}

export function estaVencida(fecha: string | null, hoy: string): boolean {
  return fecha !== null && fecha < hoy
}

/** Días de calendario entre dos fechas AAAA-MM-DD. */
function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000)
}

export function fechaCorta(fecha: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(fecha))
}

export function describirPlazo(fecha: string | null, hoy: string): string {
  if (fecha === null) return 'Sin fecha'
  const dias = diasEntre(hoy, fecha)
  if (dias === 0) return 'Hoy'
  if (dias === 1) return 'Mañana'
  if (dias > 1) return `En ${dias} días`
  return dias === -1 ? 'Venció ayer' : `Venció hace ${-dias} días`
}

interface Ordenable {
  fecha_limite: string | null
  creada_en: string
}

/**
 * 1) de hoy en adelante, la más cercana primero; 2) sin fecha; 3) vencidas,
 * la más reciente primero. A igualdad, la última creada va antes.
 */
export function ordenarPorPlazo<T extends Ordenable>(lista: readonly T[], hoy: string): T[] {
  const grupo = (s: T) => (s.fecha_limite === null ? 1 : estaVencida(s.fecha_limite, hoy) ? 2 : 0)
  return [...lista].sort((a, b) => {
    const g = grupo(a)
    if (g !== grupo(b)) return g - grupo(b)
    const porFecha = (a.fecha_limite ?? '').localeCompare(b.fecha_limite ?? '')
    if (porFecha !== 0) return g === 2 ? -porFecha : porFecha
    return Date.parse(b.creada_en) - Date.parse(a.creada_en)
  })
}
