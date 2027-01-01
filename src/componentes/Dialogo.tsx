import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'

interface Props {
  titulo: string
  /** Mientras trabaja no se puede cerrar. */
  ocupado?: boolean
  alCerrar: () => void
  children: ReactNode
}

export function Dialogo({ titulo, ocupado = false, alCerrar, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (!ocupado) alCerrar()
      }}
    >
      <h2 id={id}>{titulo}</h2>
      {children}
    </dialog>
  )
}
