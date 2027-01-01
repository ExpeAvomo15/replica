/**
 * Diario de subidas sin confirmar. Se anota la ruta ANTES de subir y se tacha
 * cuando la ficha existe o el archivo se ha retirado. Si se corta la conexión
 * o se cierra el navegador a medias, queda apuntado y se limpia más tarde.
 */
const CLAVE = 'replica:subidas-pendientes'

type Diario = Record<string, number>

function leer(): Diario {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(CLAVE) ?? '{}')
    return valor && typeof valor === 'object' ? (valor as Diario) : {}
  } catch {
    return {}
  }
}

function escribir(diario: Diario) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(diario))
  } catch {
    // Sin almacenamiento local la subida sigue; solo se pierde esta red extra.
  }
}

export function anotarPendiente(ruta: string, ahora = Date.now()) {
  escribir({ ...leer(), [ruta]: ahora })
}

export function tacharPendiente(ruta: string) {
  const { [ruta]: _, ...resto } = leer()
  escribir(resto)
}

/** Rutas de este usuario con más de `edadMs`: las recientes pueden seguir subiendo. */
export function pendientesDe(userId: string, edadMs: number, ahora = Date.now()): string[] {
  return Object.entries(leer())
    .filter(([ruta, desde]) => ruta.startsWith(`${userId}/`) && ahora - desde >= edadMs)
    .map(([ruta]) => ruta)
}
