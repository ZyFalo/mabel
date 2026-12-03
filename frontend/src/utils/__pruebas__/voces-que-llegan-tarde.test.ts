import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import useTts from '../../hooks/useTts'
import { esperarVoces } from '../vozDeMabel'

/**
 * Las voces que llegan tarde (2026-12-02).
 *
 * En el Chrome de un Mac la primera consulta de voces devolvió 0 y, 296 ms
 * después, `voiceschanged` trajo 180. Mabel elegía su voz justo al hablar,
 * con la lista vacía, así que su primera frase salía con la voz por defecto
 * del sistema y no con la suya. Ahora espera la lista, como mucho un segundo,
 * y la pide al montar para que Chrome empiece a cargarla.
 */

const PAULINA = {
  name: 'Paulina',
  lang: 'es-MX',
  localService: true,
  default: false,
  voiceURI: 'Paulina',
}
const SAMANTHA = {
  name: 'Samantha',
  lang: 'en-US',
  localService: true,
  default: true,
  voiceURI: 'Samantha',
}

/** Una síntesis que se porta como la de Chrome: lista vacía hasta `voiceschanged`. */
function sintesisComoChrome() {
  let voces: unknown[] = []
  const oyentes = new Set<() => void>()
  const habladas: (string | null)[] = []
  const sintesis = {
    onvoiceschanged: null,
    getVoices: () => voces,
    addEventListener: (_tipo: string, f: () => void) => {
      oyentes.add(f)
    },
    removeEventListener: (_tipo: string, f: () => void) => {
      oyentes.delete(f)
    },
    cancel: vi.fn(),
    speak: (u: { voice?: { name: string }; onend?: (() => void) | null }) => {
      habladas.push(u.voice?.name ?? null)
      setTimeout(() => u.onend?.(), 0)
    },
  }
  const llegan = (lista: unknown[]) => {
    voces = lista
    oyentes.forEach((f) => f())
  }
  return { sintesis, llegan, habladas, oyentes }
}

const ventana = window as unknown as { speechSynthesis: unknown }
let original: unknown

beforeEach(() => {
  localStorage.clear()
  original = ventana.speechSynthesis
})
afterEach(() => {
  ventana.speechSynthesis = original
  vi.useRealTimers()
})

describe('esperarVoces', () => {
  it('resuelve en cuanto llegan las voces', async () => {
    const chrome = sintesisComoChrome()
    ventana.speechSynthesis = chrome.sintesis
    let listo = false
    const espera = esperarVoces()!.then(() => {
      listo = true
    })
    await Promise.resolve()
    expect(listo).toBe(false)
    chrome.llegan([PAULINA])
    await espera
    expect(listo).toBe(true)
    expect(chrome.oyentes.size, 'el oyente de voiceschanged no se retira').toBe(0)
  })

  it('no espera más de su tope si las voces no llegan', async () => {
    vi.useFakeTimers()
    ventana.speechSynthesis = sintesisComoChrome().sintesis
    let listo = false
    void esperarVoces(1000)!.then(() => {
      listo = true
    })
    await vi.advanceTimersByTimeAsync(999)
    expect(listo).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(listo).toBe(true)
  })

  it('sin el evento de voces no hay nada que esperar', async () => {
    // Así son los dobles de las pruebas y los navegadores que dan la lista al momento.
    const habla = { getVoices: () => [], speak: vi.fn(), cancel: vi.fn() }
    ventana.speechSynthesis = habla
    expect(esperarVoces()).toBeNull()
  })
  it('si las voces no llegaron a tiempo, no vuelve a esperar', async () => {
    vi.useFakeTimers()
    ventana.speechSynthesis = sintesisComoChrome().sintesis
    void esperarVoces(1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(esperarVoces(1000), 'cada frase esperaría otro segundo').toBeNull()
  })
})

describe('useTts con las voces que llegan tarde', () => {
  it('la primera frase sale con la voz de Mabel, no con la del sistema', async () => {
    const chrome = sintesisComoChrome()
    ventana.speechSynthesis = chrome.sintesis
    const { result } = renderHook(() => useTts({ muted: false }))
    let hablando: Promise<number> = Promise.resolve(0)
    act(() => {
      hablando = result.current.playTts('Hola, soy Mabel.')
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(chrome.habladas, 'habló antes de tener la lista de voces').toEqual([])
    await act(async () => {
      chrome.llegan([SAMANTHA, PAULINA])
      await hablando
    })
    expect(chrome.habladas).toEqual(['Paulina'])
  })

  it('al montar pide la lista, para que Chrome la cargue antes de hablar', () => {
    const chrome = sintesisComoChrome()
    ventana.speechSynthesis = chrome.sintesis
    renderHook(() => useTts({ muted: false }))
    expect(chrome.oyentes.size).toBe(1)
  })
})
