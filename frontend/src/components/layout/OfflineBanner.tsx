import { useEffect, useRef, useState } from 'react'

/**
 * Banner persistente que aparece cuando el navegador detecta pérdida
 * de conexión (`navigator.onLine === false` o eventos `offline`).
 *
 * Visible mientras el usuario está offline; se oculta automáticamente
 * al reconectar. Útil en modo PWA instalada donde el usuario abre la
 * app sin red — el SW sirve el shell desde cache y este banner explica
 * qué se puede y qué no:
 *
 *   - SÍ: navegar el sidebar, revisar historial visitado previamente
 *     (cache NetworkFirst de `/api/v1/sessions`), abrir Settings.
 *   - NO: enviar mensajes nuevos al chat (SSE no cacheable), grabar
 *     voz nueva, hacer login/registro.
 *
 * Se monta en el root layout (App.tsx) para cubrir todas las rutas
 * autenticadas. Z-index 40: queda ENCIMA de SosButton floating (35)
 * porque comparten área visual (ambos arriba del notch) y el banner
 * de conectividad es el evento más prioritario cuando aparece —
 * sin red el SOS panel tampoco funciona (depende de líneas externas
 * y, en su panel, del chat). El SosPanel modal (z:50) sigue por
 * encima si hay crisis activa concurrente con offline.
 * CR-C4 review 2026-05-27.
 */
export default function OfflineBanner() {
  const [offline, setOffline] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false
    return !navigator.onLine
  })

  useEffect(() => {
    function onOnline() {
      setOffline(false)
    }
    function onOffline() {
      setOffline(true)
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  // El banner es `position: fixed; bottom: 0`, así que se superpone al pie de
  // la página — en el chat, justo sobre el disclaimer legal (Ley 1581) y el
  // composer. Publicamos su alto real en `--offline-banner-h` para que el
  // <main> del layout reserve ese espacio mientras está visible.
  const bannerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = document.documentElement
    if (!offline) {
      root.style.removeProperty('--offline-banner-h')
      return
    }
    const el = bannerRef.current
    if (el) root.style.setProperty('--offline-banner-h', `${el.offsetHeight}px`)
    return () => {
      root.style.removeProperty('--offline-banner-h')
    }
  }, [offline])

  if (!offline) return null

  return (
    <div
      ref={bannerRef}
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 40,
        // Blanco sobre `--warn-700` da 5,0:1. Sobre `--warn-600`, que era el
        // fondo hasta el 2026-09-26, daba 3,2:1: por debajo de AA para un
        // aviso de 13 px que ve cualquiera que pierda la conexión (Q-5).
        background: 'var(--warn-700, #B45309)',
        color: '#FFFFFF',
        // Rediseño 2026-09-07: el banner va ABAJO. Arriba tapaba el header
        // del chat (título, estado, SOS); abajo queda junto al composer, que
        // es justo lo que no funciona sin red. `--safe-bottom` evita que el
        // texto caiga bajo el home indicator en PWA iOS.
        paddingTop: 8,
        paddingBottom: 'calc(8px + var(--safe-bottom))',
        paddingLeft: 'max(16px, var(--safe-left))',
        paddingRight: 'max(16px, var(--safe-right))',
        textAlign: 'center',
        fontSize: 13,
        fontWeight: 600,
        fontFamily: 'var(--font-sans)',
        boxShadow: '0 -2px 6px rgba(0,0,0,0.15)',
      }}
    >
      Sin conexión — puedes revisar tu historial. Para hablar con Mabel necesitas reconectarte.
    </div>
  )
}
