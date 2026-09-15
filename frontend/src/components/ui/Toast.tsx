import { useToastStore, type ToastType } from '../../stores/toastStore'

const typeStyles: Record<ToastType, string> = {
  success: 'bg-success text-white',
  error: 'bg-danger text-white',
  info: 'bg-[var(--info-600)] text-white',
  warning: 'bg-warning text-white',
}

const typeIcons: Record<ToastType, string> = {
  success: '\u2713',
  error: '\u2717',
  info: '\u24D8',
  warning: '\u26A0',
}

export default function ToastContainer() {
  const { toasts, removeToast } = useToastStore()

  if (toasts.length === 0) return null

  return (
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
    <div
      className="fixed right-4 z-[100] flex flex-col gap-2 max-w-sm"
      style={{ top: 'calc(var(--header-height) + var(--safe-top) + 8px)' }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg ${typeStyles[toast.type]} fade-up`}
        >
          <span className="text-lg shrink-0">{typeIcons[toast.type]}</span>
          <p className="text-sm flex-1">{toast.message}</p>
          <button
            onClick={() => removeToast(toast.id)}
            className="shrink-0 opacity-70 hover:opacity-100 text-lg leading-none"
          >
            &times;
          </button>
        </div>
      ))}
    </div>
  )
}
