import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
})

/**
 * Lo que jsdom no trae y la aplicación da por hecho.
 *
 * Cada uno de estos existe porque su ausencia hace fallar un componente
 * real, no por completismo:
 *
 * - `matchMedia` — `useMediaQuery` lo llama en el primer render (panel
 *   del avatar, cabeceras adaptativas). Sin él, ReferenceError.
 * - `scrollIntoView` / `scrollTo` — el hilo del chat se desplaza al
 *   último mensaje al montarse.
 * - `speechSynthesis` y `SpeechRecognition` — la voz vive en el
 *   navegador (D-23) y jsdom no implementa ninguna de las dos APIs.
 * - `ResizeObserver` — lo usan Recharts y el indicador de
 *   desplazamiento de `Scrollable`.
 *
 * Son sustitutos inertes a propósito: aquí se comprueba estructura y
 * accesibilidad, no que el navegador hable.
 */
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
})

window.HTMLElement.prototype.scrollIntoView = vi.fn()
window.scrollTo = vi.fn() as never
// jsdom tampoco trae `scrollTo` en los elementos: el modo voz lo usa para seguir
// la línea que Mabel está diciendo, y desde el 2026-12-02 dice también el saludo.
window.HTMLElement.prototype.scrollTo = vi.fn() as never

Object.defineProperty(window, 'speechSynthesis', {
  writable: true,
  value: {
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  },
})
;(window as unknown as Record<string, unknown>).SpeechSynthesisUtterance = class {
  text = ''
  lang = ''
  onend: (() => void) | null = null
  constructor(t?: string) {
    this.text = t ?? ''
  }
}

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never
