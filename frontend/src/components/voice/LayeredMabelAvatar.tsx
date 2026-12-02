import { useEffect, useMemo, useRef, useState } from 'react'
import './LayeredMabelAvatar.css'

/**
 * Los estados del avatar, cuándo se ponen y con qué boca:
 *
 * | Estado      | Cuándo                                                                 | Boca                   |
 * |-------------|------------------------------------------------------------------------|------------------------|
 * | `idle`      | en reposo                                                              | `boca.svg`             |
 * | `listening` | el micrófono escucha (chat, modo voz, Inicio)                          | `sonrisa.svg`          |
 * | `thinking`  | espera al modelo; el gesto sube por etapas (`thinkingStage`)            | `boca.svg`             |
 * | `speaking`  | la voz lee; la boca sigue las palabras (`wordTick`) o cicla             | visemas A, E, I, O, U  |
 * | `error`     | falla el micrófono o el reconocimiento                                 | `triste.svg`           |
 * | `calm`      | el check-in dice ánimo bajo o mucho estrés (`llegaConMalestar`), en el | `SonrisaBase.svg`      |
 * |             | chat: el reposo es sereno                                              |                        |
 * | `worried`   | se detectó riesgo; en el chat, mientras el panel SOS está abierto y    | `triste.svg`           |
 * |             | 12 s después de cerrarlo (`usePreocupacionTrasElPanel`)                |                        |
 *
 * Hubo un octavo, `surprised` (con `Sorpresa.svg`), que desde la decisión 60
 * ponía cara de sorpresa al saludar; el PO lo retiró por completo el
 * 2026-10-18: al saludar, Mabel se queda en su estado normal.
 *
 * Quien pinta el avatar decide el estado; este componente solo lo dibuja.
 */
export type AvatarState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error'
  | 'calm'
  | 'worried'

interface Props {
  state: AvatarState
  /**
   * Contador que avanza una unidad por cada palabra que la voz pronuncia
   * (lo alimenta el `onboundary` de `useTts`). Con él la boca se mueve al
   * ritmo real del habla y se para en las pausas entre frases, en vez de
   * ciclar a intervalo fijo. Si no se pasa, se mantiene el ciclo.
   */
  wordTick?: number
  /** Los ojos siguen al puntero. Solo tiene sentido a tamaño grande. */
  followPointer?: boolean
  /**
   * Cuánto lleva Mabel pensando, en etapas (0-3). Las calcula
   * `useEsperaDelModelo` con los perfiles de `constants/llmWait.ts`, que es
   * también de donde salen los textos de espera: así cara y texto cuentan
   * lo mismo. En el perfil caliente sube por los cortes de
   * `WAIT_STAGE_SECONDS`; en el de arranque en frío, Mabel despierta en la
   * 2 y pasa a la 3 si tarda. Dentro de una espera la etapa no baja, salvo
   * cuando un fallo del caliente resulta ser un arranque en frío.
   *
   * Sin esto Mabel sostiene la misma cara todo el rato y parece colgada.
   * Con las etapas levanta la mirada, junta las cejas y parpadea más, que
   * es lo que hace alguien que lleva un rato pensando.
   *
   * En caliente, casi la mitad de las esperas no pasan de la etapa 0 y la 1
   * es la que ve casi todo el mundo; en frío se ven las dos altas, y durante
   * minutos. Quien ajuste el gesto tiene que pensar en las dos cosas. Las
   * cifras, en `constants/llmWait.ts`.
   */
  thinkingStage?: number
}

const BASE = '/avatar/capasAvatar'

// Etiqueta accesible en español (el enum AvatarState es interno).
const STATE_LABEL: Record<AvatarState, string> = {
  idle: 'en reposo',
  listening: 'escuchando',
  thinking: 'pensando',
  speaking: 'hablando',
  error: 'con un problema',
  calm: 'tranquila',
  worried: 'preocupada',
}

// Los visemas abiertos primero; el último es la boca en reposo.
//
// BocaU.svg se regeneró el 2026-09-08: el export original era un único path
// de 1,8 MB con un relleno plano (#E7E7E7) que en pantalla resultaba
// invisible. La actual deriva de BocaO por transformación, así que conserva
// el sombreado del resto. Sustituir cuando llegue el re-export del equipo.
const MOUTHS = [
  `${BASE}/Boca/BocaA.svg`,
  `${BASE}/Boca/BocaE.svg`,
  `${BASE}/Boca/BocaI.svg`,
  `${BASE}/Boca/BocaO.svg`,
  `${BASE}/Boca/BocaU.svg`,
  `${BASE}/Boca/boca.svg`,
]
const OPEN_MOUTHS = 5
const RESTING_MOUTH = MOUTHS.length - 1
/** Sin otra palabra en este tiempo, la frase acabó: la boca se cierra. */
const MOUTH_CLOSE_MS = 360
// Si al empezar a hablar no llega ninguna palabra en este tiempo, la voz no
// las informa y la boca usa el ciclo fijo (ver «Lip sync»). La primera llega,
// con una voz que sí las informa, a los pocos milisegundos de empezar.
const FIRST_WORD_WAIT_MS = 700

