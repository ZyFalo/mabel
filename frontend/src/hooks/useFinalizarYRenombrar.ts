import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useChatStore } from '../stores/chatStore'
import { usePreferencesStore } from '../stores/preferencesStore'
import { useToastStore } from '../stores/toastStore'

/**
 * Finalizar y renombrar la conversación abierta: lo que el chat y el modo voz
 * hacen igual (MUE2-06, cambio `archivos-grandes`).
 *
 * Estaba copiado en `Chat.tsx` y en `Voice.tsx`. Las dos pantallas montan la
 * misma cabecera (`SessionHeader`), que pide `onFinalizar` y `onRenombrar`, y
 * el mismo diálogo de confirmación.
 *
 * - `abrirFinalizar` abre el diálogo; `dialogoDeFinalizar` son las props de su
 *   `ConfirmModal`. El texto dice, según `save_history`, si la conversación se
 *   guardará. Al confirmar se termina la conversación y se va a su cierre; si
 *   falla, se avisa y el diálogo se queda.
 * - `antesDeFinalizar` es lo que una pantalla necesita hacer antes de terminar:
 *   el modo voz calla a Mabel y suelta el micrófono, o la pantalla de cierre
 *   llegaría con la voz todavía sonando.
 * - `onRenombrar` guarda el nombre y avisa si falla. Es `undefined` sin
 *   conversación abierta: es preferible que el lápiz no exista a que exista y
 *   falle.
 */
export function useFinalizarYRenombrar({
  id,
  antesDeFinalizar,
}: {
  id: string | undefined
  antesDeFinalizar?: () => void
}) {
  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)
  const endSession = useChatStore((s) => s.endSession)
  const renameSession = useChatStore((s) => s.renameSession)
  const guardaElHistorial = usePreferencesStore((s) => s.preferences?.save_history)
  const [showEndModal, setShowEndModal] = useState(false)

  async function handleEndSession() {
    if (!id) return
    antesDeFinalizar?.()
    try {
      await endSession(id)
      setShowEndModal(false)
      navigate(`/session/${id}/end`)
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos finalizar la conversación. Inténtalo de nuevo.',
      })
    }
  }

  const onRenombrar = id
    ? async (nombre: string) => {
        try {
          await renameSession(id, nombre)
        } catch {
          addToast({
            type: 'error',
            message: 'No pudimos cambiar el nombre. Inténtalo de nuevo.',
          })
        }
      }
    : undefined

  return {
    abrirFinalizar: () => setShowEndModal(true),
    onRenombrar,
    dialogoDeFinalizar: {
      open: showEndModal,
      title: '¿Finalizar la conversación?',
      message: guardaElHistorial
        ? 'Podrás ver esta conversación en tu historial.'
        : 'Tienes el historial apagado, así que esta conversación no se guardará.',
      confirmLabel: 'Finalizar',
      onConfirm: handleEndSession,
      onCancel: () => setShowEndModal(false),
    },
  }
}
