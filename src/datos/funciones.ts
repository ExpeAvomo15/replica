import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../lib/cliente'
import { ErrorVisible } from '../lib/errores'

/** La función trabaja con la sesión de quien la llama: que no caduque a mitad. */
const MARGEN_SESION_S = 5 * 60

export async function llamarFuncion(
  nombre: 'analizar-separata' | 'voces',
  cuerpo: Record<string, unknown>,
  siFalla: string,
): Promise<void> {
  const { data } = await supabase.auth.getSession()
  if ((data.session?.expires_at ?? 0) - Date.now() / 1000 < MARGEN_SESION_S) {
    const { error } = await supabase.auth.refreshSession()
    if (error) throw error
  }
  const { error } = await supabase.functions.invoke(nombre, { body: cuerpo })
  if (error instanceof FunctionsHttpError) {
    const respuesta = (await error.context.json().catch(() => null)) as { mensaje?: string } | null
    throw new ErrorVisible(respuesta?.mensaje ?? siFalla)
  }
  if (error) throw new ErrorVisible(`${siFalla} Revisa la conexión.`)
}
