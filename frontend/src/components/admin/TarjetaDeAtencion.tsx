/**
 * Lo que pide atención en el Resumen: una cifra grande, qué significa y un
 * enlace adonde se atiende (P11, decisión 48 del PO; cambio
 * `repaso-del-panel`).
 *
 * Hasta el 2026-10-17 los eventos sin revisar y los reportes sin atender eran
 * dos tarjetas más entre siete, del mismo tamaño que «Usuarios registrados»,
 * en la tercera y la cuarta posición. Son el trabajo del día: van primero,
 * más grandes, y con el camino a la vista.
 *
 * El enlace es un `<Link>` de verdad —navega, así que se anuncia como enlace y
 * se puede abrir en otra pestaña— y su `::after` se estira sobre la tarjeta:
 * se pulsa en cualquier punto, como antes, sin anidar controles. La ayuda
 * queda por encima (`panel.css`, `.tarjeta-de-atencion`).
 */
import { useId } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import InfoHint from './InfoHint'

interface TarjetaDeAtencionProps {
  /** «Eventos sin revisar». */
  titulo: string
  /** La cifra; `null` cuando el servidor no la mandó. */
  valor: number | null
  cargando?: boolean
  /** Lo que se lee debajo de la cifra: «17 ocurrieron hoy». */
  detalle?: string
  /** Adónde lleva y cómo se dice: «Abrir la cola de eventos». */
  enlace: { a: string; texto: string }
  /** La explicación tras la «i». */
  info?: string
}

export default function TarjetaDeAtencion({
  titulo,
  valor,
  cargando = false,
  detalle,
  enlace,
  info,
}: TarjetaDeAtencionProps) {
  const idCifra = useId()
  const pendiente = !cargando && valor != null && valor > 0
  const sinNada = !cargando && valor === 0

  return (
    <section
      aria-label={titulo}
      className={`tarjeta-de-atencion${pendiente ? ' tarjeta-de-atencion--pendiente' : ''}`}
    >
      <div className="flex items-center" style={{ gap: 6, minWidth: 0 }}>
        <h3
          style={{
            margin: 0,
            fontSize: 'var(--text-xs)',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.14em',
            color: pendiente ? 'var(--mabel-700)' : 'var(--ink-500)',
          }}
        >
          {titulo}
        </h3>
        {info && <InfoHint text={info} />}
      </div>

      <p
        id={idCifra}
        className="flex items-baseline"
        style={{ margin: 0, gap: 10, minWidth: 0, flexWrap: 'wrap' }}
      >
        <span
          style={{
            fontSize: 'var(--text-5xl)',
            fontWeight: 800,
            lineHeight: 1,
            letterSpacing: '-0.03em',
            fontVariantNumeric: 'tabular-nums',
            color: pendiente ? 'var(--danger-700)' : 'var(--ink-900)',
          }}
        >
          {cargando || valor == null ? '—' : valor.toLocaleString('es-CO')}
        </span>
        {sinNada && (
          <span
            className="inline-flex items-center"
            style={{
              gap: 4,
              fontSize: 'var(--text-sm)',
              fontWeight: 700,
              color: 'var(--success-700)',
            }}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            Nada pendiente
          </span>
        )}
      </p>

      {(detalle || cargando || valor == null) && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-600)' }}>
          {cargando
            ? 'Cargando…'
            : valor == null
              ? // Un guion sin explicación se lee como «cero», y aquí puede
                // haber trabajo pendiente que no se ve.
                'El servidor no envió esta cifra'
              : detalle}
        </p>
      )}

      <Link
        to={enlace.a}
        className="tarjeta-de-atencion__enlace inline-flex items-center"
        aria-describedby={idCifra}
        style={{
          marginTop: 4,
          gap: 6,
          minHeight: 28,
          fontSize: 'var(--text-base)',
          fontWeight: 700,
          color: 'var(--mabel-700)',
          textDecoration: 'none',
          alignSelf: 'flex-start',
        }}
      >
        {enlace.texto}
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </section>
  )
}
