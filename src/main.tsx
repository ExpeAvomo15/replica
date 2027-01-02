import '@fontsource-variable/atkinson-hyperlegible-next'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { limpiarAjustesAntiguos } from './datos/dispositivo'
import './estilos.css'

const raiz = document.getElementById('root')
if (!raiz) throw new Error('Falta #root en index.html')

limpiarAjustesAntiguos()
createRoot(raiz).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
