import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import useTts from '../useTts'
import { useToastStore } from '../../stores/toastStore'
import { avisoDeVozFallida } from '../../utils/vozDeMabel'

/**
 * Cuando la voz de Mabel no suena, se le dice al estudiante (2026-12-02).
 *
 * Hasta entonces el fallo solo quedaba en la consola. Lo más común, visto en
 * el Chrome real de un Mac: al recargar el modo voz, Chrome no deja hablar
 * hasta que se toca la página (`not-allowed`), y el saludo quedaba escrito y
 * mudo sin que nadie supiera por qué. Un aviso por respuesta, no uno por
 * frase, y ninguno cuando quien corta es el propio estudiante.
 */

const ventana = window as unknown as { speechSynthesis: unknown }
let original: unknown

/** Una síntesis cuyas frases fallan todas con `codigo`. */
function sintesisQueFalla(codigo: string) {
  return {
    getVoices: () => [],
    cancel: vi.fn(),
    speak: (u: { onerror?: ((e: { error: string }) => void) | null }) => {
      setTimeout(() => u.onerror?.({ error: codigo }), 0)
    },
  }
}

const avisos = () => useToastStore.getState().toasts.map((t) => t.message)

beforeEach(() => {
  original = ventana.speechSynthesis
  localStorage.clear()
  useToastStore.setState({ toasts: [] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  ventana.speechSynthesis = original
  vi.restoreAllMocks()
})

describe('la voz de Mabel que no suena', () => {
  it('si el navegador no la deja hablar, lo dice y qué hacer, una sola vez por respuesta', async () => {
    ventana.speechSynthesis = sintesisQueFalla('not-allowed')
    const { result } = renderHook(() => useTts({ muted: false }))
    await act(async () => {
      await result.current.playTts(
        'Hola, soy Mabel. Gracias por contarme cómo llegas. ¿Qué quieres conversar?',
      )
    })
    expect(avisos()).toEqual([avisoDeVozFallida('not-allowed')])
    expect(avisos()[0]).toMatch(/Toca la pantalla/)
  })

  it('otro fallo de la voz dice que la respuesta está escrita', async () => {
    ventana.speechSynthesis = sintesisQueFalla('synthesis-failed')
    const { result } = renderHook(() => useTts({ muted: false }))
    await act(async () => {
      await result.current.playTts('Aquí estoy contigo.')
    })
    expect(avisos()).toEqual([
      'No pudimos reproducir la voz de Mabel. Su respuesta está escrita en pantalla.',
    ])
  })

  it('cortarla (silenciar, interrumpir) no es un fallo', async () => {
    ventana.speechSynthesis = sintesisQueFalla('interrupted')
    const { result } = renderHook(() => useTts({ muted: false }))
    await act(async () => {
      await result.current.playTts('Aquí estoy contigo.')
    })
    ventana.speechSynthesis = sintesisQueFalla('canceled')
    await act(async () => {
      await result.current.playTts('Aquí estoy contigo.')
    })
    expect(avisos()).toEqual([])
  })

  it('cada respuesta que falla avisa de nuevo', async () => {
    ventana.speechSynthesis = sintesisQueFalla('not-allowed')
    const { result } = renderHook(() => useTts({ muted: false }))
    await act(async () => {
      await result.current.playTts('Primera respuesta.')
    })
    await act(async () => {
      await result.current.playTts('Segunda respuesta.')
    })
    expect(avisos()).toHaveLength(2)
  })

  it('sin síntesis de voz en el navegador, el aviso es el del Manual de Usuario', () => {
    // jsdom no deja quitar \`speechSynthesis\` de \`window\` (\`test/setup.ts\` la define no
    // configurable): se fija el texto, que es lo que lee el estudiante.
    expect(avisoDeVozFallida('no-disponible')).toBe(
      'La síntesis de voz no está disponible en este navegador.',
    )
  })

  it('silenciada, no intenta hablar ni avisa', async () => {
    ventana.speechSynthesis = sintesisQueFalla('not-allowed')
    const { result } = renderHook(() => useTts({ muted: true }))
    await act(async () => {
      await result.current.playTts('Hola.')
    })
    expect(avisos()).toEqual([])
  })
})
