/** Control de acceso de todas las funciones, antes de tocar la base de datos o gastar saldo. */
export class ErrorHttp extends Error {
  readonly estado: number
  constructor(estado: number, mensaje: string) {
    super(mensaje)
    this.estado = estado
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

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

export async function leerPeticion(peticion: Request) {
  const cuerpo = (await peticion.json().catch(() => null)) as Record<string, unknown> | null
  const separataId = cuerpo?.['separata_id']
  if (!esUuid(separataId)) {
    throw new ErrorHttp(400, 'Falta la separata.')
  }
  return { separataId, reintento: cuerpo?.['reintento'] === true }
}
