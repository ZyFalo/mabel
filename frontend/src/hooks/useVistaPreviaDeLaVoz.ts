import { useState } from 'react'
import { useToastStore } from '../stores/toastStore'
import { crearEnunciado } from '../utils/vozDeMabel'

/** «Probar voz» de Ajustes: Mabel dice «Hola, soy Mabel» con la voz que usa en el chat. */
export function useVistaPreviaDeLaVoz() {
  const addToast = useToastStore((s) => s.addToast)
  const [previewPlaying, setPreviewPlaying] = useState(false)

  function previewVoice() {
    if (previewPlaying) return

    if (!('speechSynthesis' in window)) {
      addToast({
        type: 'error',
        message: 'La síntesis de voz no está disponible en este navegador.',
      })

      return
    }

    window.speechSynthesis.cancel()

    // La misma voz, idioma, velocidad y tono que cuando Mabel habla: una sola
    // regla (`utils/vozDeMabel`, decisión 24). Hasta el 2026-10-17 el ejemplo
    // elegía con la suya (DEF-12) y no sonaba como Mabel en el chat.
    const utterance = crearEnunciado('Hola, soy Mabel')

    setPreviewPlaying(true)

    utterance.onend = () => {
      setPreviewPlaying(false)
    }

    utterance.onerror = () => {
      setPreviewPlaying(false)

      addToast({
        type: 'error',
        message: 'Error al reproducir la voz.',
      })
    }

    window.speechSynthesis.speak(utterance)
  }

  return { previewPlaying, previewVoice }
}
