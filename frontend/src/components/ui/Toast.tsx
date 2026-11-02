import { CircleCheck, CircleX, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import { useToastStore, type ToastType } from '../../stores/toastStore'
import { ESTILOS_DE_AVISO } from './estilosDeAviso'

// Iconos dibujados, no glifos de texto (DEF-18, 2026-10-17). El de error era
// «✗» y quedaba pegado a la «×» de cerrar: dos aspas juntas que se leían como
// una. Además cada glifo dependía de la fuente que hubiera en el aparato.
const ICONOS: Record<ToastType, LucideIcon> = {
  success: CircleCheck,
  error: CircleX,
  info: Info,
  warning: TriangleAlert,
}

export default function ToastContainer() {
  const { toasts, removeToast } = useToastStore()

  return (
    // El contenedor se pinta SIEMPRE, también sin avisos.
    //
    // Es una región viva: un lector de pantalla anuncia lo que aparece
    // dentro de ella, pero solo si la región ya estaba en el documento
    // cuando llegó el contenido. Hasta el 2026-09-17 esto devolvía `null`
    // con la lista vacía, así que la región nacía junto con el primer
    // aviso y ese primer aviso no se anunciaba — y todo el modelo de «los
    // cambios se guardan solos» de Ajustes se comunica por aquí.
    //
    // `polite` y no `assertive`: interrumpir a alguien para decirle
    // «Preferencias guardadas» es peor que no decírselo.
    //
    // Por encima de cualquier capa flotante: los avisos se disparan desde
    // paneles y modales que ocupan esa misma esquina —el panel lateral de
    // usuario cubre la derecha entera— y un aviso tapado no avisa de nada.
    //
    // Y por DEBAJO de la cabecera de la página, que es donde vive el botón
    // SOS. `SosButton` promete estar visible en todo momento y esa promesa
    // no admite excepciones por un aviso. Los avisos empiezan en el mayor de
    // dos bordes:
    //
    // - `--header-height` (más el notch, si lo hay): lo que mide la barra
    //   del panel, y lo que basta en las pantallas del estudiante sin
    //   cabecera, donde el SOS flota a 12 px del borde.
    // - `--borde-cabecera-de-pagina`, que publica la cabecera de una
    //   conversación (`SessionHeader`) con lo que mide de verdad. En el móvil
    //   llegó a medir 105 px y el aviso de un turno fallido tapaba el SOS
    //   (DEF-01, 2026-10-17). Fuera del chat y del modo voz no existe, así
    //   que en el panel nada se mueve.
    //
    // `--desplazamiento-aviso` la publica Ajustes mientras está abierto:
    // en móvil su tira de pestañas ocupa la misma banda que los avisos, y
    // uno encima dejaba «Voz» y «Mis datos» sin poder tocarse.
    //
    // `pointer-events: none` en el contenedor, `auto` en cada tarjeta: sin
    // eso, la caja entera —incluido el hueco vacío a su alrededor— se
    // comía los toques aunque no tapara nada visible.
    <div
      className="fixed right-4 z-[100] flex flex-col gap-2 max-w-sm pointer-events-none"
      style={{
        top: 'calc(max(var(--header-height) + var(--safe-top), var(--borde-cabecera-de-pagina, 0px)) + 8px + var(--desplazamiento-aviso, 0px))',
      }}
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icono = ICONOS[toast.type]
        return (
          <div
            key={toast.id}
            className="flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg pointer-events-auto fade-up"
            style={{
              background: ESTILOS_DE_AVISO[toast.type].fondo,
              color: ESTILOS_DE_AVISO[toast.type].texto,
            }}
          >
            <Icono size={18} strokeWidth={2.25} className="shrink-0" aria-hidden="true" />
            <p className="text-sm flex-1">{toast.message}</p>
            {/* Medía 9×23 px: el glifo, sin relleno. WCAG 2.5.8 pide 24×24 de
                zona pulsable (la capa `.aviso-cerrar::before` la agranda), y un
                lector de pantalla anunciaba «×». */}
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={() => removeToast(toast.id)}
              className="aviso-cerrar shrink-0 opacity-70 hover:opacity-100 inline-flex items-center justify-center"
            >
              <X size={16} strokeWidth={2.25} aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
