/** Todo lo de la escena vive aquí: IndexedDB de este dispositivo. Nunca sale de él. */
import { ErrorVisible } from '../lib/errores'
import type { Escena, Grabacion, Grabaciones } from './tipos'

const BASE = 'replica'
const PREFIJO = 'replica:'
/** El ajuste "Espera tras mi frase": lo único que sobrevive a "Réplica terminada". */
export const CLAVE_ESPERA = 'replica:espera'
const ESPERA_BORRADO_MS = 4000

const pedir = <T>(peticion: IDBRequest<T>) =>
  new Promise<T>((resolver, rechazar) => {
    peticion.onsuccess = () => resolver(peticion.result)
    peticion.onerror = () => rechazar(peticion.error)
  })

function abrir(): Promise<IDBDatabase> {
  const peticion = indexedDB.open(BASE, 1)
  peticion.onupgradeneeded = () => {
    peticion.result.createObjectStore('escena')
    peticion.result.createObjectStore('grabaciones')
  }
  return pedir(peticion)
}

/** Todo o nada. Cierra siempre: una conexión abierta impediría borrar. */
async function operar<T>(
  modo: IDBTransactionMode,
  hacer: (escena: IDBObjectStore, grabaciones: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await abrir()
  db.onversionchange = () => db.close()
  try {
    const tx = db.transaction(['escena', 'grabaciones'], modo)
    const fin = new Promise<void>((resolver, rechazar) => {
      tx.oncomplete = () => resolver()
      tx.onabort = () => rechazar(tx.error ?? new Error('No se ha podido guardar.'))
    })
    try {
      const resultado = await hacer(tx.objectStore('escena'), tx.objectStore('grabaciones'))
      await fin
      return resultado
    } catch (e) {
      fin.catch(() => {})
      try {
        tx.abort()
      } catch {
        // Ya estaba cerrada.
      }
      throw e
    }
  } finally {
    db.close()
  }
}

export const leerTodo = () =>
  operar('readonly', async (escena, grabaciones) => {
    const [actual, audios] = await Promise.all([
      pedir(escena.get('actual') as IDBRequest<Escena | undefined>),
      pedir(grabaciones.getAll() as IDBRequest<Grabacion[]>),
    ])
    if (!actual) return null
    const porLinea: Grabaciones = new Map(audios.map((g) => [g.lineaId, g]))
    return { escena: actual, grabaciones: porLinea }
  })

/** Una escena nueva sustituye a lo que hubiera. */
export const crearEscena = (nueva: Escena) =>
  operar('readwrite', async (escena, grabaciones) => {
    await Promise.all([pedir(grabaciones.clear()), pedir(escena.put(nueva, 'actual'))])
  })

/** Otra pestaña puede haberla borrado: lo borrado no reaparece. */
async function comprobarVigente(escena: IDBObjectStore, id: string) {
  const actual = await pedir(escena.get('actual') as IDBRequest<Escena | undefined>)
  if (actual?.id !== id) {
    throw new ErrorVisible('Esta escena ya no está en el dispositivo. Recarga la página.')
  }
}

export const guardarEscena = (nueva: Escena) =>
  operar('readwrite', async (escena) => {
    await comprobarVigente(escena, nueva.id)
    await pedir(escena.put(nueva, 'actual'))
  })

export const guardarGrabacion = (escenaId: string, grabacion: Grabacion) =>
  operar('readwrite', async (escena, grabaciones) => {
    await comprobarVigente(escena, escenaId)
    await pedir(grabaciones.put(grabacion, grabacion.lineaId))
  })

function borrarBase(): Promise<void> {
  return new Promise((resolver, rechazar) => {
    const reloj = setTimeout(() => rechazar(new Error('bloqueado')), ESPERA_BORRADO_MS)
    pedir(indexedDB.deleteDatabase(BASE))
      .then(() => resolver(), rechazar)
      .finally(() => clearTimeout(reloj))
  })
}

const clavesSobrantes = (almacen: Storage) =>
  Object.keys(almacen).filter((c) => c.startsWith(PREFIJO) && c !== CLAVE_ESPERA)

// La dirección github.io es común a otras webs: solo se toca lo que empieza por "replica".
const cachesPropias = async () =>
  'caches' in globalThis ? (await caches.keys()).filter((c) => c.startsWith(BASE)) : []

/** Quita los ajustes que dejaron versiones anteriores de la app. */
export function limpiarAjustesAntiguos() {
  for (const almacen of [localStorage, sessionStorage]) {
    for (const clave of clavesSobrantes(almacen)) almacen.removeItem(clave)
  }
}

async function quedaAlgo(): Promise<boolean> {
  if (clavesSobrantes(localStorage).length || clavesSobrantes(sessionStorage).length) return true
  if ((await cachesPropias()).length) return true
  if (typeof indexedDB.databases === 'function') {
    return (await indexedDB.databases()).some((b) => b.name === BASE)
  }
  // Navegadores sin databases(): se abre de nuevo y tiene que salir vacía.
  const cuantas = await operar('readonly', async (escena, grabaciones) => {
    const [a, b] = await Promise.all([pedir(escena.count()), pedir(grabaciones.count())])
    return a + b
  })
  await borrarBase()
  return cuantas > 0
}

/** Borra escena, grabaciones y copias, y comprueba que no queda nada. Si queda, lanza. */
export async function borrarTodo(): Promise<void> {
  let queda = true
  try {
    await operar('readwrite', async (escena, grabaciones) => {
      await Promise.all([pedir(escena.clear()), pedir(grabaciones.clear())])
    })
    await borrarBase()
    limpiarAjustesAntiguos()
    for (const c of await cachesPropias()) await caches.delete(c)
    queda = await quedaAlgo()
  } catch {
    // Se queda en true.
  }
  if (queda) {
    throw new ErrorVisible(
      'No se ha podido borrar todo. Cierra las demás pestañas de Réplica y vuelve a intentarlo.',
    )
  }
}
