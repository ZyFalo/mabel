import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import EscudoDeLaInstitucion from '../ui/EscudoDeLaInstitucion'
import { INSTITUCION } from '../../constants/institucion'
import { CirculoDeMabel, LaminaDeMabel } from './RetratoDeEntrada'

interface AuthShellProps {
  /** Hero copy rendered in the middle of the left gradient panel. */
  side: ReactNode
  /** Form / content rendered on the right white panel. */
  children: ReactNode
  /** When true, RIGHT panel uses max-w 640 (for legal text / onboarding). Defaults to 420. */
  wide?: boolean
  /**
   * When true, the LEFT gradient panel takes ~42% of the viewport instead of
   * splitting 50/50. Used for pages with a content-heavy right column (e.g.
   * the consent document) where leaving half the screen as decorative
   * gradient looks empty on wide desktops.
   */
  compactHero?: boolean
}

/**
 * AuthShell — split panel auth wrapper.
 *
 * LEFT (desktop only, hidden <md): gradient mabel-700 → 600 → 800 with decorative circles,
 * brand row top, hero `side` centered, lock disclaimer bottom.
 *
 * RIGHT: white background, form content centered, `wide` switches max-width 420 → 640.
 *
 * Mobile: left panel collapses to a top header strip with brand mark.
 */
