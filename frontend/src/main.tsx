import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { iniciarActualizacionPwa } from './pwa-update.ts'
import { iniciarVersionRemota } from './lib/offline/actualizador-servicio.ts'
import { aplicarTemaMarcaGuardado } from './lib/tema-marca.ts'
import { iniciarTemaApariencia } from './lib/tema-apariencia.ts'
import { registrarTiposF4 } from './lib/offline/f4/servicio-f4.ts'
import { apiFetch, setToken } from './services/api-client'
import { nombreOperacion, operacionGalpon } from './lib/operacion-galpon'

// Pinta la marca recordada antes del primer render (evita parpadeo de color).
if (operacionGalpon?.alcoven) {
  document.documentElement.dataset.operacion = 'alcoven'
  document.title = nombreOperacion
  document.querySelector('link[rel="icon"]')?.setAttribute('href', '/favicon-alcoven-transparente.png')
  document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href', '/isotipo-alcoven-transparente.png')
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', nombreOperacion)
}
aplicarTemaMarcaGuardado()
// Apariencia (claro/oscuro/automático): el script de index.html ya la aplicó; aquí se sincroniza y sigue al sistema.
iniciarTemaApariencia()
iniciarActualizacionPwa()
iniciarVersionRemota()
// Tipos de operación de la cola (toma física, altas, transformaciones, packing list): antes de que se envíe nada.
registrarTiposF4()

async function arrancar() {
  const root = createRoot(document.getElementById('root')!)
  const codigo = /^#galpon-entrada=([A-Za-z0-9_-]{43})$/.exec(window.location.hash)?.[1]
  if (codigo && import.meta.env.VITE_GALPON_INSTANCIA) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    try {
      const { token } = await apiFetch<{ token: string }>('/api/galpon-instancia/entrada', {
        method: 'POST', auth: false, body: { codigo }, timeoutMs: 10000,
      })
      setToken(token, false)
    } catch {
      root.render(<main className="p-6" role="alert">El acceso al galpón venció o ya se usó. Vuelve a abrirlo desde la operación principal.</main>)
      return
    }
  }
  root.render(<StrictMode><App /></StrictMode>)
}

void arrancar()
