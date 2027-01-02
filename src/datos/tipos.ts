export type Personaje = { id: string; nombre: string }

export type TipoLinea = 'dialogo' | 'acotacion' | 'encabezado'
/** Silencio antes de empezar a hablar. */
export type Pausa = 'ninguna' | 'corta' | 'larga'

/** Una línea de la escena con quienes la dicen (varios si hablan a la vez). */
export type Linea = {
  id: string
  tipo: TipoLinea
  texto: string
  acotacion: string | null
  pausa: Pausa
  personajes: string[]
}

export type Escena = {
  id: string
  personajes: Personaje[]
  lineas: Linea[]
  miPersonajeId: string | null
  /** Personajes cerrados con "Finalizar y guardar personaje". */
  guardados: string[]
}

/** Sonido ya recortado e igualado, en un solo canal. */
export type Audio = { muestras: Int16Array<ArrayBuffer>; frecuencia: number }

export type Grabacion = {
  lineaId: string
  /** El texto que se leyó: si la frase cambia, hay que volver a grabarla. */
  texto: string
  audio: Audio
}
export type Grabaciones = ReadonlyMap<string, Grabacion>
