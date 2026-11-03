import InfoHint from '../InfoHint'

export default function SectionCard({
  id,
  index,
  title,
  description,
  info,
  children,
}: {
  /** El ancla a la que lleva el índice de la página. */
  id: string
  index: string
  title: string
  description?: string
  /**
   * Ayuda que se despliega al pasar por encima o al enfocar con el
   * teclado. Para lo que el subtítulo no puede explicar sin alargarse:
   * qué consecuencia tiene tocar esta sección. Lo lee personal de
   * bienestar que no construyó el sistema.
   */
  info?: string
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-titulo`}
      className="seccion-de-configuracion bg-white rounded-lg overflow-hidden"
      style={{ border: '1px solid var(--ink-200)' }}
    >
      <header className="px-5 py-4 border-b border-gray-100 bg-gray-50/60">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary text-[11px] font-semibold tracking-wider">
            {index}
          </span>
          <div>
            <div className="flex items-center" style={{ gap: 6 }}>
              <h2
                id={`${id}-titulo`}
                className="text-base font-semibold text-text-primary leading-tight"
              >
                {title}
              </h2>
              {info && <InfoHint text={info} />}
            </div>
            {description && (
              <p className="text-[12px] text-text-primary/60 mt-0.5">{description}</p>
            )}
          </div>
        </div>
      </header>
      <div className="px-5 py-5">{children}</div>
    </section>
  )
}
