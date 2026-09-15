/**
 * Indicador de carga con voz propia.
 *
 * Por qué existe: la aplicación tenía siete ruedas giratorias y solo una
 * anunciaba algo. Para quien usa lector de pantalla, las otras seis eran
 * una pantalla vacía y en silencio — sin saber si está cargando, si
 * falló, o si sencillamente no hay nada. Medido el 2026-09-15.
 *
 * `role="status"` hace que el texto se anuncie al aparecer sin robar el
 * foco, que es justo el comportamiento que corresponde a algo que ocurre
 * solo. El texto va en un elemento visualmente oculto pero presente en
 * el árbol de accesibilidad: `display:none` o `visibility:hidden` lo
 * esconderían también de los lectores, que es lo contrario de lo que se
 * busca.
 *
 * La rueda lleva `aria-hidden` para que no se anuncie dos veces.
 */
export default function Cargando({
  texto = 'Cargando…',
  tamano = 32,
  className = '',
}: {
  texto?: string
  tamano?: number
  className?: string
}) {
  return (
    <div role="status" className={className}>
      <div
        aria-hidden
        className="animate-spin"
        style={{
          width: tamano,
          height: tamano,
          borderRadius: '50%',
          border: `${Math.max(2, Math.round(tamano / 8))}px solid var(--ink-200)`,
          borderTopColor: 'var(--mabel-600)',
        }}
      />
      <span
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: 'hidden',
          clip: 'rect(0,0,0,0)',
          whiteSpace: 'nowrap',
          border: 0,
        }}
      >
        {texto}
      </span>
    </div>
  )
}
