export type TipoOrigen = 'pdf' | 'texto'
export type Estado = 'subida' | 'procesando' | 'lista' | 'error'

// "type" y no "interface": supabase-js necesita tipos indexables.
export type Separata = {
  id: string
  user_id: string
  titulo: string
  proyecto: string
  /** AAAA-MM-DD, sin hora ni zona. */
  fecha_limite: string | null
  tipo_origen: TipoOrigen
  ruta_archivo: string | null
  texto_original: string | null
  estado: Estado
  mensaje_error: string | null
  creada_en: string
  actualizada_en: string
}

/** Lo que pinta la lista: sin el texto completo, que puede ser largo. */
export type SeparataResumen = Omit<Separata, 'texto_original' | 'user_id' | 'actualizada_en'>

type SeparataNueva = Pick<Separata, 'id' | 'user_id' | 'titulo' | 'tipo_origen'> & Partial<Separata>

export type BaseDeDatos = {
  public: {
    Tables: {
      separatas: {
        Row: Separata
        Insert: SeparataNueva
        Update: Partial<Separata>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
  }
}
