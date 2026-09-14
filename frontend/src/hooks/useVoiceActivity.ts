import { useEffect, useRef } from 'react'

/**
 * useVoiceActivity — detector local de voz (VAD) para poder interrumpir a
 * Mabel mientras habla.
 *
 * Por qué no basta con dejar el reconocedor abierto: `SpeechRecognition`
 * abre su propio micrófono y no expone el `MediaStream`, así que no se le
 * puede pedir cancelación de eco. Con los altavoces sonando, el reconocedor
 * transcribe a la propia Mabel y la conversación se interrumpe sola.
 *
 * Aquí abrimos un stream **nuestro** con `echoCancellation`, del que solo
 * medimos energía: nunca sale audio del navegador. El reconocedor —que sí
 * envía audio a Google en Chrome— se enciende únicamente cuando este
 * detector confirma que quien habla es la persona. Además de resolver el
 * eco, reduce lo que se manda a terceros.
 *
 * La medición vive en un `AudioWorklet`, no en un bucle de
 * `requestAnimationFrame`. Se comprobó en pruebas que rAF queda **pausado**
 * en cuanto la pestaña deja de estar visible, así que el detector se
 * quedaba sordo con solo cambiar de pestaña. El worklet corre en el hilo de
 * audio, a ritmo constante y sin depender de los fotogramas.
 *
 * El umbral es relativo al ruido de fondo, que se mide al arrancar: un
 * valor absoluto funcionaría en una habitación silenciosa y fallaría en una
 * cafetería. Y se exige voz sostenida, para que una tos o un golpe en la
 * mesa no corten a Mabel a media frase.
 */

interface Options {
  /** Solo escucha cuando está activo (típicamente, mientras Mabel habla). */
  enabled: boolean
  /** Se dispara una vez por activación, al confirmar voz sostenida. */
  onSpeechStart: () => void
  /** Cuánto debe mantenerse la voz por encima del ruido. */
  sustainMs?: number
  /** Cuántas veces el ruido de fondo se considera «alguien hablando». */
  factor?: number
}

const CALIBRATION_MS = 500
/** Suelo mínimo: en silencio absoluto el ruido de fondo tiende a 0 y
 *  cualquier chasquido superaría un umbral puramente relativo. */
const MIN_FLOOR = 0.012

/** Procesador que solo mide: calcula el RMS de cada bloque y lo publica. */
const WORKLET_SRC = `
class RmsMeter extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0]
    if (input && input[0]) {
      const channel = input[0]
      let sum = 0
      for (let i = 0; i < channel.length; i++) sum += channel[i] * channel[i]
      this.port.postMessage(Math.sqrt(sum / channel.length))
    }
    return true
  }
}
registerProcessor('rms-meter', RmsMeter)
`

export default function useVoiceActivity({
  enabled,
  onSpeechStart,
  sustainMs = 280,
  factor = 2.6,
}: Options) {
  const callbackRef = useRef(onSpeechStart)
  // En un efecto y no en el render: ver la nota de `useKeyboardShortcuts`.
  useEffect(() => {
    callbackRef.current = onSpeechStart
  })

  useEffect(() => {
    if (!enabled) return
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return

    let cancelled = false
    let stream: MediaStream | null = null
    let context: AudioContext | null = null
    let workletUrl: string | null = null

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        })
      } catch {
        // Permiso denegado o sin micrófono: el modo voz sigue funcionando
        // con el botón de siempre, solo se pierde la interrupción.
        return
      }
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      const Ctor =
        window.AudioContext ??
        (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      context = new Ctor()
      // El contexto puede nacer suspendido si no hubo gesto del usuario.
      if (context.state === 'suspended') await context.resume().catch(() => {})
      if (cancelled) return

      const source = context.createMediaStreamSource(stream)

      const startedAt = performance.now()
      let floor = 0
      let calibrationPeak = 0
      let aboveSince = 0
      let fired = false

      const onRms = (rms: number) => {
        if (cancelled || fired) return
        const elapsed = performance.now() - startedAt
        if (elapsed < CALIBRATION_MS) {
          // Mientras calibramos solo observamos: nos quedamos con el pico de
          // ruido ambiente para situar el umbral por encima de él.
          calibrationPeak = Math.max(calibrationPeak, rms)
          return
        }
        if (!floor) floor = Math.max(MIN_FLOOR, calibrationPeak)

        if (rms > floor * factor) {
          if (!aboveSince) aboveSince = performance.now()
          else if (performance.now() - aboveSince >= sustainMs) {
            fired = true
            callbackRef.current()
          }
        } else {
          aboveSince = 0
        }
      }

      try {
        workletUrl = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'text/javascript' }))
        await context.audioWorklet.addModule(workletUrl)
        if (cancelled) return
        const meter = new AudioWorkletNode(context, 'rms-meter')
        meter.port.onmessage = (event) => onRms(event.data as number)
        source.connect(meter)
        // El worklet necesita un destino para que el grafo se procese, pero
        // no debe oírse: ganancia a cero.
        const mute = context.createGain()
        mute.gain.value = 0
        meter.connect(mute)
        mute.connect(context.destination)
      } catch {
        // Sin AudioWorklet (Safari antiguo) se mide con un analizador y un
        // temporizador. `setInterval` también se ralentiza en segundo plano,
        // pero al menos no se detiene del todo como rAF.
        const analyser = context.createAnalyser()
        analyser.fftSize = 1024
        analyser.smoothingTimeConstant = 0.6
        source.connect(analyser)
        const buffer = new Float32Array(analyser.fftSize)
        const timer = window.setInterval(() => {
          if (cancelled) {
            window.clearInterval(timer)
            return
          }
          analyser.getFloatTimeDomainData(buffer)
          let sum = 0
          for (const sample of buffer) sum += sample * sample
          onRms(Math.sqrt(sum / buffer.length))
        }, 60)
      }
    }

    void start()

    return () => {
      cancelled = true
      stream?.getTracks().forEach((track) => track.stop())
      void context?.close().catch(() => {})
      if (workletUrl) URL.revokeObjectURL(workletUrl)
    }
  }, [enabled, sustainMs, factor])
}
