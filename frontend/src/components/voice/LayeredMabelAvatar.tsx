import { useEffect, useMemo, useState } from 'react'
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

const MOUTHS = [
  `${BASE}/Boca/BocaA.svg`,
  `${BASE}/Boca/BocaE.svg`,
  `${BASE}/Boca/BocaI.svg`,
  `${BASE}/Boca/BocaO.svg`,
  `${BASE}/Boca/BocaU.svg`,
  `${BASE}/Boca/boca.svg`,
]

/** El usuario pidió menos movimiento a nivel de sistema: sin parpadeo ni lip-sync JS. */
function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export default function LayeredMabelAvatar({ state }: Props) {
  const [blinking, setBlinking] = useState(false)
  const [mouthIndex, setMouthIndex] = useState(0)

  // ── Precarga de bocas: el lip-sync alterna <img src>; sin esto la
  // primera vez cada visema se descarga a mitad de frase (BocaU pesa 1.8 MB).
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
  useEffect(() => {
    if (prefersReducedMotion()) return
    let blinkTimer: number
    let reopenTimer: number

    const scheduleBlink = () => {
      const delay = 2500 + Math.random() * 3000
      blinkTimer = window.setTimeout(() => {
        setBlinking(true)
        reopenTimer = window.setTimeout(() => {
          setBlinking(false)
          scheduleBlink()
        }, 120)
      }, delay)
    }

    scheduleBlink()
    return () => {
      window.clearTimeout(blinkTimer)
      window.clearTimeout(reopenTimer)
    }
  }, [])

  // ── Lip sync ──────────────────────────────────────────
  useEffect(() => {
    if (state !== 'speaking' || prefersReducedMotion()) {
      setMouthIndex(0)
      return
    }
    const timer = window.setInterval(() => {
      setMouthIndex((current) => (current + 1) % MOUTHS.length)
    }, 130)
    return () => window.clearInterval(timer)
  }, [state])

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
      className={`layered-mabel layered-mabel--${state}`}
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
