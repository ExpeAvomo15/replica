import { Buffer } from 'node:buffer'
import type { Documento } from './claude.ts'

/** Control de acceso, antes de leer el guion o gastar saldo. */
export class ErrorHttp extends Error {
  readonly estado: number
  constructor(estado: number, mensaje: string) {
    super(mensaje)
    this.estado = estado
  }
}

const MAX_BYTES_PDF = 10 * 1024 * 1024
const MAX_TEXTO = 200_000

export async function autorizar(
  cabecera: string | null,
  permitido: string | undefined,
  leerUsuario: (token: string) => Promise<string | null>,
): Promise<void> {
  const token = /^Bearer (.+)$/i.exec(cabecera ?? '')?.[1]
  const usuario = token ? await leerUsuario(token) : null
  if (!usuario) throw new ErrorHttp(401, 'Tienes que iniciar sesión.')
  // Sin el secreto configurado no entra nadie.
  if (!permitido?.trim() || usuario.toLowerCase() !== permitido.trim().toLowerCase()) {
    throw new ErrorHttp(403, 'Este usuario no puede usar esta función.')
  }
}

/** El guion llega en la propia petición y solo existe en memoria. */
export async function leerPeticion(
  peticion: Request,
): Promise<{ documento: Documento; intento: 1 | 2 }> {
  const datos = await peticion.formData().catch(() => null)
  const intento = datos?.get('intento') === '2' ? 2 : 1
  const texto = datos?.get('texto')
  const pdf = datos?.get('pdf')
  if (typeof texto === 'string' && texto.trim()) {
    // El formulario cambia los saltos de línea a CRLF.
    if (texto.replace(/\r\n/g, '\n').length > MAX_TEXTO) {
      throw new ErrorHttp(413, 'El texto es demasiado largo.')
    }
    return { documento: { tipo: 'texto', texto }, intento }
  }
  if (pdf instanceof File && pdf.size > 0) {
    if (pdf.size > MAX_BYTES_PDF) throw new ErrorHttp(413, 'El PDF supera los 10 MB.')
    const base64 = Buffer.from(await pdf.arrayBuffer()).toString('base64')
    return { documento: { tipo: 'pdf', base64 }, intento }
  }
  throw new ErrorHttp(400, 'Falta la separata.')
}
