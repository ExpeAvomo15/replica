import { useEffect } from 'react'

/** Evita que se apague la pantalla. El sistema lo anula al salir: se repide al volver. */
export function usarPantallaEncendida() {
  useEffect(() => {
    let bloqueo: WakeLockSentinel | null = null
    let cerrado = false
    const pedir = async () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
      try {
        const nuevo = await navigator.wakeLock.request('screen')
        if (cerrado) void nuevo.release()
        else bloqueo = nuevo
      } catch {
        // Con batería baja el sistema puede negarse; el ensayo sigue igual.
      }
    }
    void pedir()
    document.addEventListener('visibilitychange', pedir)
    return () => {
      cerrado = true
      document.removeEventListener('visibilitychange', pedir)
      void bloqueo?.release().catch(() => {})
    }
  }, [])
}
