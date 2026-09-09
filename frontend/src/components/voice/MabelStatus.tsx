import { colorsForTone, type MabelState } from '../../utils/mabelStatus'

/**
 * Píldora de estado que acompaña al avatar. Es el único indicador de cómo
 * está Mabel: reemplaza al chip del modelo en la cabecera allí donde el
 * avatar se ve, para no repetir la misma información en dos sitios.
 *
 * `aria-live="polite"` porque el estado cambia solo —empieza a pensar,
 * despierta, responde— y quien no ve la pantalla necesita enterarse; pero
 * sin interrumpir lo que esté leyendo.
 */
export default function MabelStatus({
  state,
  className = '',
}: {
  state: MabelState
  className?: string
}) {
  const colors = colorsForTone(state.tone)
  return (
    <span
      role="status"
      aria-live="polite"
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        padding: '5px 13px',
        borderRadius: 'var(--r-full)',
        background: colors.background,
        color: colors.text,
        fontSize: 'var(--text-sm)',
        fontWeight: 600,
        fontFamily: 'var(--font-sans)',
        maxWidth: '100%',
        textAlign: 'center',
      }}
    >
      <span
        aria-hidden
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: colors.dot,
          flexShrink: 0,
        }}
      />
      {state.text}
    </span>
  )
}
