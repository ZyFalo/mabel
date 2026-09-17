import { useToastStore, type ToastType } from '../../stores/toastStore'

const typeStyles: Record<ToastType, string> = {
  success: 'bg-success text-white',
  error: 'bg-danger text-white',
  info: 'bg-[var(--info-600)] text-white',
  warning: 'bg-warning text-white',
}

const typeIcons: Record<ToastType, string> = {
  success: '✓',
  error: '✗',
  info: 'ⓘ',
  warning: '⚠',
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
    // Y por DEBAJO de la barra superior, que es donde vive el botón SOS.
    // A 16 px del borde los avisos caían justo encima de él: al terminar
    // el onboarding, «Preferencias guardadas» dejaba el acceso a las
    // líneas de crisis oculto durante cuatro segundos. `SosButton` promete
    // estar visible en todo momento y esa promesa no admite excepciones
    // por un aviso de preferencias. Ahora los avisos empiezan donde acaba
    // la barra (y bajo el notch, si lo hay).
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
        top: 'calc(var(--header-height) + var(--safe-top) + 8px + var(--desplazamiento-aviso, 0px))',
      }}
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg pointer-events-auto ${typeStyles[toast.type]} fade-up`}
        >
          <span className="text-lg shrink-0" aria-hidden="true">
            {typeIcons[toast.type]}
          </span>
          <p className="text-sm flex-1">{toast.message}</p>
          {/* Medía 9×23 px: el glifo, sin relleno. WCAG 2.5.8 pide 24×24 de
              zona pulsable, y un lector de pantalla anunciaba «×». */}
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => removeToast(toast.id)}
            className="aviso-cerrar shrink-0 opacity-70 hover:opacity-100 text-lg leading-none"
          >
            <span aria-hidden="true">&times;</span>
          </button>
        </div>
      ))}
    </div>
  )
}
