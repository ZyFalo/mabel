import { useEffect, type RefObject } from 'react'

/**
 * Reserva el alto de un pie pegado abajo (`position: sticky`) en el contenedor
 * que se desplaza por debajo de él, como `scroll-padding-bottom`.
 *
 * Sin la reserva, lo que se alcanza con el tabulador queda tapado por el pie:
 * el navegador desplaza hasta el borde del contenedor, no hasta el del pie
 * (WCAG 2.4.11, el foco no queda oculto). Lo usan el check-in, cuyo pie va
 * sobre el `<main>` del layout, y el detalle de una conversación, donde en el
 * móvil el artículo entero se desplaza bajo el suyo y los corazones de la
 * valoración quedaban enteros debajo (matriz de la decisión 51).
 *
 * Observa la caja entera del pie, no solo su contenido: el relleno de abajo
 * lleva la zona segura (`--safe-bottom`), que cambia al girar un teléfono con
 * muesca, y con la caja del contenido el observador no se enteraba. La reserva
 * se quedaba con el alto de antes y una pregunta del check-in acababa 13 px
 * bajo el pie.
 *
 * @param pieRef el pie.
 * @param contenedor el selector del contenedor que se desplaza, que se busca
 *   desde el pie hacia arriba (`closest`).
 * @param montado si el pie ya está en el árbol: las dos pantallas lo pintan al
 *   terminar de cargar.
 */
export default function useReservaBajoElPie(
  pieRef: RefObject<HTMLElement | null>,
  contenedor: string,
  montado: boolean,
): void {
  useEffect(() => {
    const pie = pieRef.current
    const caja = pie?.closest<HTMLElement>(contenedor)
    if (!montado || !pie || !caja) return
    const reservar = () => {
      caja.style.scrollPaddingBottom = `${pie.offsetHeight + 8}px`
    }
    reservar()
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reservar)
    observador?.observe(pie, { box: 'border-box' })
    return () => {
      observador?.disconnect()
      caja.style.scrollPaddingBottom = ''
    }
  }, [pieRef, contenedor, montado])
}
