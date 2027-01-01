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
  mi_personaje_id: string | null
  resumen: string | null
  analisis_id: string | null
  analisis_iniciado_en: string | null
  analisis_intento: number
  analisis_reintentar: boolean
}

export type Sexo = 'mujer' | 'hombre' | 'otro' | 'sin determinar'

export type Personaje = {
  id: string
  user_id: string
  separata_id: string
  orden: number
  nombre: string
  sexo: Sexo
  edad: string | null
  caracter: string | null
  relacion: string | null
  acento: string | null
}

export type TipoLinea = 'dialogo' | 'acotacion' | 'encabezado'

type FilaLinea = {
  id: string
  user_id: string
  separata_id: string
  orden: number
  tipo: TipoLinea
  texto: string
  acotacion: string | null
}

type FilaLineaPersonaje = {
  linea_id: string
  personaje_id: string
  separata_id: string
  user_id: string
}

/** Una línea de la escena con quienes la dicen (varios si hablan a la vez). */
export type Linea = Pick<FilaLinea, 'id' | 'tipo' | 'texto' | 'acotacion'> & {
  personajes: string[]
}

export type Escena = { personajes: Personaje[]; lineas: Linea[] }

type Tabla<Fila> = {
  Row: Fila
  Insert: Partial<Fila>
  Update: Partial<Fila>
  Relationships: []
}

/** Lo que pinta la lista: sin el texto completo, que puede ser largo. */
export type SeparataResumen = Pick<
  Separata,
  | 'id'
  | 'titulo'
  | 'proyecto'
  | 'fecha_limite'
  | 'tipo_origen'
  | 'ruta_archivo'
  | 'estado'
  | 'mensaje_error'
  | 'creada_en'
>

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
      personajes: Tabla<Personaje>
      lineas: Tabla<FilaLinea>
      lineas_personajes: Tabla<FilaLineaPersonaje>
    }
    Views: Record<string, never>
    Functions: {
      liberar_analisis_atascados: { Args: Record<string, never>; Returns: undefined }
      guardar_linea: {
        Args: {
          p_separata: string
          p_linea: string | null
          p_despues_de: string | null
          p_tipo: TipoLinea
          p_texto: string
          p_acotacion: string | null
          p_personajes: string[]
        }
        Returns: string
      }
      mover_linea: { Args: { p_linea: string; p_subir: boolean }; Returns: undefined }
      unir_personajes: { Args: { p_sobra: string; p_queda: string }; Returns: undefined }
    }
  }
}
