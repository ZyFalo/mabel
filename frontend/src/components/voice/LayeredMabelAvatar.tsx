import { useEffect, useMemo, useRef, useState } from 'react'
import './LayeredMabelAvatar.css'

export type AvatarState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error'
  | 'surprised'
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
   * Cuánto lleva Mabel pensando, en etapas (0-3), alineadas con los cortes
   * de `streamingStatusText`. La espera del arranque en frío puede llegar a
   * 90 s: sin esto Mabel sostiene la misma cara todo el rato y parece
   * colgada. Con las etapas levanta la mirada, junta las cejas y parpadea
   * más, que es lo que hace alguien que lleva un rato pensando.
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
  surprised: 'sorprendida',
  calm: 'tranquila',
  worried: 'preocupada',
}

// Los visemas abiertos primero; el último es la boca en reposo.
//
// BocaU.svg queda FUERA a propósito: el export la vectorizó como un único
// path de 1,8 MB con un solo relleno plano (#E7E7E7), sin las sombras que
// dan volumen a las demás, así que en pantalla se ve lavada —casi
// transparente— y rompe la secuencia. Además pesaba el 78 % de todas las
// bocas juntas. Volverá al ciclo cuando se re-exporte desde el diseño.
const MOUTHS = [
  `${BASE}/Boca/BocaA.svg`,
  `${BASE}/Boca/BocaE.svg`,
  `${BASE}/Boca/BocaI.svg`,
  `${BASE}/Boca/BocaO.svg`,
  `${BASE}/Boca/boca.svg`,
]
const OPEN_MOUTHS = 4
const RESTING_MOUTH = MOUTHS.length - 1
/** Sin otra palabra en este tiempo, la frase acabó: la boca se cierra. */
const MOUTH_CLOSE_MS = 360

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
  useEffect(() => {
    const extra = ['sonrisa', 'triste', 'Sorpresa', 'SonrisaBase'].map(
      (name) => `${BASE}/Boca/${name}.svg`,
    )
    ;[...MOUTHS, ...extra].forEach((src) => {
      const img = new Image()
      img.src = src
    })
  }, [])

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
        }, 120)
      }, delay)
    }

    scheduleBlink()
    return () => {
      window.clearTimeout(blinkTimer)
      window.clearTimeout(reopenTimer)
    }
  }, [state, thinkingStage])

  // ── Lip sync ──────────────────────────────────────────
  // Con señal de palabra la boca la marca la voz; sin ella, ciclo fijo.
  useEffect(() => {
    if (state !== 'speaking' || prefersReducedMotion()) {
      setMouthIndex(RESTING_MOUTH)
      return
    }
    if (hasWordSignal) return
    const timer = window.setInterval(() => {
      setMouthIndex((current) => (current + 1) % MOUTHS.length)
    }, 130)
    return () => window.clearInterval(timer)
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
  useEffect(() => {
    if (!followPointer || prefersReducedMotion()) return
    let frame = 0
    const onMove = (event: PointerEvent) => {
      if (frame) return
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
        el.style.setProperty('--eye-x', `${(dx * 3).toFixed(2)}px`)
        el.style.setProperty('--eye-y', `${(dy * 2).toFixed(2)}px`)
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
    if (state === 'surprised') return `${BASE}/Boca/Sorpresa.svg`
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

      {/* Ojos con parpadeo */}
      <AvatarLayer
        src={`${BASE}/Ojos/ojoIzq.svg`}
        className={`layered-mabel__eye ${blinking ? 'layered-mabel__eye--closed' : ''}`}
      />
      <AvatarLayer
        src={`${BASE}/Ojos/ojoDer.svg`}
        className={`layered-mabel__eye ${blinking ? 'layered-mabel__eye--closed' : ''}`}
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
