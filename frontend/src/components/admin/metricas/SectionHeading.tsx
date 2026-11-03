/**
 * Encabezado de sección dentro de un tab. Visual minimal: título +
 * subtítulo opcional. Lo usa TabWellbeing para su única sección, la
 * Satisfacción: los tres bloques del check-in salieron del panel el
 * 2026-10-17 (`alcances-del-admin`).
 */
export default function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex items-baseline gap-3 mt-2">
      <h2 className="text-base font-semibold text-text-primary leading-tight">{title}</h2>
      {subtitle && <span className="text-[12px] text-ink-500">{subtitle}</span>}
    </div>
  )
}
