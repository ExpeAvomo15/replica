import { useState } from 'react'
import { explicarError } from './errores'

/** Ejecuta una acción con su "trabajando" y su error. Devuelve si salió bien. */
export function usarAccion() {
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  async function ejecutar(accion: () => Promise<void>, siFalla: string): Promise<boolean> {
    setOcupado(true)
    setError('')
    try {
      await accion()
      return true
    } catch (e) {
      setError(explicarError(e, siFalla))
      return false
    } finally {
      setOcupado(false)
    }
  }
  return { ocupado, error, setError, ejecutar }
}
