import { useEffect, useState } from 'react'
import apiClient from '../../../api/client'
import { useToastStore } from '../../../stores/toastStore'
import { formatApiError } from '../../../utils/apiError'
import ActionButton from './ActionButton'

export default function CohortField({
  userId,
  currentCohort,
  isStaffAccount,
  onSaved,
}: {
  userId: string
  currentCohort: string | null
  isStaffAccount: boolean
  onSaved: () => void
}) {
  const addToast = useToastStore((s) => s.addToast)
  const [value, setValue] = useState(currentCohort ?? '')
  const [saving, setSaving] = useState(false)

  // Tras guardar, el panel recarga el detalle: el campo sigue al valor
  // que confirmó el backend, no al que se tecleó.
  useEffect(() => {
    setValue(currentCohort ?? '')
  }, [currentCohort])

  const trimmed = value.trim()
  const dirty = trimmed !== (currentCohort ?? '')

  async function submit(cohort: string | null, okMessage: string, errorMessage: string) {
    setSaving(true)
    try {
      await apiClient.patch(`/admin/users/${userId}/cohort`, { cohort })
      addToast({ type: 'success', message: okMessage })
      onSaved()
    } catch (err: unknown) {
      addToast({ type: 'error', message: formatApiError(err, errorMessage) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {isStaffAccount && (
        <p style={{ margin: 0, fontSize: 11, color: 'var(--warn-700)' }}>
          Las cuentas de personal normalmente no llevan grupo: los grupos existen para comparar
          entre estudiantes del estudio.
        </p>
      )}
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="piloto-fase1"
        disabled={saving}
        aria-label="Grupo"
        style={{
          width: '100%',
          border: '1px solid var(--ink-200)',
          borderRadius: 'var(--r-md)',
          padding: '7px 10px',
          fontSize: 'var(--text-sm)',
          fontFamily: 'var(--font-mono, monospace)',
          color: 'var(--ink-900)',
          background: saving ? 'var(--ink-50)' : '#fff',
          outline: 'none',
        }}
        onFocus={(e) => {
          e.currentTarget.style.borderColor = 'var(--mabel-600)'
          e.currentTarget.style.boxShadow = 'var(--ring-mabel)'
        }}
        onBlur={(e) => {
          e.currentTarget.style.borderColor = 'var(--ink-200)'
          e.currentTarget.style.boxShadow = 'none'
        }}
      />
      <div className="flex items-center" style={{ gap: 8, flexWrap: 'wrap' }}>
        <ActionButton
          tone="brand"
          disabled={saving || !dirty}
          onClick={() =>
            submit(
              trimmed.length > 0 ? trimmed : null,
              'Grupo actualizado.',
              'No se pudo actualizar el grupo.',
            )
          }
        >
          {saving ? 'Guardando…' : 'Guardar grupo'}
        </ActionButton>
        {currentCohort && (
          <ActionButton
            tone="danger-outline"
            disabled={saving}
            onClick={() => submit(null, 'Grupo quitado.', 'No se pudo quitar el grupo.')}
          >
            Quitar grupo
          </ActionButton>
        )}
      </div>
      <p style={{ margin: 0, fontSize: 11, color: 'var(--ink-500)', lineHeight: 1.4 }}>
        Agrupa a los estudiantes para poder comparar resultados entre grupos en la pantalla de
        métricas. Si la dejas vacía, la persona no entra en ninguna comparación.
      </p>
    </div>
  )
}
