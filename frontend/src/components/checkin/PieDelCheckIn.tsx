import { ArrowRight } from 'lucide-react'
import type { RefObject } from 'react'

/**
 * El pie de acciones del check-in, fijo al borde de la pantalla (P03): cuántas
 * preguntas van respondidas, volver y continuar. Lo monta `CheckIn`, que es
 * quien guarda.
 */
export default function PieDelCheckIn({
  pieRef,
  respondidas,
  handleSkip,
  handleSubmit,
  submitting,
  isDraft,
}: {
  pieRef: RefObject<HTMLElement | null>
  respondidas: number
  handleSkip: () => void
  handleSubmit: () => void | Promise<void>
  submitting: boolean
  isDraft: boolean
}) {
  return (
    <footer
      ref={pieRef}
      style={{
        position: 'sticky',
        bottom: 0,
        zIndex: 2,
        marginTop: 20,
        marginInline: -16,
        padding: '10px 16px calc(14px + var(--safe-bottom))',
        background: 'var(--ink-50)',
        borderTop: '1px solid var(--ink-200)',
      }}
    >
      <p
        style={{
          margin: '0 0 8px',
          textAlign: 'center',
          fontSize: 'var(--text-sm)',
          color: 'var(--ink-500)',
          lineHeight: 1.4,
        }}
      >
        {respondidas} de 7 respondidas · todas son opcionales
      </p>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <button
          type="button"
          onClick={handleSkip}
          disabled={submitting}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--ink-500)',
            fontSize: 14,
            fontWeight: 500,
            cursor: submitting ? 'not-allowed' : 'pointer',
            padding: '10px 4px',
            textDecoration: 'underline',
            textUnderlineOffset: 3,
            fontFamily: 'var(--font-sans)',
          }}
        >
          {/* Antes decía «Saltar todo», y nombraba dos destinos
                contrarios con la misma palabra: sin sesión vuelve al
                inicio, con sesión entra al chat. Cada camino dice ahora a
                dónde lleva. */}
          {isDraft ? 'Volver al inicio' : 'Volver a la conversación'}
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '12px 22px',
            borderRadius: 12,
            border: 'none',
            background: submitting ? 'var(--ink-300)' : 'var(--mabel-600)',
            color: '#fff',
            fontSize: 14,
            fontWeight: 600,
            cursor: submitting ? 'not-allowed' : 'pointer',
            transition: 'background-color 0.15s ease, transform 0.15s ease',
            boxShadow: submitting ? 'none' : 'var(--shadow-brand)',
            fontFamily: 'var(--font-sans)',
          }}
          onMouseEnter={(e) => {
            if (!submitting) e.currentTarget.style.background = 'var(--mabel-700, #8B1612)'
          }}
          onMouseLeave={(e) => {
            if (!submitting) e.currentTarget.style.background = 'var(--mabel-600)'
          }}
        >
          {submitting ? 'Guardando…' : isDraft ? 'Continuar' : 'Guardar cambios'}
          {!submitting && <ArrowRight size={16} />}
        </button>
      </div>
    </footer>
  )
}
