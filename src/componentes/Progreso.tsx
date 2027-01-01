import { useEffect, useState } from 'react'

export function Progreso({ desde }: { desde: string | null }) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(reloj)
  }, [])
  const segundos = desde ? Math.max(0, Math.round((ahora - Date.parse(desde)) / 1000)) : 0
  return (
    <section className="progreso">
      <p role="status">Preparando la escena…</p>
      <div className="barra-progreso" aria-hidden="true" />
      <p className="aviso">{segundos} s. Puede tardar hasta dos minutos y medio.</p>
    </section>
  )
}
