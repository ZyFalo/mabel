import { useId } from 'react'

/**
 * Un bloque de pregunta del check-in.
 *
 * El enunciado era un `<label>` que no etiquetaba nada: no tiene `htmlFor`
 * ni envuelve ningún control —debajo hay un grupo de botones, no un campo—,
 * así que para un lector de pantalla era texto suelto. Ahora es el `<h2>`
 * de la pregunta (el `<h1>` es el título de la pantalla), y con él las
 * siete preguntas se recorren saltando de encabezado en encabezado.
 *
 * `margin: 0` delante: un `<h2>` trae margen propio del navegador y sin
 * anularlo el bloque se separaría; los tamaños y pesos ya venían fijados a
 * mano, así que se mantienen tal cual y no se mueve un píxel.
 *
 * El nombre de la región sale del mismo `label` que pinta el encabezado
 * —una sola variable, imposible que se desincronicen—. Se usa `useId` y no
 * un texto paralelo para que el vínculo sea con el encabezado visible.
 */
export default function Section({
  label,
  helper,
  isLast,
  children,
}: {
  label: string
  helper?: string
  isLast?: boolean
  children: React.ReactNode
}) {
  const headingId = useId()
  return (
    // `.checkin-pregunta` la hace contenedor: las opciones se reparten según
    // el ancho de la pregunta, no el de la pantalla (index.css).
    <section
      aria-labelledby={headingId}
      className="checkin-pregunta"
      style={{
        marginBottom: isLast ? 0 : 22,
        paddingBottom: isLast ? 0 : 22,
        borderBottom: isLast ? 'none' : '1px solid var(--ink-100)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          marginBottom: 10,
          gap: 8,
        }}
      >
        <h2
          id={headingId}
          style={{
            margin: 0,
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--ink-900)',
            lineHeight: 1.4,
          }}
        >
          {label}
        </h2>
        {helper && (
          <span
            style={{
              fontSize: 11,
              color: 'var(--ink-500)',
              fontWeight: 500,
              flexShrink: 0,
              textAlign: 'right',
            }}
          >
            {helper}
          </span>
        )}
      </div>
      {children}
    </section>
  )
}
