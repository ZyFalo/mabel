import { FOCUS_OPTIONS } from '../../constants/checkin'
import Section from './Section'
import { FOCUS_OTHER_MAX } from './focos'

/** La pregunta de los focos («¿De dónde viene lo que sientes?»): opciones de marcado múltiple y el campo de «Otro». */
export default function PreguntaDeFocos({
  focus,
  focusOther,
  setFocusOther,
  toggleFocus,
}: {
  focus: string[]
  focusOther: string
  setFocusOther: (valor: string) => void
  toggleFocus: (valor: string) => void
}) {
  return (
    <Section
      label="¿De dónde viene lo que sientes?"
      helper={
        focus.length === 0
          ? 'Puedes elegir más de uno'
          : `${focus.length} seleccionado${focus.length === 1 ? '' : 's'}`
      }
    >
      {/* Los focos son opciones de marcado múltiple, cada una con su
                `aria-pressed`: una lista de hermanos equivalentes, no una
                pila de botones sueltos. A diferencia de los grupos de
                arriba, aquí el contenedor no lleva `role="radiogroup"`, así
                que la lista no compite con ninguna semántica ARIA.

                El `display: flex` del `<li>`: el botón es `inline-flex`, y
                dentro de un `<li>` de bloque volvería a generar una línea
                de texto, con el hueco de los descendentes debajo. Con el
                `<li>` en flex no hay línea y la fila mide exactamente lo
                mismo que antes. */}
      <ul
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          listStyle: 'none',
          margin: 0,
          padding: 0,
        }}
      >
        {FOCUS_OPTIONS.map((opt) => {
          const selected = focus.includes(opt.value)
          const Icon = opt.icon
          return (
            <li key={opt.value} style={{ display: 'flex' }}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => toggleFocus(opt.value)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 14px',
                  borderRadius: 999,
                  border: `1.5px solid ${selected ? 'var(--mabel-600)' : 'var(--ink-200)'}`,
                  background: selected ? 'var(--mabel-50, #FDF2F2)' : '#fff',
                  color: selected ? 'var(--mabel-700)' : 'var(--ink-700)',
                  fontSize: 13,
                  fontWeight: selected ? 600 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  fontFamily: 'var(--font-sans)',
                }}
                onMouseEnter={(e) => {
                  if (!selected) e.currentTarget.style.borderColor = 'var(--mabel-600)'
                }}
                onMouseLeave={(e) => {
                  if (!selected) e.currentTarget.style.borderColor = 'var(--ink-200)'
                }}
              >
                <Icon
                  size={14}
                  style={{ color: selected ? 'var(--mabel-600)' : opt.color }}
                  aria-hidden="true"
                />
                {opt.label}
              </button>
            </li>
          )
        })}
      </ul>
      {/* Mini-input cuando "Otro" está activo */}
      {focus.includes('Otro') && (
        <div className="fade-in" style={{ marginTop: 10 }}>
          <input
            type="text"
            value={focusOther}
            onChange={(e) => setFocusOther(e.target.value.slice(0, FOCUS_OTHER_MAX))}
            placeholder="¿Quieres contarme brevemente?"
            aria-label="Cuéntame brevemente en qué quieres centrarte"
            maxLength={FOCUS_OTHER_MAX}
            style={{
              width: '100%',
              padding: '8px 12px',
              border: '1px solid var(--ink-300)',
              borderRadius: 8,
              fontSize: 13,
              color: 'var(--ink-900)',
              fontFamily: 'var(--font-sans)',
              outline: 'none',
            }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = 'var(--mabel-600)'
              e.currentTarget.style.boxShadow = 'var(--ring-mabel)'
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = 'var(--ink-300)'
              e.currentTarget.style.boxShadow = 'none'
            }}
          />
          <p
            style={{
              fontSize: 11,
              color: 'var(--ink-500)',
              textAlign: 'right',
              margin: '2px 2px 0',
            }}
          >
            {focusOther.length}/{FOCUS_OTHER_MAX}
          </p>
        </div>
      )}
    </Section>
  )
}