export default function AuthShell({
  side,
  children,
  wide = false,
  compactHero = false,
}: AuthShellProps) {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        background: '#fff',
        // `overflow-x: hidden` (not `overflow: hidden`) so vertical body
        // scroll works on mobile when the form is taller than the viewport.
        // The previous `overflow: hidden` clipped everything below the fold
        // and the user couldn't reach the "Acepto y continuar" button on
        // small screens. The decorative left-panel circles are contained
        // by their own `overflow: hidden`, not by this root.
        overflowX: 'hidden',
      }}
    >
      {/* LEFT panel (>= md). When `compactHero`, the panel is a fixed
          ~42% of the viewport (with a soft cap) instead of `flex: 1`,
          so the right column takes the lion's share on wide desktops
          where the hero would otherwise be 50% of empty space. */}
      {/* `<aside>` y no un div: es contenido complementario —marca, lema y
          aviso legal— junto al formulario, que es la tarea principal. Sin
          landmark, `axe-core` marca cada bloque de aquí dentro como
          contenido fuera de región (`region`, moderate); eran 4 nodos en
          la portada y 18 en el registro, medido el 2026-09-15. */}
      <aside
        aria-label={`Mabel IA, ${INSTITUCION.nombreLargo}`}
        className="hidden md:flex"
        style={{
          flex: compactHero ? '0 0 42%' : 1,
          maxWidth: compactHero ? 620 : undefined,
          padding: '48px 56px',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background:
            'linear-gradient(160deg, var(--mabel-700) 0%, var(--mabel-600) 60%, var(--mabel-800) 100%)',
          color: '#fff',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Decorative circles */}
        <div
          aria-hidden
          style={{
            position: 'absolute',
            top: -180,
            right: -200,
            width: 480,
            height: 480,
            borderRadius: 999,
            background:
              'radial-gradient(circle, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0) 70%)',
          }}
        />
        <div
          aria-hidden
          style={{
            position: 'absolute',
            bottom: -160,
            left: -160,
            width: 380,
            height: 380,
            borderRadius: 999,
            background:
              'radial-gradient(circle, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 70%)',
          }}
        />

        {/* TOP brand row */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <EscudoDeLaInstitucion size={48} variant="blanco" />
          <div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Mabel IA</div>
            <div style={{ fontSize: 12, opacity: 0.75, marginTop: 1 }}>
              {INSTITUCION.nombreLargo}
            </div>
          </div>
        </div>

        {/* CENTER hero, con Mabel encima del lema (P08b): en el flujo y no
            flotando, para que no pueda pisarlo; y solo con alto para ella
            (`index.css`, «La entrada con Mabel»). */}
        <div style={{ position: 'relative' }}>
          <LaminaDeMabel />
          {side}
        </div>

        {/* BOTTOM disclaimer */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 12,
            opacity: 0.7,
          }}
        >
          <Lock size={13} />
          <span>Tus conversaciones son privadas y confidenciales.</span>
        </div>
      </aside>

      {/* MOBILE top header (< md). NOTE: `display` must be controlled via the
          className (flex md:hidden), NOT inline — inline styles override
          Tailwind's `md:hidden` and the header would leak into desktop.

          Notch/Dynamic Island: el header es `position: fixed; top: 0`, así
          que sin `env(safe-area-inset-top)` el contenido (logo + título)
          queda pegado al borde superior del viewport y el notch del iPhone
          (13 Pro+) lo tapa. Sumamos el inset al padding-top sin tocar el
          padding-bottom — la barra brand crece dinámicamente hasta cubrir
          también el área del notch con su gradient rojo (look continuo,
          no franja negra) y deja el contenido visible debajo.
          `paddingLeft/Right` con `max(24px, env(safe-area-inset-*))`
          cubre el caso landscape donde el notch invade los costados.

          `<header>` y no un div (DEF-22, 2026-10-17): en el móvil es la
          única marca que se ve, y como div quedaba fuera de cualquier región
          (axe `region` en 18 pantallas). En escritorio está oculto y la
          marca la lleva el `<aside>`. */}
      <header
        className="flex md:hidden"
        style={{
          // Patrón unificado de safe-area (CR-A10 review 2026-05-26)
          // — usamos los tokens `--safe-*` definidos en index.css en
          // vez de inlineor `env()` directamente. Si necesitamos
          // ajustar el fallback o aplicar un offset global, se hace
          // en :root y los 3 headers + OfflineBanner lo heredan.
          paddingTop: 'calc(20px + var(--safe-top))',
          paddingBottom: 20,
          paddingLeft: 'max(24px, var(--safe-left))',
          paddingRight: 'max(24px, var(--safe-right))',
          background:
            'linear-gradient(160deg, var(--mabel-700) 0%, var(--mabel-600) 60%, var(--mabel-800) 100%)',
          color: '#fff',
          alignItems: 'center',
          gap: 10,
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 1,
        }}
      >
        <EscudoDeLaInstitucion size={32} variant="blanco" />
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>Mabel IA</div>
          <div style={{ fontSize: 11, opacity: 0.75 }}>{INSTITUCION.nombreCorto}</div>
        </div>
        {/* Mabel asoma por el borde de la franja (P08b). El `<main>` reserva
            lo que asoma, así que no tapa nada en reposo. */}
        <CirculoDeMabel />
      </header>

      {/* RIGHT panel — formulario.
          Layout decisions:
          - `flex-direction: column` + `alignItems: center` (horizontal only)
            avoids the classic flex centering bug where `alignItems: center`
            with a child taller than the cross axis leaves the overflow
            unreachable above the visible area. With column layout and
            `margin: auto 0` on the child, the form centers vertically when
            it fits and pushes to the top when it doesn't — scroll natural.
          - `paddingTop: max(88px, ...)` reserves room for the mobile-only
            fixed header (~64px tall). On desktop the left panel is rendered
            in-flow so the 88px is just a regular top padding.
          - No `overflowY: auto` here — let the document body scroll. With
            the panel scrolling internally AND the root having `overflow:
            hidden`, mobile was double-clipping and the user couldn't reach
            the bottom of the form. */}
      {/* `<main>`: es la tarea de la pantalla —entrar, registrarse,
          consentir—. Ninguna vista pública lo tenía, así que `axe-core`
          marcaba `landmark-one-main` en las ocho. Se pone aquí, en el
          armazón compartido, y no en cada página: las ocho lo heredan. */}
      <main
        // El relleno de arriba, en `.entrada-principal` (index.css): en el
        // móvil, lo que mide la franja fija (con la muesca) más lo que
        // asoma Mabel por su borde (P08b); 48 px en escritorio, donde la
        // franja no se pinta. Sin el corte por anchura, cada pantalla de
        // la entrada quedaba 40 px más abajo en escritorio.
        className="flex-1 fade-in entrada-principal"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          paddingLeft: 24,
          paddingRight: 24,
          paddingBottom: 48,
          background: '#fff',
          minHeight: '100vh',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: wide ? 640 : 420,
            // `margin: auto 0` collapses to 0 when the child overflows the
            // panel (so the user can scroll), and centers vertically when
            // it fits — same UX as the previous `alignItems: center` but
            // without the unreachable-overflow trap.
            margin: 'auto 0',
          }}
        >
          {children}
        </div>
      </main>
    </div>
  )
}
