import InfoHint from '../InfoHint'

export default function ChartCard({
  title,
  subtitle,
  info,
  nivel = 3,
  children,
}: {
  title: string
  subtitle?: string
  /** Optional contextual help surfaced as a hover tooltip next to the title. */
  info?: string
  /**
   * Nivel del título. 3 bajo una sección con su propio h2 (Bienestar); 2 en
   * las pestañas que cuelgan las tarjetas directamente del h1 de la página.
   * Antes era siempre h3, y cuatro de las cinco pestañas saltaban un nivel.
   */
  nivel?: 2 | 3
  children: React.ReactNode
}) {
  const Titulo = nivel === 2 ? 'h2' : 'h3'
  return (
    <div className="tarjeta-del-panel">
      <div className="mb-3">
        <div className="flex items-center" style={{ gap: 6 }}>
          <Titulo className="text-sm font-semibold text-text-primary">{title}</Titulo>
          {info && <InfoHint text={info} />}
        </div>
        {subtitle && <p className="text-[11px] text-ink-500 mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </div>
  )
}
