import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { firmarUrl, SEGUNDOS_URL } from '../datos/separatas'
import { explicarError } from './errores'

/** Se renueva con dos minutos de margen antes de caducar. */
const VIDA_UTIL_MS = (SEGUNDOS_URL - 120) * 1000
const REVISION_MS = 30_000

interface Firmada {
  url: string
  hasta: number
}

/**
 * Mantiene lista una URL firmada para que el enlace sea un enlace normal, que
 * Safari nunca bloquea. Si al tocar no hay URL vigente, abre la pestaña en el
 * propio toque y la dirige al PDF cuando llega la URL.
 */
export function usarUrlPdf(ruta: string) {
  const [firmada, setFirmada] = useState<Firmada | null>(null)
  const [error, setError] = useState('')
  const enCurso = useRef<Promise<string> | null>(null)

  const renovar = useCallback((): Promise<string> => {
    enCurso.current ??= firmarUrl(ruta)
      .then((url) => {
        setFirmada({ url, hasta: Date.now() + VIDA_UTIL_MS })
        setError('')
        return url
      })
      .finally(() => {
        enCurso.current = null
      })
    return enCurso.current
  }, [ruta])

  const hasta = firmada?.hasta ?? 0
  useEffect(() => {
    // En segundo plano los temporizadores se paran: también se revisa al volver.
    const revisar = () => {
      if (document.visibilityState === 'visible' && Date.now() >= hasta) {
        renovar().catch(() => {
          // En silencio: si hace falta, el error sale al tocar el enlace.
        })
      }
    }
    revisar()
    const reloj = setInterval(revisar, REVISION_MS)
    document.addEventListener('visibilitychange', revisar)
    window.addEventListener('pageshow', revisar)
    return () => {
      clearInterval(reloj)
      document.removeEventListener('visibilitychange', revisar)
      window.removeEventListener('pageshow', revisar)
    }
  }, [hasta, renovar])

  const alTocar = (evento: MouseEvent<HTMLAnchorElement>) => {
    setError('')
    if (firmada && Date.now() < firmada.hasta) return // enlace normal

    evento.preventDefault()
    const pestana = window.open('', '_blank')
    if (pestana) {
      pestana.opener = null
      pestana.document.title = 'Abriendo PDF…'
    }
    renovar().then(
      (url) => {
        if (pestana) pestana.location.replace(url)
        else setError('El PDF ya está listo. Toca otra vez para abrirlo.')
      },
      (e: unknown) => {
        pestana?.close()
        setError(explicarError(e, 'No se ha podido abrir el PDF.'))
      },
    )
  }

  return { href: firmada?.url ?? '#', alTocar, error }
}
