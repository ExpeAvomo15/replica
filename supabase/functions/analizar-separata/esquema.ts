import { z } from 'zod'

const PersonajeSchema = z.object({ nombre: z.string() })

const LineaSchema = z.object({
  tipo: z.enum(['dialogo', 'acotacion', 'encabezado']),
  personajes: z.array(z.int()),
  acotacion: z.string().nullable(),
  texto: z.string(),
  pausa: z.enum(['ninguna', 'corta', 'larga']),
})

/** Lo que se le pide a Claude. Las reglas que el esquema no expresa van en validar(). */
export const EscenaSchema = z.object({
  personajes: z.array(PersonajeSchema),
  lineas: z.array(LineaSchema),
})

export type Escena = z.infer<typeof EscenaSchema>
