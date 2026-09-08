import { coloresDeTono, type EstadoMabel } from '../../utils/mabelStatus'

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
  estado,
  className = '',
}: {
  estado: EstadoMabel
  className?: string
}) {
  const colores = coloresDeTono(estado.tono)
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
        background: colores.fondo,
        color: colores.texto,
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
          background: colores.punto,
          flexShrink: 0,
        }}
      />
      {estado.texto}
    </span>
  )
}
