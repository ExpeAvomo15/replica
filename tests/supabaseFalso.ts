import type { Separata } from '../src/datos/tipos'
import { separata } from './escena'

const SIN_RED = { message: 'TypeError: Failed to fetch' }

type Operacion = 'subir' | 'firmar' | 'guardar' | 'leer' | 'retirar' | 'borrarFicha'
/** antes: falla sin hacer nada. despues: lo hace, pero se pierde la respuesta. */
type Fallo = 'antes' | 'despues'

/** Supabase en memoria, con averías a la carta. */
export function crearSupabaseFalso() {
  const fichas = new Map<string, Separata>()
  const archivos = new Map<string, File>()
  const fallos: Partial<Record<Operacion, Fallo>> = {}
  let retirarNoHaceNada = false

  async function ejecutar<T>(op: Operacion, hacer: () => T) {
    if (fallos[op] === 'antes') return { data: null, error: SIN_RED }
    const data = hacer()
    return fallos[op] === 'despues' ? { data: null, error: SIN_RED } : { data, error: null }
  }

  const supabase = {
    from: () => ({
      select: () => ({
        eq: (_c: string, id: string) => ({
          maybeSingle: () => ejecutar('leer', () => fichas.get(id) ?? null),
        }),
      }),
      upsert: (f: Partial<Separata> & { id: string }) =>
        ejecutar('guardar', () => void fichas.set(f.id, separata({ ...fichas.get(f.id), ...f }))),
      delete: () => ({
        eq: (_c: string, id: string) => ejecutar('borrarFicha', () => void fichas.delete(id)),
      }),
    }),
    storage: {
      from: () => ({
        upload: (ruta: string, archivo: File) =>
          ejecutar('subir', () => void archivos.set(ruta, archivo)),
        remove: (rutas: string[]) =>
          ejecutar('retirar', () =>
            retirarNoHaceNada ? [] : rutas.filter((r) => archivos.delete(r)).map((name) => ({ name })),
          ),
        list: async (carpeta: string) => ({
          data: [...archivos.keys()]
            .filter((r) => r.startsWith(`${carpeta}/`))
            .map((r) => ({ name: r.slice(carpeta.length + 1) })),
          error: null,
        }),
        createSignedUrl: (ruta: string) =>
          ejecutar('firmar', () => ({ signedUrl: `https://firmada.test/${ruta}` })),
      }),
    },
  }

  return {
    supabase,
    fichas,
    archivos,
    fallos,
    retirarSinEfecto: () => void (retirarNoHaceNada = true),
    arreglar: () => {
      for (const op of Object.keys(fallos) as Operacion[]) delete fallos[op]
    },
  }
}
