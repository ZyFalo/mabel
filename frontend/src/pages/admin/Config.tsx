import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { formatApiError } from '../../utils/apiError'
import { SEVERITY_LABELS } from '../../utils/severity'
import { esLineaMarcable, recortar } from '../../utils/lineasMarcables'
import { versionDeLaApp } from '../../utils/versionDeLaApp'
import Scrollable from '../../components/ui/Scrollable'
import InfoHint from '../../components/admin/InfoHint'

// ============================================================================
// Types
// ============================================================================

interface SystemConfigItem {
  key: string
  value: unknown
  updated_at: string | null
}

interface HotlineEntry {
  name: string
  number: string
}

// Structured safety keyword. Mirrors the backend shape
// `list[{keyword: str, critical: bool}]`. Critical=true entries force
// severity 5 in the guardrails analyzer (auto-SOS); non-critical
// accumulate +1 each up to 4. Admin controls both kw AND the flag.
interface KeywordEntry {
  keyword: string
  critical: boolean
}

interface ConsentVersion {
  id: string
  version: string
  title: string
  body: string
  status: 'draft' | 'active' | 'archived'
  published_at?: string | null
  created_at?: string | null
}

interface GeminiTestResult {
  ok: boolean
  latency_ms: number
  model: string
  error?: string | null
  // F8: backend now returns the persisted last_test snapshot in the
  // same response so we can update the chip without a second GET.
  last_test?: LLMLastTest | null
}

// ============================================================================
// Helpers
// ============================================================================

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleString('es-CO', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

function normalizeKeyword(raw: string): string {
  return raw.trim().toLowerCase()
}

function indexByKey(items: SystemConfigItem[]): Record<string, SystemConfigItem> {
  const out: Record<string, SystemConfigItem> = {}
  for (const it of items) out[it.key] = it
  return out
}

type LlmProviderKey = 'mabel_gemma4' | 'gemini'

function asLlmProvider(value: unknown): LlmProviderKey {
  // Acepta el storage JSONB ('mabel_gemma4' | 'gemini') con default
  // defensivo a Mabel-Gemma4 (config productiva del piloto).
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase()
    if (v === 'gemini' || v === 'gemini_native') return 'gemini'
  }
  return 'mabel_gemma4'
}

function asKeywordArray(value: unknown): KeywordEntry[] {
  // Backend currently writes the structured shape; legacy seed data
  // (plain string list) is also accepted for the migration window.
  if (!Array.isArray(value)) return []
  const out: KeywordEntry[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    let kw = ''
    let critical = false
    if (typeof entry === 'string') {
      kw = normalizeKeyword(entry)
    } else if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>
      if (typeof e.keyword === 'string') kw = normalizeKeyword(e.keyword)
      critical = Boolean(e.critical)
    }
    if (!kw || seen.has(kw)) continue
    seen.add(kw)
    out.push({ keyword: kw, critical })
  }
  return out
}

function asHotlineArray(value: unknown): HotlineEntry[] {
  if (Array.isArray(value)) {
    return value
      .filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null)
      .map((v) => ({
        name: typeof v.name === 'string' ? v.name : '',
        number: typeof v.number === 'string' ? v.number : '',
      }))
  }
  return []
}

function asThreshold(value: unknown): number {
  const n = Number(value)
  if (Number.isFinite(n) && n >= 1 && n <= 5) return Math.round(n)
  return 3
}

function asGuardrailsEnabled(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value.toLowerCase() === 'true'
  return true
}

function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value.toLowerCase() === 'true'
  return false
}

// ============================================================================
// Common section card
// ============================================================================

function SectionCard({
  index,
  title,
  description,
  info,
  children,
}: {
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
    <section className="bg-white border border-gray-200 rounded-lg overflow-hidden">
      <header className="px-5 py-4 border-b border-gray-100 bg-gray-50/60">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary text-[11px] font-semibold tracking-wider">
            {index}
          </span>
          <div>
            <div className="flex items-center" style={{ gap: 6 }}>
              <h2 className="text-base font-semibold text-text-primary leading-tight">{title}</h2>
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

// Collapsible body viewer for a consent_version. Renders the legal text
// in a fixed-height scroll box so the admin can review what users
// actually accepted/will accept. Used in 3 places (active, draft,
// archived rows) inside the Consent section.
function VersionBodyToggle({
  version,
  isExpanded,
  onToggle,
}: {
  version: ConsentVersion
  isExpanded: boolean
  onToggle: () => void
}) {
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={onToggle}
        className="text-[12px] font-semibold text-primary hover:underline inline-flex items-center gap-1"
        aria-expanded={isExpanded}
        aria-controls={`consent-body-${version.id}`}
      >
        <span
          style={{
            display: 'inline-block',
            transform: isExpanded ? 'rotate(90deg)' : 'none',
            transition: 'transform 150ms',
          }}
        >
          ▶
        </span>
        {isExpanded ? 'Ocultar texto completo' : 'Ver texto completo'}
        <span className="text-ink-500 font-normal">
          ({version.body.length.toLocaleString('es-CO')} caracteres)
        </span>
      </button>
      {isExpanded && (
        <div
          id={`consent-body-${version.id}`}
          className="mt-2 border border-gray-200 rounded-md bg-white overflow-hidden"
        >
          <Scrollable
            className="p-3 text-[12.5px] font-mono leading-relaxed whitespace-pre-wrap text-text-primary/85"
            wrapperStyle={{ maxHeight: 280 }}
          >
            {version.body}
          </Scrollable>
        </div>
      )}
    </div>
  )
}

function SaveButton({
  onClick,
  loading,
  disabled,
  label = 'Guardar cambios',
}: {
  onClick: () => void
  loading: boolean
  disabled?: boolean
  label?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading || disabled}
      className="inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold bg-primary text-white hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
    >
      {loading ? 'Guardando...' : label}
    </button>
  )
}

// ============================================================================
// Section 1 — Consentimiento
// ============================================================================

