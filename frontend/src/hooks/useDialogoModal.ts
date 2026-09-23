import { useEffect, useRef, type RefObject } from 'react'

/**
 * Lo que convierte una capa en un diálogo de verdad.
 *
 * Declarar `role="dialog"` y `aria-modal="true"` es una promesa: el resto de
 * la página no responde, se sale con Escape y el foco está dentro. Hasta el
 * 2026-09-17 esa promesa se cumplía en dos sitios —el panel de crisis y la
 * confirmación de finalizar sesión— y en los otros diez modales de la
 * aplicación no se cumplía en absoluto. Medido en producción: al abrir el
 * panel SOS el foco se quedaba en el botón que lo había abierto, detrás de la
 * capa, y diez pulsaciones de tabulador recorrían la página de fondo.
 *
 * El código estaba escrito dos veces, idéntico. Se extrae aquí porque llevarlo
 * a diez sitios copiándolo garantiza que dentro de un año haya diez versiones
 * distintas, y porque así una sola mutación —quitarle la trampa— hace caer las
 * pruebas de todos los modales a la vez, que es la prueba de que comparten el
 * patrón de verdad.
 *
 * Es un hook y no un componente que envuelva: los doce modales difieren en
 * ancho, en capa (van de la 50 a la 1100) y en si se pintan con `createPortal`
 * (solo la confirmación, por un ancestro con `transform`). Unificarlos es un
 * cambio de dos mil líneas que toca eliminar cuenta y revocar consentimiento;
 * esto son tres líneas por modal.
 *
 * El marcado se queda en cada modal, porque es suyo: `role="dialog"`,
 * `aria-modal="true"`, `aria-labelledby` apuntando a su título y
 * `tabIndex={-1}` en el panel para que pueda recibir el foco.
 *
 * @param activo  Si el diálogo está a la vista. Con `false` no escucha nada.
 * @param panelRef  El elemento con `role="dialog"`.
 * @param alCerrar  Qué hacer con Escape.
 * @param pausado  Hay otro diálogo encima de este. Se apagan Escape y la
 *                 trampa del tabulador —si no, la trampa le robaría el foco
 *                 al de encima y un solo Escape cerraría las dos capas—, pero
 *                 el foco NO se toca: al cerrarse el de encima, vuelve al
 *                 botón que lo abrió, dentro de este.
 *
 *                 Antes del 2026-09-22 la forma de hospedar un sub-modal era
 *                 pasar `abierto && !haySubModal` como `activo`. Funciona,
 *                 pero desactivar devuelve el foco a quien abrió ESTE
 *                 diálogo: en la ficha de usuario, la tabla de detrás. El
 *                 sub-modal apuntaba ese sitio como su origen y, al cerrarse,
 *                 mandaba el foco allí, con la ficha aún abierta. Lo encontró
 *                 la revisión del panel. `Settings.tsx` conserva la forma
 *                 antigua, y con ella ese comportamiento.
 */
export function useDialogoModal(
  activo: boolean,
  panelRef: RefObject<HTMLElement | null>,
  alCerrar: () => void,
  pausado = false,
) {
  // `alCerrar` suele llegar como función nueva en cada render del padre. Si
  // el efecto dependiera de ella se volvería a montar sin parar, y cada
  // montaje devuelve el foco al principio del panel: el diálogo se quedaría
  // robando el foco mientras esté abierto.
  const cerrarRef = useRef(alCerrar)
  useEffect(() => {
    cerrarRef.current = alCerrar
  }, [alCerrar])

  // El foco: entra al abrir y vuelve al cerrar. Depende SOLO de `activo`; un
  // diálogo encima (`pausado`) no lo mueve.
  useEffect(() => {
    if (!activo) return
    const focoPrevio = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    return () => {
      // El foco vuelve de donde vino. Si quien abrió el diálogo se desmontó
      // —un ítem de menú, por ejemplo—, el padre debe enfocar antes algo que
      // siga en pantalla; `SessionHeader` lo hace con «Más opciones».
      focoPrevio?.focus?.()
    }
  }, [activo, panelRef])

  // El teclado: Escape y la trampa del tabulador, que se apagan mientras hay
  // otro diálogo encima.
  useEffect(() => {
    if (!activo || pausado) return
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // La tecla se consume aquí y no sigue subiendo.
        //
        // Sin esto, el mismo Escape cerraba DOS capas: este diálogo primero
        // y, al terminar de subir hasta `window`, el atajo de la pantalla que
        // lo hospeda —que para entonces ya se había reactivado, porque el
        // sub-modal acababa de cerrarse—. Medido en producción el 2026-09-17
        // en los cuatro sub-modales de Ajustes: se cerraba también el panel y
        // el foco caía en el documento, así que el siguiente tabulador
        // reempezaba desde arriba. Con la X del propio modal no pasaba: era
        // exclusivo de Escape.
        e.stopPropagation()
        cerrarRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const focosables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      )
      if (focosables.length === 0) return
      const primero = focosables[0]
      const ultimo = focosables[focosables.length - 1]
      const dentro = panelRef.current.contains(document.activeElement)
      if (!e.shiftKey && (!dentro || document.activeElement === ultimo)) {
        e.preventDefault()
        primero.focus()
      } else if (e.shiftKey && (!dentro || document.activeElement === primero)) {
        e.preventDefault()
        ultimo.focus()
      }
    }

    document.addEventListener('keydown', alPulsar)
    return () => document.removeEventListener('keydown', alPulsar)
  }, [activo, pausado, panelRef])
}

export default useDialogoModal
