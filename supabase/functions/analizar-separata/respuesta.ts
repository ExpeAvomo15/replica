const LATIDO_MS = 5000

/**
 * Manda espacios mientras se espera, para que el móvil no corte la conexión.
 * Delante de un JSON no cambian nada. Si la app deja de esperar, avisa a `cancelar`.
 */
export function responderConLatido(
  tarea: Promise<unknown>,
  cabeceras: Record<string, string>,
  cancelar: () => void,
): Response {
  const codificar = new TextEncoder()
  let reloj: ReturnType<typeof setInterval> | undefined
  let abierta = true
  const cuerpo = new ReadableStream<Uint8Array>({
    async start(salida) {
      const mandar = (texto: string) => {
        if (abierta) salida.enqueue(codificar.encode(texto))
      }
      mandar(' ')
      reloj = setInterval(() => mandar(' '), LATIDO_MS)
      const resultado = await tarea.catch(() => ({
        mensaje: 'No se ha podido preparar la escena.', reintentar: false, intentos: [],
      }))
      clearInterval(reloj)
      mandar(JSON.stringify(resultado))
      if (abierta) salida.close()
      abierta = false
    },
    cancel() {
      abierta = false
      clearInterval(reloj)
      cancelar()
    },
  })
  return new Response(cuerpo, {
    headers: { ...cabeceras, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
