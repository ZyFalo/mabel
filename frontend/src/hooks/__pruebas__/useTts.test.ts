import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import useTts from '../useTts'

/**
 * Quién decide si Mabel calla.
 *
 * Hasta el 2026-09-15 el botón del chat guardaba su silencio en
 * `localStorage` y, desde la primera vez que se pulsaba, el interruptor de
 * Ajustes dejaba de contar. Medido: con Ajustes APAGADO, Mabel leía en voz
 * alta si alguna vez se había activado el botón. Estas pruebas fijan el
 * contrato nuevo: en el chat manda la preferencia; en el modo voz, un
 * silencio propio con su clave.
 */
describe('useTts · quién decide el silencio', () => {
  const cancel = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    cancel.mockReset()
    // `src/test/setup.ts` ya define `speechSynthesis` como escribible pero no
    // redefinible: se reemplaza su valor, no la propiedad.
    ;(window as unknown as { speechSynthesis: unknown }).speechSynthesis = {
      cancel,
      speak: vi.fn(),
      getVoices: () => [],
      addEventListener() {},
      removeEventListener() {},
    }
  })

  describe('controlado por la preferencia (chat y Home)', () => {
    it('sigue a la preferencia en cuanto cambia, con la pantalla abierta', () => {
      // El escenario que fallaba: encender la lectura en Ajustes con el chat
      // abierto no hacía nada hasta salir y volver.
      const { result, rerender } = renderHook(({ muted }) => useTts({ muted }), {
        initialProps: { muted: true },
      })
      expect(result.current.isMuted).toBe(true)

      rerender({ muted: false })
      expect(result.current.isMuted).toBe(false)
    })

    it('la clave vieja del botón ya no manda', () => {
      // El botón se activó alguna vez, pero la preferencia dice silencio:
      // tiene que ganar la preferencia. Era la lectura sin permiso.
      localStorage.setItem('mabel_tts_muted', 'false')

      const { result } = renderHook(() => useTts({ muted: true }))

      expect(result.current.isMuted).toBe(true)
      expect(localStorage.getItem('mabel_tts_muted'), 'la clave legada debe retirarse').toBeNull()
    })

    it('el botón propio no puede contradecir a la preferencia', () => {
      const { result } = renderHook(() => useTts({ muted: true }))

      act(() => result.current.toggleMute())
      act(() => result.current.unmute())

      expect(result.current.isMuted).toBe(true)
    })

    it('silenciar desde fuera corta lo que esté sonando', () => {
      const { rerender } = renderHook(({ muted }) => useTts({ muted }), {
        initialProps: { muted: false },
      })
      cancel.mockClear()

      rerender({ muted: true })

      expect(cancel).toHaveBeenCalled()
    })
  })

  describe('silencio propio con clave (modo voz)', () => {
    it('recuerda el silencio en su clave y no toca la de nadie más', () => {
      const { result } = renderHook(() => useTts({ storageKey: 'mabel_voice_muted' }))
      expect(result.current.isMuted).toBe(false)

      act(() => result.current.toggleMute())

      expect(result.current.isMuted).toBe(true)
      expect(localStorage.getItem('mabel_voice_muted')).toBe('true')
      expect(localStorage.getItem('mabel_tts_muted')).toBeNull()
    })

    it('arranca con lo que quedó guardado en su clave', () => {
      localStorage.setItem('mabel_voice_muted', 'true')

      const { result } = renderHook(() => useTts({ storageKey: 'mabel_voice_muted' }))

      expect(result.current.isMuted).toBe(true)
    })

    it('silenciar el modo voz no silencia el chat', () => {
      const voz = renderHook(() => useTts({ storageKey: 'mabel_voice_muted' }))
      act(() => voz.result.current.toggleMute())

      const chat = renderHook(() => useTts({ muted: false }))

      expect(voz.result.current.isMuted).toBe(true)
      expect(chat.result.current.isMuted).toBe(false)
    })
  })
})