/**
 * Cuánto permanecen cerrados los ojos en cada parpadeo.
 *
 * Tiene que ser MAYOR que `--blink-fade`, el fundido de opacidad que se
 * declara en el CSS. Hasta el 2026-09-21 el cierre y el fundido duraban
 * los dos 120 ms, así que la opacidad empezaba a volver en el mismo
 * instante en que llegaba a 0: no había ni un momento con los ojos
 * cerrados y el gesto se leía como un desvanecido, no como un parpadeo.
 */
export const BLINK_CLOSED_MS = 130

/**
 * Tope de desplazamiento del iris, en píxeles de pantalla.
 *
 * El ojo no lleva máscara que lo recorte, así que un desplazamiento
 * mayor hace asomar el iris fuera del párpado. Son los valores medidos
 * en Chrome al calibrar el seguimiento del puntero (`badb910`).
 *
 * `IRIS_SHIFT_MAX_Y` está repetido en el CSS como `--iris-shift-max`
 * —la mirada de espera se declara allí y no puede leer esta constante—,
 * y hay una prueba que vigila que los dos no se separen.
 */
const IRIS_SHIFT_MAX_X = 1.6
export const IRIS_SHIFT_MAX_Y = 1.1

/** El usuario pidió menos movimiento a nivel de sistema: sin parpadeo ni lip-sync JS. */
function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export default function LayeredMabelAvatar({
  state,
  wordTick,
  followPointer = false,
  thinkingStage = 0,
}: Props) {
  const [blinking, setBlinking] = useState(false)
  const [mouthIndex, setMouthIndex] = useState(RESTING_MOUTH)
  const rootRef = useRef<HTMLDivElement>(null)
  const hasWordSignal = wordTick !== undefined

  // ── Precarga de bocas: el lip-sync alterna <img src>; sin esto la
  // primera vez cada visema se descarga a mitad de frase.
  //
  // Solo donde Mabel habla, que es donde el padre pasa `wordTick` (Chat y
  // Voz). Home no lo pasa y solo pinta `idle`, `listening` y `thinking`, así
  // que precargar ahí las diez bocas de entonces le hacía descargar nueve archivos que no
  // pinta nunca (44 KiB con gzip, ya optimizados, de los 233 de la primera
  // visita). La boca de escuchar la pide el propio `<img>` al usarla, y
  // mientras llega se sigue viendo la anterior.
  //
  // Riesgo aceptado: si alguna pantalla hiciera hablar a Mabel SIN `wordTick`
  // (el ciclo fijo de abajo), cada boca se descargaría la primera vez que se
  // usa, a mitad de frase. Esa pantalla tiene que pasar `wordTick`.
  useEffect(() => {
    if (!hasWordSignal) return
    const extra = ['sonrisa', 'triste', 'SonrisaBase'].map((name) => `${BASE}/Boca/${name}.svg`)
    ;[...MOUTHS, ...extra].forEach((src) => {
      const img = new Image()
      img.src = src
    })
  }, [hasWordSignal])

  // ── Parpadeo automático ───────────────────────────────
  // `thinkingStage` entra en las dependencias a propósito: al subir de
  // etapa se reprograma el ciclo con el ritmo nuevo.
  useEffect(() => {
    if (prefersReducedMotion()) return
    let blinkTimer: number
    let reopenTimer: number

    // Pensar mucho rato acelera el parpadeo; es de los gestos que más
    // delatan que alguien sigue ahí y no se ha quedado congelado.
    const base = state === 'thinking' && thinkingStage >= 2 ? 1200 : 2500
    const spread = state === 'thinking' && thinkingStage >= 2 ? 1400 : 3000

    const scheduleBlink = (delay = base + Math.random() * spread) => {
      blinkTimer = window.setTimeout(() => {
        setBlinking(true)
        reopenTimer = window.setTimeout(() => {
          setBlinking(false)
          // Una de cada cinco veces, parpadeo doble: el ojo humano rara vez
          // parpadea a intervalos limpios y el patrón regular se nota.
          scheduleBlink(Math.random() < 0.2 ? 180 : undefined)
        }, BLINK_CLOSED_MS)
      }, delay)
    }

    scheduleBlink()
    return () => {
      window.clearTimeout(blinkTimer)
      window.clearTimeout(reopenTimer)
      // Cancelar los temporizadores NO reabre los ojos. Si este efecto se
      // rehace mientras el parpadeo está a medias, el `setBlinking(false)`
      // pendiente se va con el temporizador y las cuatro capas del ojo se
      // quedan en `opacity: 0` hasta el ciclo siguiente: entre 1,2 y 5,6 s
      // de cara sin ojos. No es hipotético —`state` y `thinkingStage` son
      // dependencias de este efecto, y durante una espera la etapa puede
      // cambiar hasta tres veces (los cortes de `constants/llmWait.ts`)—, y
      // es lo que reportó el PO
      // como «los ojos desaparecen» durante la espera.
      setBlinking(false)
    }
  }, [state, thinkingStage])

  // ── Lip sync ──────────────────────────────────────────
  // Con señal de palabra la boca la marca la voz; sin ella, ciclo fijo. Y con
  // señal pero sin palabras también: no todas las voces dicen dónde empieza
  // cada palabra (las de Google en Chrome para Windows y Android no lo hacen),
  // así que si al empezar a hablar no llega ninguna en
  // `FIRST_WORD_WAIT_MS`, ciclo fijo hasta que llegue una. Hasta
  // el 2026-12-02 el ciclo solo corría sin `wordTick`, y Chat y Voz siempre lo
  // pasan: con esas voces la boca se quedaba quieta mientras Mabel hablaba.
  const lastWordTickRef = useRef(wordTick)
  useEffect(() => {
    lastWordTickRef.current = wordTick
  }, [wordTick])
  useEffect(() => {
    if (state !== 'speaking' || prefersReducedMotion()) {
      setMouthIndex(RESTING_MOUTH)
      return
    }
    const initialTick = lastWordTickRef.current
    let cycle: number | undefined
    const startCycle = () => {
      cycle = window.setInterval(() => {
        // Llegó una palabra: desde aquí la boca la marca la voz.
        if (hasWordSignal && lastWordTickRef.current !== initialTick) {
          window.clearInterval(cycle)
          return
        }
        setMouthIndex((current) => (current + 1) % MOUTHS.length)
      }, 130)
    }
    if (!hasWordSignal) {
      startCycle()
      return () => window.clearInterval(cycle)
    }
    const wait = window.setTimeout(() => {
      if (lastWordTickRef.current === initialTick) startCycle()
    }, FIRST_WORD_WAIT_MS)
    return () => {
      window.clearTimeout(wait)
      window.clearInterval(cycle)
    }
  }, [state, hasWordSignal])

  // Cada palabra abre la boca en un visema distinto del anterior (ciclar
  // A-E-I-O-U en orden se lee como un bucle mecánico). Si no llega otra
  // palabra, la boca vuelve al reposo: así respeta las pausas reales.
  useEffect(() => {
    if (!hasWordSignal || state !== 'speaking' || prefersReducedMotion()) return
    setMouthIndex((current) => {
      let next = Math.floor(Math.random() * OPEN_MOUTHS)
      if (next === current) next = (next + 1) % OPEN_MOUTHS
      return next
    })
    const closing = window.setTimeout(() => setMouthIndex(RESTING_MOUTH), MOUTH_CLOSE_MS)
    return () => window.clearTimeout(closing)
  }, [wordTick, hasWordSignal, state])

  // ── Micro-mirada ──────────────────────────────────────
  // Escribe en variables CSS desde rAF en vez de en estado de React: la
  // mirada se actualiza con el puntero sin re-renderizar el árbol.
  //
  // Mientras habla, Mabel mira al frente. Seguir el cursor con la mirada
  // funciona cuando escucha o espera —se lee como atención—, pero hacerlo
  // mientras habla parece que se distrae de la persona a la que le está
  // hablando. Se guarda en un ref para no re-registrar el listener con
  // cada cambio de estado.
  const holdGazeRef = useRef(false)
  holdGazeRef.current = state === 'speaking'

  useEffect(() => {
    if (!followPointer || prefersReducedMotion()) return
    // Al empezar a hablar, la mirada vuelve al centro con la transición
    // de la pupila, sin esperar a que el puntero se mueva.
    if (state === 'speaking') {
      rootRef.current?.style.setProperty('--eye-x', '0px')
      rootRef.current?.style.setProperty('--eye-y', '0px')
    }
  }, [state, followPointer])

  useEffect(() => {
    if (!followPointer || prefersReducedMotion()) return
    let frame = 0
    const onMove = (event: PointerEvent) => {
      if (frame || holdGazeRef.current) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const el = rootRef.current
        if (!el) return
        const box = el.getBoundingClientRect()
        if (!box.width) return
        const clamp = (v: number) => Math.max(-1, Math.min(1, v))
        const dx = clamp((event.clientX - (box.left + box.width / 2)) / (box.width * 1.4))
        // Los ojos están en el tercio superior del lienzo, no en el centro.
        const dy = clamp((event.clientY - (box.top + box.height * 0.42)) / (box.height * 1.4))
        // Amplitud contenida: sin máscara que recorte, un desplazamiento
        // mayor haría asomar el iris fuera del párpado. El CSS vuelve a
        // acotar la suma de esto y de la mirada de espera.
        el.style.setProperty('--eye-x', `${(dx * IRIS_SHIFT_MAX_X).toFixed(2)}px`)
        el.style.setProperty('--eye-y', `${(dy * IRIS_SHIFT_MAX_Y).toFixed(2)}px`)
      })
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      if (frame) cancelAnimationFrame(frame)
      rootRef.current?.style.removeProperty('--eye-x')
      rootRef.current?.style.removeProperty('--eye-y')
    }
  }, [followPointer])

  // ── Boca según estado ─────────────────────────────────
  const mouthSrc = useMemo(() => {
    if (state === 'speaking') return MOUTHS[mouthIndex]
    if (state === 'error') return `${BASE}/Boca/triste.svg`
    // No existe Boca/Preocupada.svg en las capas exportadas; se reutiliza triste.svg
    if (state === 'worried') return `${BASE}/Boca/triste.svg`
    if (state === 'calm') return `${BASE}/Boca/SonrisaBase.svg`
    if (state === 'listening') return `${BASE}/Boca/sonrisa.svg`
    return `${BASE}/Boca/boca.svg`
  }, [state, mouthIndex])

  return (
    <div
      ref={rootRef}
      className={`layered-mabel layered-mabel--${state}`}
      data-thinking-stage={state === 'thinking' ? Math.min(thinkingStage, 3) : undefined}
      role="img"
      aria-label={`Avatar de Mabel, ${STATE_LABEL[state]}`}
    >
      {/* Bata — animada independientemente (respiración del pecho) */}
      <AvatarLayer src={`${BASE}/Bata/bata.svg`} className="layered-mabel__bata" />

      <AvatarLayer src={`${BASE}/Cara/cara.svg`} />

      {/* Ojos con parpadeo. El interior —pupila, iris y brillos— va en su
          propia capa y se mueve como una unidad: desplazar solo la pupila
          dentro de un iris quieto se veía antinatural, y mover el ojo
          entero arrastraba la cuenca. El párpado y el contorno no se
          mueven. Todas las capas comparten el parpadeo. */}
      <AvatarLayer
        src={`${BASE}/Ojos/ojoIzqSinIris.svg`}
        className={`layered-mabel__eye ${blinking ? 'layered-mabel__eye--closed' : ''}`}
      />
      <AvatarLayer
        src={`${BASE}/Ojos/ojoDerSinIris.svg`}
        className={`layered-mabel__eye ${blinking ? 'layered-mabel__eye--closed' : ''}`}
      />
      <AvatarLayer
        src={`${BASE}/Ojos/irisIzq.svg`}
        className={`layered-mabel__iris ${blinking ? 'layered-mabel__eye--closed' : ''}`}
      />
      <AvatarLayer
        src={`${BASE}/Ojos/irisDer.svg`}
        className={`layered-mabel__iris ${blinking ? 'layered-mabel__eye--closed' : ''}`}
      />

      {/* Cejas */}
      <AvatarLayer
        src={`${BASE}/Cejas/cejaIzq.svg`}
        className="layered-mabel__brow layered-mabel__brow--left"
      />
      <AvatarLayer
        src={`${BASE}/Cejas/cejaDer.svg`}
        className="layered-mabel__brow layered-mabel__brow--right"
      />

      <AvatarLayer src={`${BASE}/Pelo/pelo.svg`} />
      <AvatarLayer src={`${BASE}/Nariz/nariz.svg`} />

      {/* Boca animada */}
      <AvatarLayer src={mouthSrc} className="layered-mabel__mouth" />
    </div>
  )
}

function AvatarLayer({ src, className = '' }: { src: string; className?: string }) {
  return <img src={src} alt="" draggable={false} className={`layered-mabel__layer ${className}`} />
}
