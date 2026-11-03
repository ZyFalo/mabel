import { Pencil } from 'lucide-react'
import { SLEEP_QUALITY_LEVELS, type SleepQualityLevel } from '../../constants/checkin'
import Section from './Section'
import Segmented from './Segmented'
import type { Dispatch, SetStateAction } from 'react'

/** La pregunta del sueño: la calidad y, plegadas, las horas exactas (opcionales). */
export default function PreguntaDeSueno({
  sleepQuality,
  toggleSleepQuality,
  sleepHoursOpen,
  setSleepHoursOpen,
  sleepHours,
  setSleepHours,
}: {
  sleepQuality: SleepQualityLevel | null
  toggleSleepQuality: (nivel: SleepQualityLevel) => void
  sleepHoursOpen: boolean
  setSleepHoursOpen: Dispatch<SetStateAction<boolean>>
  sleepHours: string
  setSleepHours: (valor: string) => void
}) {
  return (
    <Section label="¿Cómo dormiste anoche?">
      <Segmented
        options={SLEEP_QUALITY_LEVELS}
        value={sleepQuality}
        onToggle={toggleSleepQuality}
        ariaLabel="Calidad de sueño"
      />
      <div style={{ marginTop: 10 }}>
        <button
          type="button"
          onClick={() => {
            setSleepHoursOpen((v) => !v)
            if (sleepHoursOpen) setSleepHours('')
          }}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--mabel-700)',
            fontSize: 12,
            fontWeight: 500,
            cursor: 'pointer',
            padding: '6px 0',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontFamily: 'var(--font-sans)',
          }}
        >
          <Pencil size={12} />
          {sleepHoursOpen ? 'Quitar horas exactas' : 'También puedo decir las horas'}
        </button>
        {sleepHoursOpen && (
          <div className="fade-in" style={{ marginTop: 6 }}>
            <input
              type="number"
              min={0}
              max={24}
              step={0.5}
              value={sleepHours}
              onChange={(e) => setSleepHours(e.target.value)}
              placeholder="Ej: 6.5"
              // El texto de ejemplo desaparece al escribir, así que no
              // puede ser el nombre del campo: quien no ve la pantalla
              // se quedaría con un campo sin nombre a media frase.
              aria-label="Horas que dormiste"
              // Sin `autoFocus`: movía el foco sin que nadie lo pidiera
              // y en el móvil levantaba el teclado tapando el
              // formulario nada más abrir las horas.
              style={{
                width: 120,
                padding: '8px 12px',
                border: '1px solid var(--ink-300)',
                borderRadius: 8,
                fontSize: 14,
                color: 'var(--ink-900)',
                fontFamily: 'var(--font-sans)',
                outline: 'none',
              }}
              // Anillo además del borde: el contorno está apagado y un
              // cambio de color no basta como indicador de foco.
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'var(--mabel-600)'
                e.currentTarget.style.boxShadow = 'var(--ring-mabel)'
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'var(--ink-300)'
                e.currentTarget.style.boxShadow = 'none'
              }}
            />
            <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--ink-500)' }}>horas</span>
          </div>
        )}
      </div>
    </Section>
  )
}
