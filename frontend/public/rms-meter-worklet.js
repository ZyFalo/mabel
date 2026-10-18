// Procesador del medidor de voz (`src/hooks/useVoiceActivity.ts`): solo mide.
//
// Es un archivo propio y no un `Blob` armado en el hook porque la política de
// contenido de la aplicación (`script-src 'self'`, sin `blob:`; D9 de
// `sesion-y-cabeceras`) solo deja cargar scripts del propio origen. Lo sirve
// `public/`, así que sale en la raíz de la aplicación, sin hash en el nombre.
//
// Calcula el RMS de cada bloque de audio y lo publica por el puerto; el umbral,
// la calibración y la duración mínima de la voz viven en el hook.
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