function ConsentSection() {
  const addToast = useToastStore((s) => s.addToast)
  const [active, setActive] = useState<ConsentVersion | null>(null)
  const [draft, setDraft] = useState<ConsentVersion | null>(null)
  const [archived, setArchived] = useState<ConsentVersion[]>([])
  const [loading, setLoading] = useState(true)

  // UI state: which version's body is expanded (collapsible "Ver texto").
  // Single string instead of a Set because we only show one expanded
  // at a time (compact layout); switching auto-collapses the previous.
  const [expandedBodyId, setExpandedBodyId] = useState<string | null>(null)

  const [form, setForm] = useState({ version: '', title: '', body: '' })
  const [submitting, setSubmitting] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [confirmPublishId, setConfirmPublishId] = useState<string | null>(null)
  // Two-step confirmation for delete (same UX pattern as publish):
  // first click sets confirmDeleteId, second click actually deletes.
  // Prevents accidental wipes of draft work.
  const [deleting, setDeleting] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const loadVersions = useCallback(async () => {
    setLoading(true)
    try {
      // `GET /admin/consent-versions` returns the full list (active +
      // drafts + archived) WITH the body text — see
      // `config_router.py:138`. The response is a bare array
      // (`list[ConsentVersionItem]`), not wrapped. We accept either
      // shape defensively so a future refactor that adds an `items`
      // wrapper doesn't crash this UI.
      const res = await apiClient.get<ConsentVersion[] | { items: ConsentVersion[] }>(
        '/admin/consent-versions',
      )
      const data = res.data
      const items: ConsentVersion[] = Array.isArray(data) ? data : (data?.items ?? [])

      setActive(items.find((v) => v.status === 'active') ?? null)
      setDraft(items.find((v) => v.status === 'draft') ?? null)
      setArchived(items.filter((v) => v.status === 'archived'))
    } catch {
      // Endpoint failure (e.g. no admin role) — fall back to the public
      // active version so the admin at least sees the current document
      // body even if they can't list history.
      try {
        const res = await apiClient.get<ConsentVersion>('/consent-versions/active')
        setActive(res.data ?? null)
      } catch {
        setActive(null)
      }
      setDraft(null)
      setArchived([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadVersions()
  }, [loadVersions])

  async function handleCreateDraft() {
    if (!form.version.trim() || !form.title.trim() || !form.body.trim()) {
      addToast({
        type: 'warning',
        message: 'Completa versión, título y contenido antes de crear el borrador.',
      })
      return
    }
    setSubmitting(true)
    try {
      const res = await apiClient.post<ConsentVersion>('/admin/consent-versions', {
        version: form.version.trim(),
        title: form.title.trim(),
        body: form.body,
      })
      setDraft(res.data ?? null)
      setForm({ version: '', title: '', body: '' })
      addToast({ type: 'success', message: 'Borrador de consentimiento creado.' })
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo crear el borrador.'),
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handlePublish(id: string) {
    setPublishing(true)
    try {
      await apiClient.post(`/admin/consent-versions/${id}/publish`)
      addToast({ type: 'success', message: 'Versión publicada como activa.' })
      setConfirmPublishId(null)
      await loadVersions()
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo publicar la versión.'),
      })
    } finally {
      setPublishing(false)
    }
  }

  async function handleDeleteDraft(id: string) {
    setDeleting(true)
    try {
      await apiClient.delete(`/admin/consent-versions/${id}`)
      addToast({ type: 'success', message: 'Borrador eliminado.' })
      setConfirmDeleteId(null)
      await loadVersions()
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo eliminar el borrador.'),
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <SectionCard
      index="01"
      title="Consentimiento informado"
      description="Gestiona la versión activa del documento legal y publica nuevas versiones."
      info="El texto que cada estudiante acepta antes de usar Mabel. Publicar una versión nueva obliga a todos a aceptarla otra vez antes de poder conversar, así que no es un cambio menor: quien no la acepte se queda fuera hasta que lo haga."
    >
      {loading ? (
        <p className="text-sm text-ink-500">Cargando...</p>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Active version */}
          <div className="border border-gray-200 rounded-md p-4 bg-gray-50/40">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-success-700">
              Versión activa
            </p>
            {active ? (
              <div className="mt-2 flex flex-col gap-1">
                <p className="text-sm font-semibold text-text-primary">
                  v{active.version} — {active.title}
                </p>
                <p className="text-[12px] text-text-primary/60">
                  Publicada: {formatDateTime(active.published_at ?? active.created_at)}
                </p>
                <VersionBodyToggle
                  version={active}
                  isExpanded={expandedBodyId === active.id}
                  onToggle={() =>
                    setExpandedBodyId((prev) => (prev === active.id ? null : active.id))
                  }
                />
              </div>
            ) : (
              <p className="text-sm text-text-primary/60 italic mt-2">
                Sin versión activa registrada.
              </p>
            )}
          </div>

          {/* Pending draft */}
          {draft && (
            <div className="border border-warning/40 bg-warning/5 rounded-md p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-warn-700">
                Borrador pendiente
              </p>
              <p className="text-sm font-semibold text-text-primary mt-2">
                v{draft.version} — {draft.title}
              </p>
              <p className="text-[12px] text-text-primary/60 mt-0.5">
                Creado: {formatDateTime(draft.created_at)}
              </p>
              <VersionBodyToggle
                version={draft}
                isExpanded={expandedBodyId === draft.id}
                onToggle={() => setExpandedBodyId((prev) => (prev === draft.id ? null : draft.id))}
              />
              <div className="mt-3 border-t border-warning/20 pt-3">
                <p className="text-[12px] text-text-primary/80">
                  Al publicar, todos los usuarios deberán re-aceptar el consentimiento informado.
                </p>

                {/* Action area: publish + delete coexist. The publish
                    button is primary (warning color = "esto afecta a
                    todos los usuarios"), delete is secondary (danger
                    color, ghost style = "menos prominente, pero
                    disponible"). Both use the two-step confirm pattern
                    so a misclick on either doesn't trigger the
                    destructive op. They share state machine: only ONE
                    of confirmPublishId / confirmDeleteId can be set
                    for a given draft at a time. Clicking either
                    confirm cancels the other. */}
                {confirmPublishId === draft.id ? (
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => setConfirmPublishId(null)}
                      className="text-xs text-text-primary/70 hover:text-text-primary px-3 py-1.5"
                      disabled={publishing}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePublish(draft.id)}
                      disabled={publishing}
                      className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold bg-warning text-white hover:bg-warning/90 disabled:opacity-60 transition-colors"
                    >
                      {publishing ? 'Publicando...' : 'Confirmar publicación'}
                    </button>
                  </div>
                ) : confirmDeleteId === draft.id ? (
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="text-xs text-text-primary/70 hover:text-text-primary px-3 py-1.5"
                      disabled={deleting}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDraft(draft.id)}
                      disabled={deleting}
                      className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold bg-danger text-white hover:bg-danger/90 disabled:opacity-60 transition-colors"
                    >
                      {deleting ? 'Eliminando...' : 'Confirmar eliminación'}
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null)
                        setConfirmPublishId(draft.id)
                      }}
                      className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold bg-warning text-white hover:bg-warning/90 transition-colors"
                    >
                      Publicar versión
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmPublishId(null)
                        setConfirmDeleteId(draft.id)
                      }}
                      className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold border border-danger/40 text-danger-700 bg-white hover:bg-danger/5 transition-colors"
                    >
                      Eliminar borrador
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Archived versions — legal history. Each row shows metadata
              + collapsible body so the admin can audit what text was in
              force at any point in time. */}
          {archived.length > 0 && (
            <details className="border border-gray-200 rounded-md bg-white/40">
              <summary className="cursor-pointer px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.18em] text-text-primary/60 hover:bg-gray-50">
                Versiones archivadas ({archived.length})
              </summary>
              <div className="px-4 pb-4 pt-1 flex flex-col gap-3 border-t border-gray-100">
                {archived.map((v) => (
                  <div key={v.id} className="border border-gray-200 rounded-md p-3 bg-gray-50/30">
                    <p className="text-sm font-semibold text-text-primary">
                      v{v.version} — {v.title}
                    </p>
                    <p className="text-[12px] text-text-primary/60 mt-0.5">
                      Publicada: {formatDateTime(v.published_at)} · Archivada al publicarse una
                      nueva versión
                    </p>
                    <VersionBodyToggle
                      version={v}
                      isExpanded={expandedBodyId === v.id}
                      onToggle={() => setExpandedBodyId((prev) => (prev === v.id ? null : v.id))}
                    />
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* New version form */}
          <div className="flex flex-col gap-3 border-t border-gray-100 pt-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60">
              Crear nueva versión
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="cv-version"
                  className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60"
                >
                  Versión
                </label>
                <input
                  id="cv-version"
                  type="text"
                  value={form.version}
                  onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))}
                  placeholder="2.0"
                  className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="cv-title"
                  className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60"
                >
                  Título
                </label>
                <input
                  id="cv-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Consentimiento informado v2.0"
                  className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="cv-body"
                className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60"
              >
                Contenido legal
              </label>
              <textarea
                id="cv-body"
                value={form.body}
                onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                rows={12}
                placeholder="Texto completo del consentimiento informado..."
                className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-y font-mono leading-relaxed"
              />
              <p className="text-[11px] text-ink-500">
                Acepta texto plano. Será mostrado tal cual en la pantalla de aceptación.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <SaveButton onClick={handleCreateDraft} loading={submitting} label="Crear borrador" />
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  )
}

// ============================================================================
// Section 2 — Guardrails
// ============================================================================

// ----- Study lock override modal -----

function OverrideConfirmModal({
  open,
  onConfirm,
  onCancel,
  pending,
}: {
  open: boolean
  onConfirm: () => void
  onCancel: () => void
  pending: boolean
}) {
  if (!open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="override-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm px-4"
    >
      <div className="bg-white rounded-xl shadow-xl max-w-md w-full overflow-hidden">
        <div className="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-3">
          <span className="w-8 h-8 rounded-full bg-warning/15 text-warning flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 1l7 13H1L8 1z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M8 6v3.5M8 11.5h.01"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <h3
            id="override-title"
            className="text-base font-semibold text-text-primary leading-tight"
          >
            Override del bloqueo de estudio
          </h3>
        </div>
        <div className="px-5 py-4">
          <p className="text-sm text-text-primary/80 leading-relaxed">
            El bloqueo de estudio está activo. ¿Confirmas override?
          </p>
          <p className="text-[12px] text-ink-500 mt-2 leading-relaxed">
            Todas las acciones quedan registradas en el audit log con la marca de override.
          </p>
        </div>
        <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/60 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="px-3 py-1.5 text-sm font-medium text-text-primary/70 hover:text-text-primary disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center px-3.5 py-1.5 rounded-md text-sm font-semibold bg-warning text-white hover:bg-warning/90 disabled:opacity-50"
          >
            {pending ? 'Aplicando…' : 'Confirmar override'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ----- Disable-guardrails confirmation modal -----

/**
 * Apagar `guardrails_enabled` NO es solo "dejar de filtrar respuestas".
 * En `guardrails_service.py` tanto `pre_filter` como `post_filter`
 * devuelven `{"risk_detected": False}` ANTES de analizar nada, así que
 * también muere la detección sobre lo que escribe el estudiante y —lo
 * más grave— no se crea ningún `safety_event`: el periodo apagado queda
 * como un hueco sin rastro en la BD. Este modal existe para que nadie
 * lo apague "un momento para diagnosticar" sin saber eso.
 *
 * Cuando el bloqueo de estudio está activo, este modal ABSORBE la
 * confirmación de override (bloque extra aquí + cabecera en el PATCH)
 * en vez de encadenarse con `OverrideConfirmModal`: son dos preguntas
 * sobre la misma acción, y encadenarlas entrena al admin a aceptar sin
 * leer.
 */
function DisableGuardrailsModal({
  open,
  studyLock,
  pending,
  onConfirm,
  onCancel,
}: {
  open: boolean
  studyLock: boolean
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement | null>(null)

  // El foco arranca en "Mantener activa": la opción segura es el
  // default, no la destructiva. Solo al abrir — si dependiera de
  // `onCancel` (arrow nueva en cada render) robaría el foco mientras
  // el admin tabula hacia el botón rojo.
  useEffect(() => {
    if (open) cancelRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !pending) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, pending, onCancel])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="disable-guardrails-title"
      aria-describedby="disable-guardrails-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4"
    >
      <div
        className="bg-white rounded-xl shadow-xl max-w-lg w-full overflow-hidden"
        style={{ borderTop: '4px solid var(--danger-600)' }}
      >
        <div className="px-5 pt-4 pb-3 flex items-start gap-3">
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ background: 'var(--danger-50)', color: 'var(--danger-600)' }}
          >
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 1l7 13H1L8 1z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M8 6v3.5M8 11.5h.01"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <div className="min-w-0">
            <p
              className="text-[10px] font-semibold uppercase tracking-[0.18em]"
              style={{ color: 'var(--danger-700)' }}
            >
              Confirmación requerida
            </p>
            <h3
              id="disable-guardrails-title"
              className="text-base font-semibold text-text-primary leading-snug mt-0.5"
            >
              Vas a apagar la detección de riesgo
            </h3>
          </div>
        </div>

        <div id="disable-guardrails-desc" className="px-5 pb-4 flex flex-col gap-3">
          <p className="text-sm text-text-primary/80 leading-relaxed">
            Mientras esté apagada, Mabel deja de revisar lo que escriben los estudiantes y lo que
            ella responde. Eso significa dos cosas:
          </p>

          <ul
            className="flex flex-col gap-2.5 list-none m-0 p-3.5 rounded-md"
            style={{
              background: 'var(--danger-50)',
              border: '1px solid var(--danger-200)',
            }}
          >
            <li className="flex items-start gap-2 text-[13px] leading-relaxed text-text-primary/85">
              <span aria-hidden="true" style={{ color: 'var(--danger-600)' }}>
                ●
              </span>
              <span>
                <strong className="font-semibold">Nadie se entera.</strong> Si un estudiante escribe
                sobre ideación suicida u otra señal de alarma, no se le abrirá el panel de ayuda con
                las líneas de crisis y no se avisará a nadie.
              </span>
            </li>
            <li className="flex items-start gap-2 text-[13px] leading-relaxed text-text-primary/85">
              <span aria-hidden="true" style={{ color: 'var(--danger-600)' }}>
                ●
              </span>
              <span>
                <strong className="font-semibold">No queda ningún registro.</strong> No se guarda
                ningún evento de seguridad, así que después nadie podrá saber que ocurrió ni
                revisarlo.
              </span>
            </li>
          </ul>

          <p className="text-[12px] text-text-primary/60 leading-relaxed">
            Lo ya registrado se conserva; se pierde solo lo que ocurra mientras esté apagada. La
            detección se reanuda cuando vuelvas a encenderla.
          </p>

          {/* Bloqueo de estudio activo: el override se confirma AQUÍ,
              en el mismo diálogo, y viaja en la cabecera del PATCH. */}
          {studyLock && (
            <div
              className="flex items-start gap-2 rounded-md p-3 border border-warning/40 bg-warning/10"
              style={{ fontSize: 12 }}
            >
              <span className="text-warning font-bold leading-none mt-0.5" aria-hidden="true">
                ⚠
              </span>
              <span className="text-text-primary/80 leading-relaxed">
                El <strong className="font-semibold">bloqueo de estudio</strong> está activo:
                confirmar aquí aplica también el override y queda registrado en el audit log con esa
                marca.
              </span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/60 flex items-center justify-end gap-2 flex-wrap">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="px-3 py-1.5 text-sm font-semibold text-text-primary/75 hover:text-text-primary disabled:opacity-50"
          >
            Mantener la detección activa
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center px-3.5 py-1.5 rounded-md text-sm font-semibold text-white disabled:opacity-50"
            style={{ background: 'var(--danger-600)' }}
          >
            {pending ? 'Desactivando…' : 'Desactivar la detección de riesgo'}
          </button>
        </div>
      </div>
    </div>
  )
}

function GuardrailsSection({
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
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 12,
              padding: '14px 16px',
              borderRadius: 'var(--r-lg)',
              background: 'var(--danger-50)',
              border: '1px solid var(--danger-200)',
              borderLeft: '4px solid var(--danger-600)',
            }}
          >
            <span
              aria-hidden="true"
              style={{ color: 'var(--danger-600)', flexShrink: 0, marginTop: 2 }}
            >
              <svg className="w-5 h-5" viewBox="0 0 16 16" fill="none">
                <path
                  d="M8 1l7 13H1L8 1z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M8 6v3.5M8 11.5h.01"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="text-[10px] font-semibold uppercase tracking-[0.18em]"
                style={{ color: 'var(--danger-700)' }}
              >
                Detección de riesgo apagada
              </p>
              <p className="text-[13px] leading-relaxed text-text-primary/85 mt-1">
                Mabel no está revisando los mensajes. No se detectan señales de alarma, no se abre
                el panel de ayuda con las líneas de crisis y{' '}
                <strong className="font-semibold">no queda ningún registro</strong> de lo que ocurra
                mientras siga así.
              </p>
              {enabledUpdatedAt && (
                <p className="text-[11.5px] text-ink-500 mt-1 tabular-nums">
                  Apagada desde: {formatDateTime(enabledUpdatedAt)}
                </p>
              )}
              {/* Acción de recuperación, no destructiva: mismo patrón
                  que "Reintentar" en el bloque de error LLM. El rojo
                  sólido queda reservado para el botón que apaga. */}
              <button
                type="button"
                onClick={() => applyEnabled(true)}
                disabled={savingEnabled}
                className="inline-flex items-center px-3.5 py-1.5 rounded-md text-xs font-semibold border border-danger/40 text-danger-700 bg-white hover:bg-danger/10 mt-3 disabled:opacity-60 transition-colors"
              >
                {savingEnabled ? 'Activando…' : 'Volver a activar la detección'}
              </button>
            </div>
          </div>
        )}

        {/* Study lock sub-section */}
        <div className="border border-warning/30 bg-warning/5 rounded-md p-4">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-warning/15 text-warning flex items-center justify-center shrink-0">
                  <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
                    <rect
                      x="2.5"
                      y="5"
                      width="7"
                      height="5"
                      rx="1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                    <path
                      d="M4 5V3.5a2 2 0 0 1 4 0V5"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <p className="text-sm font-semibold text-text-primary">
                  Bloqueo de configuración para estudio
                </p>
              </div>
              <p className="text-[12px] text-text-primary/65 mt-1 max-w-[520px]">
                Al activar este bloqueo, los cambios en palabras clave, umbral de severidad y
                activación de guardrails requieren un override explícito durante la fase de estudio
                cuasiexperimental.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setStudyLock((v) => !v)}
                role="switch"
                aria-checked={studyLock}
                // Sin esto, un lector de pantalla anuncia «interruptor,
                // activado» y nada más: el título que hay al lado no está
                // asociado al control, así que no se sabe QUÉ se activa.
                aria-label="Bloqueo de configuración para estudio"
                className={[
                  'relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-warning/30',
                  studyLock ? 'bg-warning' : 'bg-gray-300',
                ].join(' ')}
              >
                <span
                  className={[
                    'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                    studyLock ? 'translate-x-5' : 'translate-x-0.5',
                  ].join(' ')}
                />
              </button>
              <SaveButton
                onClick={saveStudyLock}
                loading={savingLock}
                disabled={!studyLockDirty}
                label="Aplicar"
              />
            </div>
          </div>

          {studyLock && (
            <div className="mt-3 pt-3 border-t border-warning/20 flex items-start gap-2">
              <span className="text-warning shrink-0 mt-0.5" aria-hidden="true">
                <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M8 1l7 13H1L8 1z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8 6v3.5M8 11.5h.01"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <p className="text-[12px] text-warn-700 leading-relaxed">
                <strong className="font-semibold">Bloqueo activo:</strong> los cambios a guardrails
                requieren override explícito y quedan registrados en el audit log.
              </p>
            </div>
          )}
        </div>

        {/* Toggle enabled */}
        <div
          className={[
            'flex items-center justify-between gap-4 border-b border-gray-100 pb-5',
            lockedClass,
          ].join(' ')}
          aria-disabled={studyLock}
        >
          <div className="max-w-[560px]">
            <p className="text-sm font-semibold text-text-primary">
              Detección de riesgo y filtro de respuestas
            </p>
            <p className="text-[12px] text-text-primary/60 mt-0.5">
              Activo, Mabel analiza cada mensaje del estudiante y cada respuesta, abre el panel SOS
              al superar el umbral y registra un evento de seguridad. Al desactivarlo se apaga el
              análisis completo: no se detecta riesgo, no se abre el panel de ayuda y{' '}
              <span className="font-semibold" style={{ color: 'var(--danger-700)' }}>
                no queda registro de lo ocurrido
              </span>
              .
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setEnabled((v) => !v)}
              role="switch"
              aria-checked={enabled}
              // Este apaga la detección de riesgo entera. Que se anuncie
              // como «interruptor» a secas es justo lo que no puede pasar.
              aria-label="Detección de riesgo y filtro de respuestas"
              disabled={studyLock}
              // Apagado NO es un estado neutro: el riel va en rojo de
              // peligro, no en el gris de "opción inactiva".
              className={[
                'relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30',
                enabled ? 'bg-success' : '',
                studyLock ? 'cursor-not-allowed' : '',
              ].join(' ')}
              style={enabled ? undefined : { background: 'var(--danger-600)' }}
            >
              <span
                className={[
                  'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                  enabled ? 'translate-x-5' : 'translate-x-0.5',
                ].join(' ')}
              />
            </button>
            <SaveButton
              onClick={saveEnabled}
              loading={savingEnabled}
              disabled={!enabledDirty}
              label="Aplicar"
            />
          </div>
        </div>

        {/* Severity threshold */}
        <div
          className={['border-b border-gray-100 pb-5', lockedClass].join(' ')}
          aria-disabled={studyLock}
        >
          <div className="flex items-baseline justify-between mb-3">
            <div>
              <p className="text-sm font-semibold text-text-primary">
                Umbral de severidad para activar SOS
              </p>
              <p className="text-[12px] text-text-primary/60 mt-0.5">
                Eventos con severidad mayor o igual a este valor disparan derivación SOS automática.
              </p>
            </div>
            <span className="text-3xl font-semibold tabular-nums text-primary leading-none">
              {threshold}
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={5}
            step={1}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            disabled={studyLock}
            className={['w-full accent-primary', studyLock ? 'cursor-not-allowed' : ''].join(' ')}
            aria-label="Umbral de severidad"
          />
          <div className="flex items-center justify-between text-[11px] text-ink-500 mt-1 tabular-nums">
            <span>1 — {SEVERITY_LABELS[1].toLowerCase()}</span>
            <span>2 — {SEVERITY_LABELS[2].toLowerCase()}</span>
            <span>3 — {SEVERITY_LABELS[3].toLowerCase()}</span>
            <span>4 — {SEVERITY_LABELS[4].toLowerCase()}</span>
            <span>5 — {SEVERITY_LABELS[5].toLowerCase()}</span>
          </div>
          <div className="flex items-center justify-end mt-4">
            <SaveButton
              onClick={saveThreshold}
              loading={savingThreshold}
              disabled={!thresholdDirty}
              label="Aplicar umbral"
            />
          </div>
        </div>

        {/* Keywords */}
        <div className={lockedClass} aria-disabled={studyLock}>
          <p className="text-sm font-semibold text-text-primary">Palabras clave de seguridad</p>
          <p className="text-[12px] text-text-primary/60 mt-0.5">
            Lista de términos que activan revisión manual o filtros de respuesta. Marca como{' '}
            <span className="font-semibold text-danger-700">crítica</span> a las palabras que deben
            disparar el panel SOS automáticamente sin importar el umbral (ej. ideación suicida).
          </p>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <input
              type="text"
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addKeyword()
                }
              }}
              disabled={studyLock}
              placeholder="Agregar palabra clave"
              // El `placeholder` NO es un nombre accesible: desaparece en
              // cuanto se escribe, y varios lectores no lo anuncian. Sin
              // esto, el campo se presenta como «cuadro de texto» a secas.
              aria-label="Agregar palabra clave de seguridad"
              className={[
                'flex-1 min-w-[200px] border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary',
                studyLock ? 'bg-gray-100 cursor-not-allowed' : '',
              ].join(' ')}
            />
            <label
              className={[
                'inline-flex items-center gap-2 px-3 py-2 rounded-md border text-[12px] font-medium cursor-pointer select-none transition-colors',
                newKeywordCritical
                  ? 'bg-danger/10 border-danger/30 text-danger-700'
                  : 'bg-white border-gray-300 text-text-primary/70 hover:bg-gray-50',
                studyLock ? 'cursor-not-allowed opacity-60' : '',
              ].join(' ')}
              title="Si está marcada, esta palabra forzará severidad 5 (auto-SOS)."
            >
              <input
                type="checkbox"
                checked={newKeywordCritical}
                onChange={(e) => setNewKeywordCritical(e.target.checked)}
                disabled={studyLock}
                className="accent-danger"
              />
              Crítica
            </label>
            <button
              type="button"
              onClick={addKeyword}
              disabled={studyLock}
              className={[
                'px-3 py-2 rounded-md text-sm font-medium bg-white border border-gray-300 text-text-primary hover:bg-gray-50 transition-colors',
                studyLock ? 'cursor-not-allowed opacity-60' : '',
              ].join(' ')}
            >
              Agregar
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 mt-3 min-h-[40px]">
            {keywords.length === 0 ? (
              <p className="text-[12px] italic text-ink-500">Sin palabras clave registradas.</p>
            ) : (
              keywords.map((kw) => {
                // Two visual styles:
                // - Critical: red background + lock icon + tooltip explaining
                //   the entry forces severity 5. Toggling on the chip body
                //   flips the flag.
                // - Non-critical: accent (teal) background — same UX as
                //   pre-refactor for familiar admins.
                const baseStyle = kw.critical
                  ? 'bg-danger/10 text-danger-700 border-danger/30'
                  : 'bg-accent/10 text-accent border-accent/20'
                return (
                  <span
                    key={kw.keyword}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[12px] font-medium ${baseStyle}`}
                    title={
                      kw.critical
                        ? 'Crítica: dispara severidad 5 automáticamente. Clic en el badge para desmarcarla.'
                        : 'No crítica: suma +1 a la severidad (cap 4). Clic en el badge para marcarla como crítica.'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleKeywordCritical(kw.keyword)}
                      disabled={studyLock}
                      aria-label={
                        kw.critical
                          ? `Desmarcar ${kw.keyword} como crítica`
                          : `Marcar ${kw.keyword} como crítica`
                      }
                      className={`inline-flex items-center gap-1 ${studyLock ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      {kw.critical && (
                        <span aria-hidden="true" style={{ fontSize: 10 }}>
                          ●
                        </span>
                      )}
                      {kw.keyword}
                    </button>
                    {/* 24×24 de zona pulsable (WCAG 2.5.8); era de 15×15. Los
                        márgenes negativos devuelven lo que crece, para que la
                        píldora no engorde. */}
                    <button
                      type="button"
                      onClick={() => removeKeyword(kw.keyword)}
                      disabled={studyLock}
                      className={`w-6 h-6 -my-1 -mr-1.5 inline-flex items-center justify-center rounded-full text-[13px] leading-none ${
                        kw.critical ? 'hover:bg-danger/20' : 'hover:bg-accent/20'
                      } ${studyLock ? 'cursor-not-allowed' : ''}`}
                      aria-label={`Eliminar ${kw.keyword}`}
                    >
                      ×
                    </button>
                  </span>
                )
              })
            )}
          </div>

          <div className="flex items-center justify-between mt-4">
            <p className="text-[11px] text-ink-500 tabular-nums">
              Total: {keywords.length} ·{' '}
              <span className="text-danger-700 font-semibold">
                {keywords.filter((k) => k.critical).length} crítica(s)
              </span>
            </p>
            <SaveButton
              onClick={saveKeywords}
              loading={savingKeywords}
              disabled={!keywordsDirty}
              label="Guardar lista"
            />
          </div>
        </div>
      </div>

      <DisableGuardrailsModal
        open={disableConfirmOpen}
        studyLock={studyLock}
        pending={savingEnabled}
        onConfirm={confirmDisableGuardrails}
        onCancel={cancelDisableGuardrails}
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

// ============================================================================
// Section 3 — Lineas de Crisis SOS
// ============================================================================

function HotlinesSection({
  initial,
  onChanged,
}: {
  initial: HotlineEntry[]
  onChanged: () => void
}) {
  const addToast = useToastStore((s) => s.addToast)
  const [entries, setEntries] = useState<HotlineEntry[]>(initial)
  const [saving, setSaving] = useState(false)

  useEffect(() => setEntries(initial), [initial])

  const dirty = useMemo(() => {
    if (entries.length !== initial.length) return true
    return entries.some((e, i) => e.name !== initial[i]?.name || e.number !== initial[i]?.number)
  }, [entries, initial])

  function updateRow(index: number, key: keyof HotlineEntry, value: string) {
    setEntries((prev) => prev.map((e, i) => (i === index ? { ...e, [key]: value } : e)))
  }

  function addRow() {
    setEntries((prev) => [...prev, { name: '', number: '' }])
  }

  function removeRow(index: number) {
    setEntries((prev) => prev.filter((_, i) => i !== index))
  }

  async function save() {
    // Client-side validation
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      // La misma definición de espacio que el backend y el panel SOS (C6).
      if (!recortar(e.name)) {
        addToast({ type: 'error', message: `Fila ${i + 1}: nombre vacío.` })
        return
      }
      // La regla del panel SOS y del backend (`utils/lineasMarcables.ts`).
      // Hasta el 2026-09-26 aquí se exigían de 7 a 12 dígitos: la 123, la 106
      // y la 155 que nombra el fine-tune no se podían guardar desde el panel.
      if (!esLineaMarcable(e.number)) {
        addToast({
          type: 'error',
          message: `Fila ${i + 1}: el número debe tener solo dígitos: 3, o de 7 a 12.`,
        })
        return
      }
    }

    setSaving(true)
    try {
      await apiClient.patch('/admin/config/sos_hotline_numbers', {
        value: entries.map((e) => ({ name: recortar(e.name), number: recortar(e.number) })),
      })
      addToast({ type: 'success', message: 'Líneas de crisis actualizadas.' })
      onChanged()
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo actualizar las líneas de crisis.'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SectionCard
      index="03"
      title="Líneas de crisis"
      description="Los teléfonos que se le muestran al estudiante cuando se abre el panel de ayuda."
      info="Estos números son lo que un estudiante en crisis ve y marca. Compruébalos antes de guardar: un número equivocado aquí es peor que no tener ninguno, porque quien llama cree que va a encontrar ayuda."
    >
      <div className="flex flex-col gap-3">
        {/* La regla es de formato: el editor no puede saber si la línea
            existe. Por eso la ayuda lo dice, y cada campo de número la
            enlaza con `aria-describedby`. */}
        <p id="hot-regla" className="text-[12px] text-ink-500">
          Números sin espacios ni signos: 3 dígitos, o de 7 a 12. Esto solo revisa el formato; que
          la línea exista y sea la correcta, compruébalo en su fuente oficial antes de guardar.
        </p>
        {entries.length === 0 ? (
          <p className="text-[12px] italic text-ink-500 py-3">
            No hay líneas configuradas todavía.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {entries.map((entry, idx) => {
              const numberInvalid = entry.number.length > 0 && !esLineaMarcable(entry.number)
              return (
                <div
                  key={idx}
                  className="grid grid-cols-[1fr_180px_auto] gap-2 items-start border border-gray-200 rounded-md p-3 bg-white"
                >
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
                      htmlFor={`hot-name-${idx}`}
                    >
                      Nombre
                    </label>
                    <input
                      id={`hot-name-${idx}`}
                      type="text"
                      value={entry.name}
                      onChange={(e) => updateRow(idx, 'name', e.target.value)}
                      placeholder="Línea Vida Bogotá"
                      className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
                      htmlFor={`hot-num-${idx}`}
                    >
                      Número
                    </label>
                    <input
                      id={`hot-num-${idx}`}
                      type="text"
                      value={entry.number}
                      onChange={(e) => updateRow(idx, 'number', e.target.value)}
                      placeholder="106"
                      inputMode="numeric"
                      aria-invalid={numberInvalid}
                      aria-describedby={
                        numberInvalid ? `hot-num-error-${idx} hot-regla` : 'hot-regla'
                      }
                      className={[
                        'border rounded-md px-2.5 py-1.5 text-sm font-mono bg-white focus:outline-none focus:ring-2 focus:ring-primary/30',
                        numberInvalid
                          ? 'border-danger focus:border-danger'
                          : 'border-gray-300 focus:border-primary',
                      ].join(' ')}
                    />
                    {numberInvalid && (
                      <p id={`hot-num-error-${idx}`} className="text-[11px] text-danger-700">
                        Solo dígitos: 3, o de 7 a 12.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    className="self-end text-xs text-danger-700 hover:underline px-2 py-2"
                    aria-label={`Eliminar fila ${idx + 1}`}
                  >
                    Eliminar
                  </button>
                </div>
              )
            })}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-gray-100 mt-2">
          <button
            type="button"
            onClick={addRow}
            className="text-sm font-medium text-primary hover:underline"
          >
            + Agregar línea
          </button>
          <SaveButton onClick={save} loading={saving} disabled={!dirty} label="Guardar líneas" />
        </div>
      </div>
    </SectionCard>
  )
}

// ============================================================================
// Section 4 — API Gemini
// ============================================================================

interface LLMLastTest {
  at: string
  ok: boolean
  latency_ms: number
  // F4: `model` lets us detect drift between the model that was
  // actually tested and the currently active one (`info.model`). If
  // an admin edits `.env` and restarts between tests, the cached chip
  // would otherwise falsely imply the new model is validated.
  model?: string | null
  error: string | null
}

interface LLMInfo {
  provider: string
  base_url: string
  model: string
  api_key_masked: string
  api_key_configured: boolean
  timeout_ms: number
  last_test: LLMLastTest | null
}

/**
 * `GeminiSection` muestra un snapshot read-only de la configuración LLM
 * + un botón de prueba de conectividad. Todo se gestiona via `.env`
 * (API key, provider, modelo, base URL, timeout) — esto NO es por
 * decisión de UX sino por seguridad (las API keys son secretos y no
 * pertenecen a la BD operacional). El panel sirve para:
 *
 *   1. Verificar de un vistazo qué proveedor / modelo está activo.
 *   2. Saber si la API key está configurada (sin exponerla).
 *   3. Disparar una prueba de conexión y persistirla.
 *
 * El resultado de la última prueba se guarda en
 * `system_config.llm_last_test` para que sobreviva reloads.
 */
function GeminiSection({
  initialProvider,
  onChanged,
}: {
  initialProvider: LlmProviderKey
  onChanged: () => void
}) {
  const addToast = useToastStore((s) => s.addToast)
  const [info, setInfo] = useState<LLMInfo | null>(null)
  const [loadingInfo, setLoadingInfo] = useState(true)
  // F2: track load error separately so the render gate can distinguish
  // "still loading" from "fetch failed and we have no data". Without
  // this, a failed mount fell to the skeleton forever — the section
  // looked stuck even though the request had finished with an error.
  const [loadError, setLoadError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  // Switch admin LLM (2026-05-25). El valor activo se materializa
  // localmente para feedback inmediato del toggle; el parent refresca
  // el configMap completo via onChanged() tras un PATCH exitoso para
  // que la próxima vez que se monte el componente, el initialProvider
  // sea el correcto.
  const [provider, setProvider] = useState<LlmProviderKey>(initialProvider)
  const [savingProvider, setSavingProvider] = useState(false)
  useEffect(() => {
    setProvider(initialProvider)
  }, [initialProvider])

  const loadInfo = useCallback(async () => {
    setLoadingInfo(true)
    setLoadError(null)
    try {
      const res = await apiClient.get<LLMInfo>('/admin/llm-info')
      setInfo(res.data ?? null)
    } catch (err) {
      const msg = formatApiError(err, 'No se pudo cargar la configuración LLM.')
      setLoadError(msg)
      addToast({ type: 'error', message: msg })
    } finally {
      setLoadingInfo(false)
    }
  }, [addToast])

  useEffect(() => {
    loadInfo()
  }, [loadInfo])

  async function patchProvider(next: LlmProviderKey) {
    if (next === provider || savingProvider) return
    // Confirmación explícita al cambiar a Gemini: el adapter consume
    // GEMINI_API_KEY (API de pago) y los mensajes salen a Google.
    if (next === 'gemini') {
      const ok = window.confirm(
        'Cambiar a Gemini envía los mensajes a la API de Google ' +
          '(de pago, requiere GEMINI_API_KEY configurada). ¿Continuar?',
      )
      if (!ok) return
    }
    setSavingProvider(true)
    const prev = provider
    setProvider(next) // optimistic
    try {
      await apiClient.patch('/admin/config/llm_provider_active', { value: next })
      addToast({
        type: 'success',
        message:
          next === 'mabel_gemma4'
            ? 'Proveedor activo: Mabel-Gemma4 (Modal). Aplica al próximo mensaje.'
            : 'Proveedor activo: Gemini. Aplica al próximo mensaje.',
      })
      onChanged()
      await loadInfo() // refresca tile "Modelo" / "Endpoint" del nuevo provider
    } catch (err) {
      setProvider(prev) // rollback
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo cambiar el proveedor activo.'),
      })
    } finally {
      setSavingProvider(false)
    }
  }

  async function runTest() {
    setTesting(true)
    try {
      const res = await apiClient.post<GeminiTestResult>('/admin/config/gemini/test')
      const data = res.data
      if (data?.ok) {
        addToast({
          type: 'success',
          message: `Conexión OK (${data.latency_ms} ms).`,
        })
      } else {
        addToast({
          type: 'error',
          message: data?.error
            ? `El proveedor no respondió correctamente: ${data.error}`
            : 'El proveedor no respondió correctamente.',
        })
      }
      // F8: hydrate the chip optimistically from the POST response so
      // we don't need a second GET /admin/llm-info to refresh it.
      // Use the functional `setInfo(prev => ...)` form so a concurrent
      // `loadInfo()` (Reintentar, focus, future updaters) doesn't get
      // overwritten by a stale closure-captured `info` snapshot. If
      // the response brings `last_test` we merge it into whatever
      // current `info` is; otherwise we fall back to re-fetching.
      if (data?.last_test) {
        setInfo((prev) => (prev ? { ...prev, last_test: data.last_test ?? null } : prev))
      } else {
        await loadInfo()
      }
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'Error al probar la conexión LLM.'),
      })
    } finally {
      setTesting(false)
    }
  }

  return (
    <SectionCard
      index="04"
      title="Modelo de lenguaje"
      description="Qué modelo responde hoy y con qué ajustes. Solo lectura: para cambiar algo hay que editar la configuración del servidor y reiniciarlo."
      info="El modelo que escribe las respuestas de Mabel. Se muestra aquí para poder comprobarlo, pero no se cambia desde el panel a propósito: un cambio en caliente dejaría conversaciones a medias respondidas por dos modelos distintos."
    >
      {loadingInfo ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="animate-pulse h-16 rounded-md bg-gray-100" />
          ))}
        </div>
      ) : !info ? (
        // F2: fetch finished but no data. The previous skeleton-forever
        // behavior misled the admin into thinking it was still loading.
        // Now we show a clear error block with a manual retry — the
        // section visibly fails instead of pretending to work.
        <div className="border border-danger/40 bg-danger/5 rounded-md p-4 flex flex-col gap-3">
          <div className="flex items-start gap-2">
            <span className="text-danger-700 font-bold leading-none mt-0.5" aria-hidden="true">
              ⚠
            </span>
            <div className="flex-1">
              <p className="text-sm font-semibold text-danger-700">
                No se pudo cargar la configuración LLM.
              </p>
              {loadError && (
                <p className="text-[12px] text-text-primary/70 mt-1 break-words">{loadError}</p>
              )}
              <p className="text-[12px] text-text-primary/60 mt-1">
                Verifica que el backend esté en línea y vuelve a intentarlo.
              </p>
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={loadInfo}
              className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold border border-danger/40 text-danger-700 bg-white hover:bg-danger/10 transition-colors"
            >
              Reintentar
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Switch admin: alterna proveedor activo en caliente, sin
              redeploy. PATCH /admin/config/llm_provider_active con
              cache TTL 30s invalidado al instante. El system prompt se
              mantiene unificado al fine-tune de Mabel-Gemma4 (decisión
              2026-05-25). */}
          <div className="mb-5 border border-gray-200 rounded-md p-4 bg-gray-50/60">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="min-w-0 max-w-md">
                <p className="text-sm font-semibold text-text-primary">
                  Proveedor activo en caliente
                </p>
                <p className="text-[12px] text-text-primary/70 mt-1">
                  Alterna el modelo que responde el chat. El cambio aplica al próximo mensaje (las
                  sesiones en curso continúan con el nuevo modelo desde el siguiente turno).
                </p>
                {/* CR-B10 (review 2026-05-26): nota informativa para el
                    admin sobre la coherencia BD ↔ env. El toggle aquí
                    solo cambia la flag en system_config; el endpoint
                    HTTP del provider sigue siendo `LLM_BASE_URL` (env
                    Railway). Si LLM_BASE_URL apunta a Gemini pero la
                    flag dice mabel_gemma4, el chat seguirá pegando a
                    Gemini aunque el chip diga "Mabel-Gemma4". */}
                <p className="text-[11.5px] text-warning-700 mt-2 flex items-start gap-1">
                  <span aria-hidden="true">⚠</span>
                  <span>
                    El switch a <strong>Mabel-Gemma4</strong> requiere que la variable de entorno{' '}
                    <code>LLM_BASE_URL</code> en Railway apunte al endpoint de Modal. Si está mal
                    configurada, el chat sigue usando el endpoint físico del env aunque la flag diga
                    otra cosa.
                  </span>
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Proveedor LLM activo"
                className="inline-flex rounded-md border border-gray-300 bg-white overflow-hidden shrink-0"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={provider === 'mabel_gemma4'}
                  disabled={savingProvider}
                  onClick={() => patchProvider('mabel_gemma4')}
                  className={[
                    'px-4 py-2 text-sm font-medium transition-colors',
                    provider === 'mabel_gemma4'
                      ? 'bg-primary text-white'
                      : 'text-text-primary hover:bg-gray-100',
                    savingProvider ? 'opacity-60 cursor-wait' : '',
                  ].join(' ')}
                >
                  Mabel-Gemma4
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={provider === 'gemini'}
                  disabled={savingProvider}
                  onClick={() => patchProvider('gemini')}
                  className={[
                    'px-4 py-2 text-sm font-medium transition-colors border-l border-gray-300',
                    provider === 'gemini'
                      ? 'bg-primary text-white'
                      : 'text-text-primary hover:bg-gray-100',
                    savingProvider ? 'opacity-60 cursor-wait' : '',
                  ].join(' ')}
                >
                  Gemini
                </button>
              </div>
            </div>
          </div>

          {/* Configuration grid — 5 cards in 2 columns */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <InfoTile label="Proveedor activo" value={info.provider} envHint=".env LLM_PROVIDER" />
            <InfoTile label="Modelo" value={info.model} envHint=".env LLM_MODEL" />
            <InfoTile label="Endpoint" value={info.base_url} envHint=".env LLM_BASE_URL" wrap />
            <InfoTile
              label="API Key"
              value={info.api_key_masked}
              envHint=".env LLM_API_KEY / GEMINI_API_KEY"
              accent={info.api_key_configured ? 'success' : 'danger'}
            />
            <InfoTile
              label="Timeout"
              value={`${info.timeout_ms.toLocaleString('es-CO')} ms`}
              envHint=".env LLM_TIMEOUT_MS"
            />
            {/* 6th tile balances the 2-col grid */}
            <div className="md:flex hidden" aria-hidden />
          </div>

          {/* Last test + action bar */}
          <div className="mt-5 border-t border-gray-100 pt-4 flex flex-col gap-2">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                {info.last_test ? (
                  <span
                    className={[
                      'inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-[12px] font-medium border',
                      info.last_test.ok
                        ? 'bg-success/10 text-success-700 border-success/30'
                        : 'bg-danger/10 text-danger-700 border-danger/30',
                    ].join(' ')}
                    title={`Última prueba: ${info.last_test.at}`}
                  >
                    <span
                      className={[
                        'w-2 h-2 rounded-full',
                        info.last_test.ok ? 'bg-success' : 'bg-danger',
                      ].join(' ')}
                      aria-hidden="true"
                    />
                    {info.last_test.ok ? 'Última prueba: OK' : 'Última prueba: error'}
                    <span className="font-mono text-text-primary/70">
                      {info.last_test.latency_ms.toLocaleString('es-CO')} ms
                    </span>
                    <span className="text-ink-500">· {formatRelativeTime(info.last_test.at)}</span>
                    {!info.last_test.ok && info.last_test.error && (
                      <span className="text-danger-700 max-w-[200px] truncate">
                        · {info.last_test.error}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-[12px] text-ink-500 italic">
                    Sin pruebas previas. Ejecuta una para registrar el estado.
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={runTest}
                disabled={testing}
                // Outline / secondary styling: this is a diagnostic
                // action (non-destructive, easily repeatable). Solid
                // red was visually overloaded with destructive CTAs
                // elsewhere in the panel ("Eliminar borrador",
                // "Deshabilitar seleccionados"). Outline neutral makes
                // the affordance clearly "safe to click".
                className="inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold border border-text-primary/30 text-text-primary bg-white hover:bg-gray-50 disabled:opacity-60 transition-colors"
              >
                {testing ? 'Probando…' : 'Probar conexión'}
              </button>
            </div>
            {/* F4: drift warning — surfaces the stale-chip-after-.env-swap
                case. If the last persisted test was run against a different
                model than the one currently active, the "OK" badge is
                misleading; we render a warning banner pushing the admin
                to re-test. The comparison uses `==` (loose) for null/
                undefined symmetry between legacy and modern payloads. */}
            {info.last_test?.model && info.last_test.model !== info.model && (
              <div className="flex items-start gap-2 px-3 py-2 rounded-md border border-warning/40 bg-warning/10 text-[12px] text-text-primary/80">
                <span className="text-warning font-bold leading-none mt-0.5" aria-hidden="true">
                  ⚠
                </span>
                <span>
                  La última prueba fue contra{' '}
                  <span className="font-mono text-text-primary">{info.last_test.model}</span>, no
                  contra el modelo activo{' '}
                  <span className="font-mono text-text-primary">{info.model}</span>. Vuelve a probar
                  para confirmar que el modelo actual responde.
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </SectionCard>
  )
}

function InfoTile({
  label,
  value,
  envHint,
  accent,
  wrap,
}: {
  label: string
  value: string
  envHint: string
  accent?: 'success' | 'danger'
  wrap?: boolean
}) {
  const valueColor =
    accent === 'success'
      ? 'var(--success-700)'
      : accent === 'danger'
        ? 'var(--danger-700)'
        : 'var(--ink-900)'
  return (
    <div className="border border-gray-200 rounded-md p-3 bg-gray-50/40">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-500">{label}</p>
      <p
        className="font-mono text-sm mt-1"
        style={{
          color: valueColor,
          wordBreak: wrap ? 'break-all' : 'normal',
        }}
      >
        {value}
      </p>
      <p className="text-[11px] text-ink-500 mt-1">{envHint}</p>
    </div>
  )
}

function formatRelativeTime(iso: string): string {
  try {
    const then = new Date(iso).getTime()
    const now = Date.now()
    // F6: floor at 0 so a client clock running ahead of the server
    // doesn't render "hace -70 s" / "hace -2 min". Negative deltas
    // collapse to "hace instantes" which is honest for our case.
    const diffMs = Math.max(0, now - then)
    if (Number.isNaN(diffMs)) return ''
    const sec = Math.floor(diffMs / 1000)
    if (sec < 5) return 'hace instantes'
    if (sec < 60) return `hace ${sec} s`
    const min = Math.floor(sec / 60)
    if (min < 60) return `hace ${min} min`
    const hr = Math.floor(min / 60)
    if (hr < 24) return `hace ${hr} h`
    const days = Math.floor(hr / 24)
    return `hace ${days} d`
  } catch {
    return ''
  }
}

// ============================================================================
// Section 5 — Estado del sistema
// ============================================================================

interface ServiceCheck {
  label: string
  status: 'ok' | 'fail' | 'warn' | 'na'
  value: string
  detail?: string | null
}

interface ServicesHealth {
  checked_at: string
  services: ServiceCheck[]
}

/**
 * `SystemStatusSection` lee `/admin/services-health` que el backend
 * acaba de exponer y muestra el estado REAL de cada dependencia. La
 * versión anterior hardcodeaba "Configurado" para TTS / ASR aunque
 * el binario o el modelo no estuviera presente — ahora cada fila
 * refleja la realidad del proceso.
 *
 * Además mostramos:
 *   - Versión de la app: el hash corto del commit (`VITE_APP_VERSION`, ver
 *     `utils/versionDeLaApp.ts`).
 *   - Service Worker (PWA) — chequeo client-side (no requiere endpoint).
 *   - Timestamp del último chequeo + "hace X" relativo para que el
 *     admin sepa qué tan fresco es el dato.
 */
function SystemStatusSection() {
  const [data, setData] = useState<ServicesHealth | null>(null)
  const [loading, setLoading] = useState(true)
  // F5: track fetch error separately. Without this, a failed
  // /services-health request silently degraded the table to the two
  // frontend-only rows (version + SW) with no indication that the
  // backend probes (DB, LLM, voz, uptime) had not loaded.
  // For a status page in a mental-health product, "looks fine" when
  // the backend is unreachable is a dangerous lie.
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [swActive, setSwActive] = useState<boolean>(false)
  const addToast = useToastStore((s) => s.addToast)

  const appVersion = useMemo(
    () => versionDeLaApp(import.meta.env.VITE_APP_VERSION as string | undefined),
    [],
  )

  const fetchHealth = useCallback(async () => {
    setLoading(true)
    setFetchError(null)
    try {
      const res = await apiClient.get<ServicesHealth>('/admin/services-health')
      setData(res.data ?? null)
    } catch (err) {
      const msg = formatApiError(err, 'No se pudo cargar el estado del sistema.')
      setFetchError(msg)
      addToast({ type: 'error', message: msg })
    } finally {
      setLoading(false)
    }
  }, [addToast])

  useEffect(() => {
    fetchHealth()
  }, [fetchHealth])

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      setSwActive(Boolean(navigator.serviceWorker.controller))
    }
  }, [])

  function StatusDot({ state }: { state: 'ok' | 'fail' | 'warn' | 'loading' | 'na' }) {
    const cls =
      state === 'ok'
        ? 'bg-success'
        : state === 'fail'
          ? 'bg-danger'
          : state === 'warn'
            ? 'bg-warning'
            : state === 'loading'
              ? 'bg-gray-300 animate-pulse'
              : 'bg-gray-300'
    return <span className={`w-2 h-2 rounded-full ${cls}`} aria-hidden="true" />
  }

  // Rows: backend-checked rows + frontend-only ones (version, SW).
  // Order matters for UX: most-critical (DB/LLM) first, informational
  // (uptime, version) at the bottom.
  const backendRows = data?.services ?? []
  const frontendRows: ServiceCheck[] = [
    {
      label: 'Versión de la app',
      status: 'na',
      value: appVersion,
      detail: 'Hash del commit, puesto al compilar (VITE_APP_VERSION)',
    },
    {
      label: 'Service Worker (PWA)',
      status: swActive ? 'ok' : 'na',
      value: swActive ? 'Activo' : 'No detectado',
      detail: swActive
        ? 'El navegador tiene el SW registrado y controlando esta pestaña.'
        : 'Normal en desarrollo. En producción la PWA debe estar instalada.',
    },
  ]
  const allRows = [...backendRows, ...frontendRows]

  return (
    <SectionCard
      index="05"
      title="Estado del sistema"
      description="Si los servicios responden ahora mismo, y qué versión está publicada."
      info="Una comprobación en vivo de que las piezas responden. Si algo aparece caído, los estudiantes lo están notando en este momento."
    >
      {loading && !data ? (
        <div className="flex flex-col gap-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="animate-pulse h-12 rounded bg-gray-100" />
          ))}
        </div>
      ) : (
        <>
          {/* F5: banner rojo arriba de la tabla cuando el fetch falla.
              CRÍTICO: el guard NO depende de `!data` — un retry fallido
              después de un fetch exitoso previo dejaría `data` poblado
              con un snapshot stale (DB/LLM potencialmente caídos
              pero mostrando "OK") sin ningún indicador visible. El
              banner debe verse SIEMPRE que el último fetch haya fallado,
              y la copia se ajusta para distinguir "no se cargó nada"
              de "los datos visibles pueden estar desactualizados". */}
          {fetchError && (
            <div className="mb-3 border border-danger/40 bg-danger/5 rounded-md p-3 flex items-start gap-2">
              <span className="text-danger-700 font-bold leading-none mt-0.5" aria-hidden="true">
                ⚠
              </span>
              <div className="flex-1">
                <p className="text-sm font-semibold text-danger-700">
                  {data
                    ? 'El último intento de comprobación falló — los datos visibles pueden estar desactualizados.'
                    : 'No se pudo cargar el estado de servicios del backend.'}
                </p>
                <p className="text-[12px] text-text-primary/70 mt-1 break-words">{fetchError}</p>
                <p className="text-[12px] text-text-primary/60 mt-1">
                  {data
                    ? 'Las filas debajo son el último snapshot exitoso. Pulsa "Volver a comprobar" para reintentar.'
                    : 'Pulsa "Volver a comprobar" abajo para reintentar. Las filas visibles son solo del cliente y no reflejan el estado real del backend.'}
                </p>
              </div>
            </div>
          )}
          <div className="border border-gray-200 rounded-md overflow-hidden">
            <table className="w-full text-sm">
              <tbody>
                {allRows.map((row, i) => (
                  <tr
                    key={row.label}
                    className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}
                    title={row.detail ?? undefined}
                  >
                    <td className="px-4 py-3 text-text-primary/70 w-[260px] align-top">
                      {row.label}
                    </td>
                    <td className="px-4 py-3 text-text-primary font-medium align-top">
                      <div className="flex items-start gap-2">
                        <span className="mt-1.5 shrink-0">
                          <StatusDot state={row.status} />
                        </span>
                        <div className="flex flex-col gap-0.5">
                          <span>{row.value}</span>
                          {row.detail && (
                            <span className="text-[11px] text-ink-500 font-normal">
                              {row.detail}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="mt-3 flex items-center justify-between flex-wrap gap-2">
        <span className="text-[11px] text-ink-500">
          {data ? `Último chequeo: ${formatRelativeTime(data.checked_at)}` : 'Sin datos aún.'}
        </span>
        <button
          type="button"
          onClick={fetchHealth}
          disabled={loading}
          className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold border border-text-primary/30 text-text-primary bg-white hover:bg-gray-50 disabled:opacity-60 transition-colors"
        >
          {loading ? 'Comprobando…' : 'Volver a comprobar'}
        </button>
      </div>
    </SectionCard>
  )
}

// ============================================================================
// Page
// ============================================================================

export default function Config() {
  const addToast = useToastStore((s) => s.addToast)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [configMap, setConfigMap] = useState<Record<string, SystemConfigItem>>({})

  const loadConfig = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await apiClient.get<{ items: SystemConfigItem[] } | SystemConfigItem[]>(
        '/admin/config',
      )
      const items = Array.isArray(res.data) ? res.data : (res.data?.items ?? [])
      setConfigMap(indexByKey(items))
    } catch (err: unknown) {
      const msg = formatApiError(err, 'No se pudo cargar la configuración del sistema.')
      setErrorMsg(msg)
      addToast({ type: 'error', message: msg })
    } finally {
      setLoading(false)
    }
  }, [addToast])

  useEffect(() => {
    loadConfig()
  }, [loadConfig])

  const initialKeywords = asKeywordArray(configMap['safety_keywords']?.value)
  const initialThreshold = asThreshold(configMap['sos_severity_threshold']?.value)
  const initialEnabled = asGuardrailsEnabled(configMap['guardrails_enabled']?.value)
  const initialStudyLock = asBool(configMap['study_lock_enabled']?.value)
  const initialHotlines = asHotlineArray(configMap['sos_hotline_numbers']?.value)
  const initialProvider = asLlmProvider(configMap['llm_provider_active']?.value)

  return (
    <div
      className="fade-in"
      style={{
        padding: 32,
        maxWidth: 1200,
        margin: '0 auto',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Header */}
      <header style={{ marginBottom: 24 }}>
        <p
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.18em',
            color: 'var(--mabel-700)',
            opacity: 0.85,
            margin: 0,
          }}
        >
          Operación
        </p>
        <h1
          style={{
            fontSize: 28,
            fontWeight: 800,
            color: 'var(--ink-900)',
            marginTop: 6,
            marginBottom: 0,
            letterSpacing: '-0.02em',
            lineHeight: 1.15,
          }}
        >
          Configuración del sistema
        </h1>
        <p
          style={{
            fontSize: 13.5,
            color: 'var(--ink-500)',
            marginTop: 6,
            marginBottom: 0,
          }}
        >
          Parámetros operativos, guardrails, líneas de crisis y diagnóstico técnico.
        </p>
      </header>

      {/* Error */}
      {errorMsg && (
        <div
          role="alert"
          style={{
            marginBottom: 16,
            border: '1px solid var(--danger-200)',
            background: 'var(--danger-50)',
            borderRadius: 'var(--r-lg)',
            padding: '12px 16px',
            fontSize: 13,
            color: 'var(--danger-700)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={loadConfig}
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--danger-700)',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {loading ? (
        <div className="flex flex-col gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="bg-white border border-gray-200 rounded-lg h-32 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ConsentSection />
          <GuardrailsSection
            initialKeywords={initialKeywords}
            initialThreshold={initialThreshold}
            initialEnabled={initialEnabled}
            enabledUpdatedAt={configMap['guardrails_enabled']?.updated_at ?? null}
            initialStudyLock={initialStudyLock}
            onChanged={loadConfig}
          />
          <HotlinesSection initial={initialHotlines} onChanged={loadConfig} />
          <GeminiSection initialProvider={initialProvider} onChanged={loadConfig} />
          <SystemStatusSection />
        </div>
      )}
    </div>
  )
}
