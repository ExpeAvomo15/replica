import { useEffect, useState } from 'react'
import { usarPantallaEncendida } from '../ensayo/pantallaEncendida'

export function Progreso() {
  const [segundos, setSegundos] = useState(0)
  usarPantallaEncendida() // si se apaga, el móvil corta la conexión
  useEffect(() => {
    const inicio = Date.now()
    const reloj = setInterval(() => setSegundos(Math.round((Date.now() - inicio) / 1000)), 1000)
    return () => clearInterval(reloj)
  }, [])
  return (
    <section className="progreso">
      <p role="status">Preparando la escena…</p>
      <div className="barra-progreso" aria-hidden="true" />
      <p className="aviso">
        {segundos} s. Puede tardar hasta dos minutos y medio. No salgas de la app.
      </p>
    </section>
  )
}
