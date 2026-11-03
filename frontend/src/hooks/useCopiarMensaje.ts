import { useEffect, useRef, useState } from 'react'
import { useToastStore } from '../stores/toastStore'

/** Copiar un mensaje del hilo: el botón confirma «Copiado» un momento, y el fallo se avisa. */
export function useCopiarMensaje() {
  const addToast = useToastStore((s) => s.addToast)

  // Copiar confirma en el propio botón, no con un aviso flotante. El toast
  // aparecía en la esquina opuesta a donde estaba mirando el estudiante y,
  // al copiar varias veces, se apilaba tapando la conversación entera.
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
    },
    [],
  )

  async function handleCopy(messageId: string, content: string) {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedId(messageId)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopiedId(null), 1600)
    } catch {
      // El fallo sí merece aviso: no deja rastro visible en el botón.
      addToast({ type: 'error', message: 'No se pudo copiar' })
    }
  }

  return { copiedId, handleCopy }
}
