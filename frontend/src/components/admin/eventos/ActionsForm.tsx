import { cambiarEstadoDeEvento } from '../../../api/admin/eventos'
import type { EstadoAlQuePasaUnEvento } from '../../../api/tipos'
import { useToastStore } from '../../../stores/toastStore'
import { nombreDelEstado } from '../../../constants/estadosDeEventos'
import { DIAS_DEL_TEXTO_DE_UNA_NOTA } from '../../../constants/notasDeRevision'
import { useAuthStore } from '../../../stores/authStore'
import { formatApiError } from '../../../utils/apiError'
import FormularioDeEstado from '../FormularioDeEstado'
import type { SafetyEventAdminItem } from './tipos'
import { ACTION_LABELS, TRANSITIONS } from './vocabulario'

interface ActionFormProps {
  current: string
  eventId: string
  onSuccess: (updated: SafetyEventAdminItem | null) => void
}

/**
 * El cambio de estado de un evento de la cola de crisis: el formulario es el de
 * Reportes (`FormularioDeEstado`) y aquí va el vocabulario de la cola.
 */
export default function ActionsForm({ current, eventId, onSuccess }: ActionFormProps) {
  const addToast = useToastStore((s) => s.addToast)
  const esRevisionClinica = useAuthStore((st) => st.user?.role) === 'clinical_reviewer'

  const allowed = TRANSITIONS[current] ?? []

  async function guardar(selectedTarget: EstadoAlQuePasaUnEvento, notes: string | undefined) {
    try {
      const evento = await cambiarEstadoDeEvento(eventId, selectedTarget, notes)
      addToast({
        type: 'success',
        message: `Evento marcado como «${nombreDelEstado(selectedTarget)}».`,
      })
      onSuccess(evento ?? null)
    } catch (err: unknown) {
      // `formatApiError` en vez de leer `detail` a pelo: en un 422 ese campo
      // es un ARRAY de objetos y meterlo en un nodo de texto de React tumba
      // la página entera. El mensaje por defecto sigue dependiendo del código
      // de estado, que es lo que aquí aporta información.
      const status = (err as { response?: { status?: number } })?.response?.status
      addToast({
        type: 'error',
        message: formatApiError(
          err,
          status === 409
            ? 'Ese cambio ya no se puede hacer: es probable que otra persona haya actualizado el evento. Recarga la página para ver cómo está ahora.'
            : 'No se pudo guardar el cambio en el evento. Inténtalo de nuevo.',
        ),
      })
    }
  }

  return (
    <FormularioDeEstado
      id={eventId}
      permitidos={allowed}
      etiquetaDeAccion={ACTION_LABELS}
      cerrado={
        <div style={{ fontSize: 12, color: 'var(--ink-500)', fontStyle: 'italic' }}>
          {current === 'resolved'
            ? 'Este evento ya está resuelto. No queda nada por hacer aquí.'
            : 'Este evento no admite cambios de estado.'}
        </div>
      }
      rotuloDeLasNotas={() => 'Notas (opcional)'}
      marcaDeLaNota={() => 'Contexto interno sobre la revisión realizada'}
      describirConLaAyuda
      // Quién lee la nota y cuánto dura su texto (SEG-09b), antes de
      // escribirla: es lo que decide qué se pone en ella. Distinto según
      // quién escribe, porque la verdad es distinta: la nota de revisión
      // clínica no le llega a la administración (cambio
      // `eventos-sin-llaves`), y la de un administrador la leen los dos
      // roles. Va como descripción del campo para que también la oiga
      // quien usa un lector de pantalla.
      ayuda={(_estado, idDeLaAyuda) => (
        <p
          id={idDeLaAyuda}
          className="m-0 italic leading-snug text-ink-500"
          style={{ fontSize: 'var(--text-xs)' }}
        >
          {esRevisionClinica
            ? `Solo revisión clínica lee esta nota. Su texto se borra a los ${DIAS_DEL_TEXTO_DE_UNA_NOTA} días.`
            : `Esta nota la leen la administración y revisión clínica. Su texto se borra a los ${DIAS_DEL_TEXTO_DE_UNA_NOTA} días.`}
        </p>
      )}
      textoDeGuardando="Guardando..."
      guardar={guardar}
    />
  )
}
