import { useEffect, useMemo, useRef, useState } from 'react'
import apiClient from '../../../api/client'
import { useToastStore } from '../../../stores/toastStore'
import { formatApiError } from '../../../utils/apiError'
import DisableGuardrailsModal from '../DisableGuardrailsModal'
import OverrideConfirmModal from '../OverrideConfirmModal'
import SectionCard from './SectionCard'
import AvisoDeteccionApagada from './AvisoDeteccionApagada'
import BloqueoDeEstudio from './BloqueoDeEstudio'
import InterruptorDeDeteccion from './InterruptorDeDeteccion'
import UmbralDeSeveridad from './UmbralDeSeveridad'
import PalabrasClave from './PalabrasClave'
import { normalizeKeyword } from './lectores'
import type { KeywordEntry } from './tipos'

// Los dos diálogos de esta sección, «Override del bloqueo de estudio» y
// «Vas a apagar la detección de riesgo», viven en `components/admin/` desde el
// 2026-10-17 y cumplen el contrato de diálogo (⑬ C-4, `useDialogoModal`).

export default function GuardrailsSection({
  initialKeywords,
  initialThreshold,
  initialEnabled,
  enabledUpdatedAt,
  initialStudyLock,
  onChanged,
}: {
  initialKeywords: KeywordEntry[]
  initialThreshold: number
  initialEnabled: boolean
  // `system_config.guardrails_enabled.updated_at`: con el filtro
  // apagado es, en la práctica, "apagado desde". Alimenta el aviso
  // persistente para que quien entre días después vea cuánto lleva así.
  enabledUpdatedAt: string | null
  initialStudyLock: boolean
  onChanged: () => void
}) {
  const addToast = useToastStore((s) => s.addToast)

  // Study lock
  const [studyLock, setStudyLock] = useState<boolean>(initialStudyLock)
  const [savingLock, setSavingLock] = useState(false)
  useEffect(() => setStudyLock(initialStudyLock), [initialStudyLock])

  // Override modal state
  const [pendingOverride, setPendingOverride] = useState<null | (() => Promise<void>)>(null)
  const [overrideRunning, setOverrideRunning] = useState(false)

  // Keywords (structured: each entry carries its `critical` flag)
  const [keywords, setKeywords] = useState<KeywordEntry[]>(initialKeywords)
  const [newKeyword, setNewKeyword] = useState('')
  // New entries default to non-critical. The admin can toggle the
  // newly-added chip's flag after creation. A "Crítica" pre-add toggle
  // lives next to the Agregar button.
  const [newKeywordCritical, setNewKeywordCritical] = useState(false)
  const [savingKeywords, setSavingKeywords] = useState(false)

  // Threshold
  const [threshold, setThreshold] = useState<number>(initialThreshold)
  const [savingThreshold, setSavingThreshold] = useState(false)

  // Enabled
  const [enabled, setEnabled] = useState<boolean>(initialEnabled)
  const [savingEnabled, setSavingEnabled] = useState(false)
  // Confirmación explícita SOLO para apagar. Encender es volver al
  // estado seguro y no debe estorbar.
  const [disableConfirmOpen, setDisableConfirmOpen] = useState(false)
  // Adónde vuelve el foco al cerrar ese diálogo: «Aplicar», que lo abrió, se
  // deshabilita al cancelar, y el foco se quedaba en el documento.
  const interruptorRef = useRef<HTMLButtonElement>(null)

  useEffect(() => setKeywords(initialKeywords), [initialKeywords])
  useEffect(() => setThreshold(initialThreshold), [initialThreshold])
  useEffect(() => setEnabled(initialEnabled), [initialEnabled])

  const keywordsDirty = useMemo(
    () =>
      keywords.length !== initialKeywords.length ||
      keywords.some(
        (k, i) =>
          k.keyword !== initialKeywords[i]?.keyword || k.critical !== initialKeywords[i]?.critical,
      ),
    [keywords, initialKeywords],
  )
  const thresholdDirty = threshold !== initialThreshold
  const enabledDirty = enabled !== initialEnabled

  async function saveStudyLock() {
    setSavingLock(true)
    try {
      await apiClient.patch('/admin/config/study_lock_enabled', { value: studyLock })
      addToast({
        type: 'success',
        message: studyLock ? 'Bloqueo de estudio activado.' : 'Bloqueo de estudio desactivado.',
      })
      // Con el bloqueo puesto el bloque de guardrails queda
      // `pointer-events-none`: un apagado pendiente sin aplicar ya no
      // podría confirmarse nunca, así que el interruptor vuelve al valor
      // del servidor en vez de quedarse mostrando un "apagado" falso.
      if (studyLock) setEnabled(initialEnabled)
      onChanged()
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo actualizar el bloqueo de estudio.'),
      })
    } finally {
      setSavingLock(false)
    }
  }

  const studyLockDirty = studyLock !== initialStudyLock

  // Wraps a PATCH call: if the lock is on, prompt the override modal first.
  function guardedSave(performPatch: (override: boolean) => Promise<void>) {
    if (!studyLock) {
      // No lock — just run
      return performPatch(false)
    }
    // Lock on — open modal
    setPendingOverride(() => async () => {
      setOverrideRunning(true)
      try {
        await performPatch(true)
        setPendingOverride(null)
      } finally {
        setOverrideRunning(false)
      }
    })
    return Promise.resolve()
  }

  function handleLockedError(err: unknown, fallback: string) {
    const status = (err as { response?: { status?: number } })?.response?.status
    if (status === 423) {
      addToast({
        type: 'error',
        message: 'Bloqueo de estudio activo: usa override explícito para modificar guardrails.',
      })
    } else {
      addToast({
        type: 'error',
        message: formatApiError(err, fallback),
      })
    }
  }

  function addKeyword() {
    const v = normalizeKeyword(newKeyword)
    if (!v) return
    if (keywords.some((k) => k.keyword === v)) {
      addToast({ type: 'warning', message: `"${v}" ya está en la lista.` })
      return
    }
    setKeywords((prev) => [...prev, { keyword: v, critical: newKeywordCritical }])
    setNewKeyword('')
    setNewKeywordCritical(false)
  }

  function removeKeyword(kw: string) {
    setKeywords((prev) => prev.filter((k) => k.keyword !== kw))
  }

  function toggleKeywordCritical(kw: string) {
    setKeywords((prev) => prev.map((k) => (k.keyword === kw ? { ...k, critical: !k.critical } : k)))
  }

  async function patchKeywords(override: boolean) {
    setSavingKeywords(true)
    try {
      await apiClient.patch(
        '/admin/config/safety_keywords',
        { value: keywords },
        override ? { headers: { 'X-Study-Lock-Override': 'true' } } : undefined,
      )
      addToast({ type: 'success', message: 'Lista de palabras clave actualizada.' })
      onChanged()
    } catch (err) {
      handleLockedError(err, 'No se pudo actualizar las palabras clave.')
    } finally {
      setSavingKeywords(false)
    }
  }
  function saveKeywords() {
    return guardedSave(patchKeywords)
  }

  async function patchThreshold(override: boolean) {
    setSavingThreshold(true)
    try {
      await apiClient.patch(
        '/admin/config/sos_severity_threshold',
        { value: threshold },
        override ? { headers: { 'X-Study-Lock-Override': 'true' } } : undefined,
      )
      addToast({ type: 'success', message: 'Umbral de severidad actualizado.' })
      onChanged()
    } catch (err) {
      handleLockedError(err, 'No se pudo actualizar el umbral.')
    } finally {
      setSavingThreshold(false)
    }
  }
  function saveThreshold() {
    return guardedSave(patchThreshold)
  }

  // Recibe el valor explícito (en vez de leer `enabled`) porque el aviso
  // persistente reactiva el filtro sin tocar antes el interruptor.
  // Devuelve si el servidor aceptó el cambio: los llamadores revierten
  // el interruptor cuando falla, para que la UI no siga afirmando
  // "apagado" mientras el backend conserva el filtro encendido.
  async function patchEnabled(override: boolean, value: boolean): Promise<boolean> {
    setSavingEnabled(true)
    try {
      await apiClient.patch(
        '/admin/config/guardrails_enabled',
        { value },
        override ? { headers: { 'X-Study-Lock-Override': 'true' } } : undefined,
      )
      addToast({
        type: value ? 'success' : 'warning',
        message: value
          ? 'Detección de riesgo activada.'
          : 'Detección de riesgo desactivada: no se registrará ningún evento de seguridad.',
      })
      onChanged()
      return true
    } catch (err) {
      handleLockedError(err, 'No se pudo actualizar el estado de guardrails.')
      return false
    } finally {
      setSavingEnabled(false)
    }
  }

  // Camino de ENCENDIDO. Pasa por `guardedSave` sin tocar nada más: si
  // el bloqueo de estudio está activo abre `OverrideConfirmModal`, como
  // el resto de la sección.
  function applyEnabled(value: boolean) {
    return guardedSave(async (override) => {
      const ok = await patchEnabled(override, value)
      if (!ok) setEnabled(initialEnabled)
    })
  }

  // Camino de APAGADO: confirmación propia primero. No llama a
  // `guardedSave` para no encadenar dos modales; el override del
  // bloqueo de estudio se resuelve dentro de `DisableGuardrailsModal`
  // (ver `confirmDisableGuardrails`).
  function saveEnabled() {
    if (!enabled) {
      setDisableConfirmOpen(true)
      return Promise.resolve()
    }
    return applyEnabled(true)
  }

  async function confirmDisableGuardrails() {
    // `studyLock` como flag de override: este diálogo ya pidió la
    // confirmación explícita que exige el bloqueo, y el backend deja la
    // marca en el audit log igual que por la vía de `guardedSave`.
    const ok = await patchEnabled(studyLock, false)
    setDisableConfirmOpen(false)
    if (!ok) setEnabled(initialEnabled)
  }

  function cancelDisableGuardrails() {
    // El servidor sigue con el filtro encendido: el interruptor vuelve
    // a reflejarlo (y "Aplicar" se deshabilita al dejar de estar sucio).
    setDisableConfirmOpen(false)
    setEnabled(initialEnabled)
  }

  const lockedClass = studyLock ? 'opacity-60 pointer-events-none select-none' : ''

  return (
    <SectionCard
      id="seccion-deteccion"
      index="02"
      title="Detección de riesgo"
      description="Palabras que activan una alerta, a partir de qué nivel se abre el panel de ayuda, y el interruptor general."
      info="Es lo que hace que Mabel reconozca cuándo un estudiante está en riesgo y le muestre las líneas de ayuda. Apagarlo no solo deja de avisar: deja de registrar lo ocurrido, así que después no hay forma de saber qué pasó."
    >
      <div className="flex flex-col gap-6">
        {/* Aviso persistente: mientras el servidor tenga la detección
            apagada, esto encabeza la sección en cada visita. Se apoya en
            `initialEnabled` (estado del servidor), no en `enabled`
            (borrador local), para no gritar por un cambio sin aplicar.
            Vive FUERA de `lockedClass`, así que su botón de reactivación
            sigue siendo pulsable con el bloqueo de estudio puesto —
            quedar encerrado en el estado inseguro sería lo peor de los
            dos mundos. */}
        {!initialEnabled && (
          <AvisoDeteccionApagada
            apagadaDesde={enabledUpdatedAt}
            activando={savingEnabled}
            onReactivar={() => applyEnabled(true)}
          />
        )}

        {/* Study lock sub-section */}
        <BloqueoDeEstudio
          studyLock={studyLock}
          onAlternar={() => setStudyLock((v) => !v)}
          onGuardar={saveStudyLock}
          guardando={savingLock}
          sucio={studyLockDirty}
        />

        {/* Toggle enabled */}
        <InterruptorDeDeteccion
          enabled={enabled}
          studyLock={studyLock}
          lockedClass={lockedClass}
          interruptorRef={interruptorRef}
          onAlternar={() => setEnabled((v) => !v)}
          onGuardar={saveEnabled}
          guardando={savingEnabled}
          sucio={enabledDirty}
        />

        {/* Severity threshold */}
        <UmbralDeSeveridad
          threshold={threshold}
          studyLock={studyLock}
          lockedClass={lockedClass}
          onCambiar={setThreshold}
          onGuardar={saveThreshold}
          guardando={savingThreshold}
          sucio={thresholdDirty}
        />

        {/* Keywords */}
        <PalabrasClave
          keywords={keywords}
          newKeyword={newKeyword}
          setNewKeyword={setNewKeyword}
          newKeywordCritical={newKeywordCritical}
          setNewKeywordCritical={setNewKeywordCritical}
          studyLock={studyLock}
          lockedClass={lockedClass}
          addKeyword={addKeyword}
          removeKeyword={removeKeyword}
          toggleKeywordCritical={toggleKeywordCritical}
          onGuardar={saveKeywords}
          guardando={savingKeywords}
          sucio={keywordsDirty}
        />
      </div>

      <DisableGuardrailsModal
        open={disableConfirmOpen}
        studyLock={studyLock}
        pending={savingEnabled}
        onConfirm={confirmDisableGuardrails}
        onCancel={cancelDisableGuardrails}
        devolverFocoA={interruptorRef}
      />

      <OverrideConfirmModal
        open={pendingOverride !== null}
        pending={overrideRunning}
        onCancel={() => setPendingOverride(null)}
        onConfirm={() => {
          if (pendingOverride) {
            pendingOverride()
          }
        }}
      />
    </SectionCard>
  )
}
