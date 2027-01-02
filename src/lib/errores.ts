/** Error con un mensaje ya escrito para enseñarlo en pantalla. */
export class ErrorVisible extends Error {}

interface ErrorSupabase {
  message?: string
  code?: string
  status?: number | string
  statusCode?: number | string
}

const SIN_CONEXION = /failed to fetch|load failed|networkerror|network request failed|fetch failed/i

/** Explica qué ha pasado en una frase, sin jerga. */
export function explicarError(error: unknown, accion: string): string {
  if (error instanceof ErrorVisible) return error.message
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return `${accion} No queda espacio en el dispositivo.`
  }
  const e = (error ?? {}) as ErrorSupabase
  const mensaje = e.message ?? ''
  const estado = Number(e.statusCode ?? e.status)
  if (SIN_CONEXION.test(mensaje)) return `${accion} Parece que no hay conexión.`
  if (e.code === 'invalid_credentials') return 'El email o la contraseña no son correctos.'
  if (e.code === 'email_not_confirmed') return 'Ese email está sin confirmar en Supabase.'
  if (estado === 429) return 'Demasiados intentos seguidos. Espera un minuto.'
  if (estado === 413) return 'El PDF supera los 10 MB.'
  if (estado === 401 || e.code === 'PGRST301' || /jwt expired/i.test(mensaje)) {
    return 'La sesión ha caducado. Sal y vuelve a entrar.'
  }
  return mensaje ? `${accion} Detalle: ${mensaje}` : accion
}
