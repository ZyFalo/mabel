/**
 * MabelAvatar — Avatar 2D ilustrado de Mabel por capas SVG (Figma).
 *
 * Cada parte del personaje (bata, cara, ojos, cejas, pelo, nariz, boca)
 * es un SVG independiente exportado de Figma que comparten el mismo
 * sistema de coordenadas (viewBox 0 0 912 1173). Se apilan absolutamente
 * y se animan por separado vía transform/opacity, lo que permite:
 *   - parpadeo (opacity de las capas de ojos)
 *   - moods (translateY/rotate de cejas + scaleY de ojos)
 *   - lip-sync (swap de la capa de boca entre visemas BocaA/E/I/O/U)
 *
 * Conduce todo el estado conversacional `AvatarState` que ya gestiona
 * `Voice.tsx`. El lip-sync se engancha a `state === 'speaking'`, que
 * `Voice.tsx` mantiene activo durante toda la reproducción del TTS de
 * Piper — así la boca se mueve exactamente mientras suena el audio, sin
 * depender de `speechSynthesis` del navegador (que el prototipo usaba).
 *
 * Origen: prototipo vanilla de Zabdielneil (`Animaciones.js`, commits
 * 60140be + 90a69bf) portado a React. Los valores de los moods y la
 * cadencia de parpadeo/lip-sync se conservan del original.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react'

export type AvatarState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error'
  // happy/sad NO son estados conversacionales: son la reacción facial
  // de reposo que Voice.tsx aplica unos segundos tras hablar, según el
  // tono de la respuesta (ver utils/avatarEmotion + el efecto TTS).
  | 'happy'
  | 'sad'

const BASE = '/avatar/capasAvatar'

// ── Visemas de boca (capa swappable, dibujada encima de todo) ──────────
type Viseme = 'neutral' | 'a' | 'e' | 'i' | 'o' | 'u' | 'sonrisa' | 'triste'

const VISEME_SRC: Record<Viseme, string> = {
  neutral: `${BASE}/Boca/boca.svg`,
  a: `${BASE}/Boca/BocaA.svg`,
  e: `${BASE}/Boca/BocaE.svg`,
  i: `${BASE}/Boca/BocaI.svg`,
  o: `${BASE}/Boca/BocaO.svg`,
  u: `${BASE}/Boca/BocaU.svg`,
  sonrisa: `${BASE}/Boca/sonrisa.svg`,
  triste: `${BASE}/Boca/triste.svg`,
}

// ── Capas de fondo → frente. ORDEN EXACTO del prototipo: el pelo va
// después de ojos/cejas (flequillo sobre la frente) pero antes de
// nariz/boca. La boca NO está aquí — se renderiza aparte para el swap. ─
const LAYERS = [
  { key: 'bata', src: `${BASE}/Bata/bata.svg` },
  { key: 'cara', src: `${BASE}/Cara/cara.svg` },
  { key: 'ojoIzq', src: `${BASE}/Ojos/ojoIzq.svg` },
  { key: 'ojoDer', src: `${BASE}/Ojos/ojoDer.svg` },
  { key: 'cejaDer', src: `${BASE}/Cejas/cejaDer.svg` },
  { key: 'cejaIzq', src: `${BASE}/Cejas/cejaIzq.svg` },
  { key: 'pelo', src: `${BASE}/Pelo/pelo.svg` },
  { key: 'nariz', src: `${BASE}/Nariz/nariz.svg` },
] as const

// ── Moods: posición/rotación de cejas (en unidades Figma, sobre 1173 de
// alto) + escala vertical de ojos + boca en reposo. Conservados del
// prototipo (EMOCIONES). 'error' reusa el gesto 'sad'. ─────────────────
interface Mood {
  browsY: number
  browsRotDer: number
  browsRotIzq: number
  eyeScaleY: number
  boca: Viseme
}

const MOODS: Record<
  'neutral' | 'listening' | 'thinking' | 'speaking' | 'error' | 'happy' | 'sad',
  Mood
> = {
  neutral: { browsY: 0, browsRotDer: 0, browsRotIzq: 0, eyeScaleY: 1, boca: 'neutral' },
  listening: { browsY: -4, browsRotDer: 0, browsRotIzq: 0, eyeScaleY: 1.05, boca: 'neutral' },
  thinking: { browsY: -3, browsRotDer: 4, browsRotIzq: 0, eyeScaleY: 0.9, boca: 'neutral' },
  speaking: { browsY: 0, browsRotDer: 0, browsRotIzq: 0, eyeScaleY: 1, boca: 'neutral' },
  happy: { browsY: -7, browsRotDer: -2, browsRotIzq: 2, eyeScaleY: 1.1, boca: 'sonrisa' },
  sad: { browsY: 6, browsRotDer: 5, browsRotIzq: -5, eyeScaleY: 0.75, boca: 'triste' },
  error: { browsY: 6, browsRotDer: 5, browsRotIzq: -5, eyeScaleY: 0.75, boca: 'triste' },
}

const STATE_TO_MOOD: Record<AvatarState, keyof typeof MOODS> = {
  idle: 'neutral',
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
  happy: 'happy',
  sad: 'sad',
  error: 'error',
}

// Tempo de respiración por estado. happy/sad/error reposan con el tempo
// idle (flotación suave); solo los estados conversacionales activos
// tienen su propia cadencia.
const BREATHE_BY_STATE: Record<
  AvatarState,
  'idle' | 'listening' | 'thinking' | 'speaking'
> = {
  idle: 'idle',
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
  happy: 'idle',
  sad: 'idle',
  error: 'idle',
}

// Secuencia de visemas durante el habla. Los dos 'neutral' finales dan
// micro-pausas para que no parezca un bucle mecánico de vocales.
const VISEME_CYCLE: Viseme[] = ['a', 'e', 'i', 'o', 'u', 'neutral', 'neutral']
const LIPSYNC_INTERVAL_MS = 130
const FIGMA_HEIGHT = 1173

interface MabelAvatarProps {
  state?: AvatarState
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handler = () => setReduced(mq.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return reduced
}

export default function MabelAvatar({ state = 'idle' }: MabelAvatarProps) {
  const reduced = usePrefersReducedMotion()
  const moodKey = STATE_TO_MOOD[state]
  const mood = MOODS[moodKey]
  const isError = state === 'error'

  const [blink, setBlink] = useState(false)
  const [viseme, setViseme] = useState<Viseme>('neutral')

  // Preload de las capas swappable de boca para que el cambio de visema
  // durante el lip-sync sea instantáneo (sin un frame en blanco mientras
  // el browser baja el SVG). Las capas fijas las precarga el navegador
  // al renderizarse por primera vez.
  useEffect(() => {
    Object.values(VISEME_SRC).forEach((src) => {
      const img = new Image()
      img.src = src
    })
  }, [])

  // Parpadeo automático: cada 2.5–5.5s baja la opacidad de los ojos
  // 120ms. Se desactiva con reduced-motion (accesibilidad > estética).
  useEffect(() => {
    if (reduced) return
    let alive = true
    let openTimer: number | undefined
    let closeTimer: number | undefined
    const schedule = () => {
      openTimer = window.setTimeout(
        () => {
          if (!alive) return
          setBlink(true)
          closeTimer = window.setTimeout(() => {
            if (!alive) return
            setBlink(false)
            schedule()
          }, 120)
        },
        2500 + Math.random() * 3000,
      )
    }
    schedule()
    return () => {
      alive = false
      if (openTimer) clearTimeout(openTimer)
      if (closeTimer) clearTimeout(closeTimer)
    }
  }, [reduced])

  // Lip-sync: mientras `speaking`, cicla visemas. En cualquier otro
  // estado la boca queda en el reposo del mood. Con reduced-motion no
  // ciclamos (la boca se queda neutra/abierta sutil).
  useEffect(() => {
    if (state === 'speaking' && !reduced) {
      let idx = 0
      setViseme(VISEME_CYCLE[0])
      const iv = window.setInterval(() => {
        idx = (idx + 1) % VISEME_CYCLE.length
        setViseme(VISEME_CYCLE[idx])
      }, LIPSYNC_INTERVAL_MS)
      return () => clearInterval(iv)
    }
    setViseme(mood.boca)
    return undefined
  }, [state, reduced, mood.boca])

  // Respiración/flotación: clase CSS por estado (keyframes en index.css,
  // desactivados bajo reduced-motion vía media query).
  const breatheClass = `mabel-av-${BREATHE_BY_STATE[state]}`

  return (
    <div
      role="img"
      aria-label={`Avatar de Mabel — estado ${state}`}
      className={`mabel-avatar ${breatheClass}`}
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '912 / 1173',
        filter: isError ? 'grayscale(0.5) opacity(0.82)' : 'none',
        transition: 'filter var(--dur-base) var(--ease-out)',
      }}
    >
      {LAYERS.map((layer) => (
        <img
          key={layer.key}
          src={layer.src}
          alt=""
          draggable={false}
          style={layerStyle(layer.key, mood, blink)}
        />
      ))}

      {/* Boca — capa frontal swappable (visema actual) */}
      <img
        src={VISEME_SRC[viseme]}
        alt=""
        draggable={false}
        style={baseLayerStyle}
      />
    </div>
  )
}

