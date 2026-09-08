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

export default function useVoiceActivity({
  enabled,
  onSpeechStart,
  sustainMs = 280,
  factor = 2.6,
}: Options) {
  const callbackRef = useRef(onSpeechStart)
  callbackRef.current = onSpeechStart

  useEffect(() => {
    if (!enabled) return
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return

    let cancelled = false
    let stream: MediaStream | null = null
    let context: AudioContext | null = null
    let frame = 0

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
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
      const source = context.createMediaStreamSource(stream)
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      analyser.smoothingTimeConstant = 0.6
      source.connect(analyser)

      const buffer = new Float32Array(analyser.fftSize)
      const startedAt = performance.now()
      let floor = MIN_FLOOR
      let calibrationPeak = 0
      let aboveSince = 0
      let fired = false

      const tick = () => {
        if (cancelled || fired) return
        analyser.getFloatTimeDomainData(buffer)

        let sum = 0
        for (const sample of buffer) sum += sample * sample
        const rms = Math.sqrt(sum / buffer.length)

        const elapsed = performance.now() - startedAt
        if (elapsed < CALIBRATION_MS) {
          // Mientras calibramos solo observamos: nos quedamos con el pico de
          // ruido ambiente para situar el umbral por encima de él.
          calibrationPeak = Math.max(calibrationPeak, rms)
          frame = requestAnimationFrame(tick)
          return
        }
        if (floor === MIN_FLOOR) floor = Math.max(MIN_FLOOR, calibrationPeak)

        if (rms > floor * factor) {
          if (!aboveSince) aboveSince = performance.now()
          else if (performance.now() - aboveSince >= sustainMs) {
            fired = true
            callbackRef.current()
            return
          }
        } else {
          aboveSince = 0
        }
        frame = requestAnimationFrame(tick)
      }

      frame = requestAnimationFrame(tick)
    }

    void start()

    return () => {
      cancelled = true
      if (frame) cancelAnimationFrame(frame)
      stream?.getTracks().forEach((track) => track.stop())
      void context?.close().catch(() => {})
    }
  }, [enabled, sustainMs, factor])
}
