import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'

/**
 * Small "i" badge that opens a contextual tooltip on hover/focus.
 *
 * Use this to add discoverable explanations to metric cards, chart titles,
 * KPI labels, etc. The badge is deliberately low-contrast (var(--ink-300))
 * so it never competes with the metric itself — admins who already know
 * what the metric means barely notice it; admins who don't can hover to
 * get a one-line explanation.
 *
 * The tooltip is keyboard accessible (Tab to focus the button + Esc to
 * dismiss when focused), screen-reader friendly (aria-describedby points
 * at the tooltip text), and viewport-aware (flips to the left edge when it
 * would overflow the right edge of the container).
 */
interface InfoHintProps {
  /** Plain-text explanation. Keep it short (one or two sentences). */
  text: string
  /** Larger hit area for touch / accessibility. Defaults to false. */
  large?: boolean
  /** Optional extra class on the trigger button. */
  className?: string
}

// Lo que mide la caja que responde al puntero (WCAG 2.5.8). El dibujo es
// más pequeño y va centrado dentro.
const ZONA_PULSABLE = 24

export default function InfoHint({ text, large = false, className }: InfoHintProps) {
  const [open, setOpen] = useState(false)
  const [alignRight, setAlignRight] = useState(false)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const tooltipId = useId()

  // Flip the tooltip to align by the right edge if the default left-anchored
  // position would overflow the viewport. Re-measured each time we open.
  useEffect(() => {
    if (!open || !triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const TOOLTIP_WIDTH_PX = 240
    const wouldOverflow = rect.left + TOOLTIP_WIDTH_PX > window.innerWidth - 8
    setAlignRight(wouldOverflow)
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const size = large ? 16 : 13

  // `<span role="button">` y no `<button>`, a propósito.
  //
  // Nació para poder vivir dentro de `MetricCard`, que con `onClick` era un
  // `<button>`; eso ya no es así desde el 2026-09-22. La razón que sigue en
  // pie es otra: `Consent.tsx` lo pone DENTRO de un `<label>`, y un `<button>`
  // es un elemento etiquetable. El HTML no admite uno dentro de una etiqueta
  // ajena, y una etiqueta sin `for` se asocia al primer etiquetable que
  // contiene: la ayuda le robaría la etiqueta a su casilla. El span cumple el
  // mismo contrato de teclado (Tab, Enter y Espacio, Escape) sin ese riesgo.
  function handleKeyDown(e: KeyboardEvent<HTMLSpanElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      setOpen((prev) => !prev)
    }
  }

  function handleClick(e: MouseEvent<HTMLSpanElement>) {
    // Touch devices have no hover; click toggles the tooltip. We also
    // stop propagation so a click on the hint does NOT trigger the parent
    // MetricCard's onClick (which would navigate away).
    e.preventDefault()
    e.stopPropagation()
    setOpen((prev) => !prev)
  }

  return (
    <span className={['relative inline-flex items-center', className ?? ''].join(' ')}>
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-label="Más información"
        aria-describedby={open ? tooltipId : undefined}
        aria-expanded={open}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        // La caja mide 24×24 DE VERDAD (WCAG 2.5.8) y el dibujo sigue en 13.
        //
        // Hasta el 2026-09-22 la caja era de 13 y una capa `::before`
        // agrandaba la zona pulsable. Con el dedo funcionaba, pero axe no ve
        // pseudoelementos: medía 13×13 y lo marcaba como serio junto a sus
        // vecinos. El margen negativo devuelve lo que la caja crece, así que
        // en la maquetación ocupa lo mismo que el dibujo. Aparece seis veces
        // en el onboarding y una en el consentimiento, además del panel.
        className="pista-info"
        style={{
          width: ZONA_PULSABLE,
          height: ZONA_PULSABLE,
          margin: -(ZONA_PULSABLE - size) / 2,
          flexShrink: 0,
          borderRadius: '50%',
          cursor: 'help',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          userSelect: 'none',
        }}
      >
        {/* Los colores y su reacción al ratón y al foco viven en
            `.pista-info__circulo` (index.css). */}
        <span
          aria-hidden="true"
          className="pista-info__circulo"
          style={{
            width: size,
            height: size,
            borderRadius: '50%',
            fontSize: Math.max(8, size - 5),
            lineHeight: 1,
            fontWeight: 700,
            fontFamily: 'serif',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          i
        </span>
      </span>
      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          style={{
            position: 'absolute',
            top: '100%',
            marginTop: 6,
            left: alignRight ? 'auto' : 0,
            right: alignRight ? 0 : 'auto',
            width: 240,
            maxWidth: 'min(240px, 90vw)',
            zIndex: 50,
            background: 'var(--ink-900)',
            color: 'var(--white, #fff)',
            borderRadius: 8,
            padding: '8px 10px',
            fontSize: 'var(--text-xs)',
            lineHeight: 1.45,
            boxShadow:
              '0 8px 24px -6px rgba(26, 17, 16, 0.18), 0 4px 8px -2px rgba(26, 17, 16, 0.10)',
            pointerEvents: 'none',
            fontFamily: 'var(--font-sans)',
            fontWeight: 400,
            letterSpacing: 0,
            textTransform: 'none',
          }}
        >
          {text}
        </span>
      )}
    </span>
  )
}
