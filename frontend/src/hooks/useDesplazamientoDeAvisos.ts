import { useEffect, useRef } from 'react'
import type { TabId } from '../types/studentOutlet'

/**
 * Aparta los avisos de las pestañas de Ajustes mientras el diálogo está abierto.
 * Devuelve la referencia que hay que ponerle al `<nav>` de las pestañas.
 */
export function useDesplazamientoDeAvisos(open: boolean, activeTab: TabId) {
  // Mientras Ajustes está abierto, los avisos se apartan de sus pestañas.
  //
  // El contenedor de avisos se coloca a `--header-height + 8px` del borde, y
  // en móvil esa cabecera de 64 px no existe: `StudentLayout` solo pinta la
  // banda del notch y el botón flotante del menú. El aviso caía justo encima
  // de la tira de pestañas y tapaba tres de las cuatro —Cuenta, Voz y Mis
  // datos—, medido con `elementFromPoint` el 2026-09-17.
  //
  // Se publica la posición en una variable del documento porque el
  // contenedor de avisos vive en `App.tsx`, fuera de este árbol, así que no
  // hay manera de pasárselo por props. Mismo recurso que `OfflineBanner` con
  // `--offline-banner-h`. En escritorio la tira es una columna dentro del
  // modal centrado y el valor sale negativo: se normaliza a cero y nada se
  // mueve.
  //
  // El `removeProperty` al cerrar NO es opcional: sin él, todos los avisos de
  // la aplicación quedarían desplazados para siempre.
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const raiz = document.documentElement
    const limpiar = () => raiz.style.removeProperty('--desplazamiento-aviso')
    if (!open) {
      limpiar()
      return
    }
    const medir = () => {
      const nav = navRef.current
      if (!nav) return
      const alto = document.documentElement.clientHeight
      const cabecera = 64 // `--header-height`, que es de donde parte el aviso
      const desplazamiento = Math.max(0, Math.round(nav.getBoundingClientRect().bottom - cabecera))
      // Nunca empujar el aviso fuera de la pantalla.
      raiz.style.setProperty('--desplazamiento-aviso', `${Math.min(desplazamiento, alto / 2)}px`)
    }
    medir()
    window.addEventListener('resize', medir)
    return () => {
      window.removeEventListener('resize', medir)
      limpiar()
    }
  }, [open, activeTab])

  return navRef
}