// Estilo base compartido por todas las capas: ocupan el contenedor
// completo y se apilan. objectFit:contain las alinea por su viewBox
// común.
const baseLayerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  pointerEvents: 'none',
  userSelect: 'none',
}

/** Estilo dinámico por capa: cejas (translate+rotate del mood), ojos
 *  (scaleY del mood + opacity del parpadeo). El resto usa solo la base. */
function layerStyle(key: string, mood: Mood, blink: boolean): CSSProperties {
  // translateY de cejas en % del alto de la capa, convertido desde las
  // unidades Figma del mood (igual que el prototipo: browsY / 1173).
  const browsY = (mood.browsY / FIGMA_HEIGHT) * 100

  switch (key) {
    case 'cejaDer':
      return {
        ...baseLayerStyle,
        transform: `translateY(${browsY}%) rotate(${mood.browsRotDer}deg)`,
        transformOrigin: '70% 20%',
        transition: 'transform 0.4s ease',
      }
    case 'cejaIzq':
      return {
        ...baseLayerStyle,
        transform: `translateY(${browsY}%) rotate(${mood.browsRotIzq}deg)`,
        transformOrigin: '30% 20%',
        transition: 'transform 0.4s ease',
      }
    case 'ojoDer':
    case 'ojoIzq':
      return {
        ...baseLayerStyle,
        transform: `scaleY(${mood.eyeScaleY})`,
        transformOrigin: '50% 30%',
        opacity: blink ? 0 : 1,
        transition: 'transform 0.25s ease, opacity 0.08s ease',
      }
    default:
      return baseLayerStyle
  }
}
