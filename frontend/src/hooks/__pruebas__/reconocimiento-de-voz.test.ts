import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import useSpeechRecognition from '../useSpeechRecognition'

/**
 * El reconocimiento de voz: qué se le dice al estudiante cuando falla y cómo
 * entrega lo dictado (2026-12-02; hasta entonces no tenía pruebas propias).
 *
 * Los avisos son los del Anexo D del Manual de Usuario, que además explica
 * cómo corregir cada uno.
 */

type Evento = { error: string; message?: string }

class ReconocimientoFalso {
  static ultimo: ReconocimientoFalso | null = null
  lang = ''
  continuous = true
  interimResults = false
  maxAlternatives = 0
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: Evento) => void) | null = null
  start = vi.fn(() => this.onstart?.())
  stop = vi.fn(() => this.onend?.())
  abort = vi.fn(() => {
    this.onerror?.({ error: 'aborted' })
    this.onend?.()
  })
  constructor() {
    ReconocimientoFalso.ultimo = this
  }
  /** Lo que dice el navegador que oyó. */
  oye(texto: string, final: boolean) {
    const resultado = Object.assign([{ transcript: texto }], { isFinal: final })
    this.onresult?.({ resultIndex: 0, results: [resultado] })
  }
}

const ventana = window as unknown as Record<string, unknown>
let originales: [unknown, unknown]

beforeEach(() => {
  originales = [ventana.SpeechRecognition, ventana.webkitSpeechRecognition]
  ventana.SpeechRecognition = ReconocimientoFalso
  delete ventana.webkitSpeechRecognition
  ReconocimientoFalso.ultimo = null
})
afterEach(() => {
  ventana.SpeechRecognition = originales[0]
  ventana.webkitSpeechRecognition = originales[1]
})

describe('el reconocimiento de voz', () => {
  it('en un navegador que no sabe dictar, lo dice y cuál usar', () => {
    delete ventana.SpeechRecognition
    const { result } = renderHook(() => useSpeechRecognition())
    expect(result.current.isSupported).toBe(false)
    let arranco = true
    act(() => {
      arranco = result.current.startListening()
    })
    expect(arranco).toBe(false)
    expect(result.current.error).toBe(
      'Este navegador no admite reconocimiento de voz. Usa Chrome o Edge.',
    )
  })

  it('escucha en español de Colombia, una frase cada vez y con resultados parciales', () => {
    const { result } = renderHook(() => useSpeechRecognition())
    act(() => {
      result.current.startListening()
    })
    const r = ReconocimientoFalso.ultimo!
    expect([r.lang, r.continuous, r.interimResults]).toEqual(['es-CO', false, true])
    expect(result.current.isListening).toBe(true)
  })

  it.each([
    ['not-allowed', 'Debes permitir el acceso al micrófono.'],
    ['audio-capture', 'No se encontró un micrófono disponible.'],
    ['no-speech', 'No detectamos voz. Intenta nuevamente.'],
    ['network', 'No fue posible conectar con el reconocimiento de voz.'],
    ['service-not-allowed', 'El navegador bloqueó el servicio de reconocimiento.'],
  ])('con el error «%s» avisa «%s»', (codigo, aviso) => {
    const { result } = renderHook(() => useSpeechRecognition())
    act(() => {
      result.current.startListening()
    })
    act(() => {
      ReconocimientoFalso.ultimo!.onerror?.({ error: codigo })
    })
    expect(result.current.error).toBe(aviso)
  })

  it('si se pidió escuchar en silencio, no avisa cuando nadie habló', () => {
    const { result } = renderHook(() => useSpeechRecognition())
    act(() => {
      result.current.startListening({ silenciosoSiNoHayVoz: true })
    })
    act(() => {
      ReconocimientoFalso.ultimo!.onerror?.({ error: 'no-speech' })
    })
    expect(result.current.error).toBeNull()
  })

  it('entrega lo dictado una sola vez, al terminar la frase', async () => {
    const recibido = vi.fn()
    const { result } = renderHook(() => useSpeechRecognition({ onFinalTranscript: recibido }))
    act(() => {
      result.current.startListening()
    })
    const r = ReconocimientoFalso.ultimo!
    act(() => {
      r.oye('hoy me siento', false)
    })
    expect(result.current.transcript).toBe('hoy me siento')
    expect(recibido).not.toHaveBeenCalled()
    act(() => {
      r.oye('hoy me siento cansado', true)
    })
    await act(async () => {
      r.onend?.()
      await Promise.resolve()
    })
    expect(recibido).toHaveBeenCalledTimes(1)
    expect(recibido).toHaveBeenCalledWith('hoy me siento cansado')
    expect(result.current.isListening).toBe(false)
  })

  it('al cancelar, no entrega nada ni avisa de un error', async () => {
    const recibido = vi.fn()
    const { result } = renderHook(() => useSpeechRecognition({ onFinalTranscript: recibido }))
    act(() => {
      result.current.startListening()
    })
    act(() => {
      ReconocimientoFalso.ultimo!.oye('no quería decir esto', false)
    })
    await act(async () => {
      result.current.abortListening()
      await Promise.resolve()
    })
    expect(recibido).not.toHaveBeenCalled()
    expect(result.current.error).toBeNull()
  })

  it('callar a Mabel es lo primero al abrir el micrófono', () => {
    const cancelar = vi.fn()
    const sintesis = ventana.speechSynthesis as { cancel: unknown }
    const antes = sintesis.cancel
    sintesis.cancel = cancelar
    try {
      const { result } = renderHook(() => useSpeechRecognition())
      act(() => {
        result.current.startListening()
      })
      expect(cancelar).toHaveBeenCalled()
    } finally {
      sintesis.cancel = antes
    }
  })
})
