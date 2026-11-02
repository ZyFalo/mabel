import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
// `?raw` trae el archivo como texto, como en `constants/__pruebas__/roles.test.ts`.
import archivoDelWorklet from '../../../public/rms-meter-worklet.js?raw'
import useVoiceActivity, { RUTA_DEL_WORKLET } from '../useVoiceActivity'

/**
 * El medidor de voz carga su procesador del propio origen (SEG-08b, D9 de
 * `sesion-y-cabeceras`).
 *
 * Hasta ese cambio el hook armaba el procesador como texto, lo envolvía en un
 * `Blob` y se lo daba a `audioWorklet.addModule` como URL `blob:`. La política
 * de contenido de la aplicación es `script-src 'self'`, sin `blob:`: con ella
 * puesta, `addModule` falla, el `catch` del hook lo traga y el medidor degrada
 * en silencio a un analizador cada 60 ms. Ninguna prueba lo vería, ni un
 * navegador a simple vista: por eso se fija aquí qué se le pide al navegador.
 *
 * Audio y micrófono son falsos; lo que se observa es la llamada.
 */

describe('useVoiceActivity · el procesador del medidor', () => {
  const addModule = vi.fn()
  const createObjectURL = vi.fn(() => 'blob:no-deberia-pedirse')
  const nodos: { nombre: string }[] = []
  const original = {
    crear: URL.createObjectURL,
    revocar: URL.revokeObjectURL,
    medios: Object.getOwnPropertyDescriptor(navigator, 'mediaDevices'),
  }

  beforeEach(() => {
    addModule.mockReset().mockResolvedValue(undefined)
    createObjectURL.mockClear()
    nodos.length = 0
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = vi.fn()

    class ContextoFalso {
      state = 'running'
      audioWorklet = { addModule }
      destination = {}
      createMediaStreamSource = () => ({ connect: vi.fn() })
      createGain = () => ({ gain: { value: 1 }, connect: vi.fn() })
      createAnalyser = () => ({
        fftSize: 0,
        smoothingTimeConstant: 0,
        getFloatTimeDomainData: vi.fn(),
      })
      resume = vi.fn().mockResolvedValue(undefined)
      close = vi.fn().mockResolvedValue(undefined)
    }
    class NodoFalso {
      port: { onmessage: unknown } = { onmessage: null }
      constructor(_contexto: unknown, nombre: string) {
        nodos.push({ nombre })
      }
      connect = vi.fn()
    }
    vi.stubGlobal('AudioContext', ContextoFalso)
    vi.stubGlobal('AudioWorkletNode', NodoFalso)
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    URL.createObjectURL = original.crear
    URL.revokeObjectURL = original.revocar
    if (original.medios) Object.defineProperty(navigator, 'mediaDevices', original.medios)
    else delete (navigator as { mediaDevices?: unknown }).mediaDevices
  })

  it('el worklet se carga desde el propio origen', async () => {
    renderHook(() => useVoiceActivity({ enabled: true, onSpeechStart: vi.fn() }))

    await waitFor(() => expect(addModule).toHaveBeenCalledTimes(1))

    const ruta = String(addModule.mock.calls[0][0])
    expect(ruta, 'una URL blob: la bloquea script-src sin blob:').not.toMatch(/^blob:/)
    expect(new URL(ruta, window.location.href).origin).toBe(window.location.origin)
    expect(createObjectURL, 'el hook no debe armar el procesador como Blob').not.toHaveBeenCalled()
  })

  it('crea el nodo con el nombre que registra el archivo', async () => {
    renderHook(() => useVoiceActivity({ enabled: true, onSpeechStart: vi.fn() }))

    await waitFor(() => expect(nodos).toHaveLength(1))

    expect(archivoDelWorklet).toContain(`registerProcessor('${nodos[0].nombre}'`)
  })

  it('la ruta que pide el hook es un archivo de public/ y no una importación', () => {
    // `addModule` ejecuta el archivo como módulo del worklet: aquí no hay bundler que resuelva nada.
    expect(RUTA_DEL_WORKLET).toMatch(/\/rms-meter-worklet\.js$/)
    expect(archivoDelWorklet).not.toMatch(/^\s*(import|export)\s/m)
  })

  it('apagado, no pide el micrófono ni carga nada', () => {
    renderHook(() => useVoiceActivity({ enabled: false, onSpeechStart: vi.fn() }))

    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    expect(addModule).not.toHaveBeenCalled()
  })
})
