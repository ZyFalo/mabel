import { useCallback, useEffect, useState } from 'react'
import apiClient from '../../../api/client'
import { useToastStore } from '../../../stores/toastStore'
import { formatApiError } from '../../../utils/apiError'
import Scrollable from '../../ui/Scrollable'
import { fechaYHora } from '../../../utils/formatoDeFechas'
import SectionCard from './SectionCard'
import SaveButton from './SaveButton'
import type { ConsentVersion } from './tipos'

// Vive en `utils/formatoDeFechas` desde el 2026-10-17 (⑬): era una copia.
const formatDateTime = fechaYHora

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
          {/* Entra en el orden del tabulador y tiene nombre (CAL2-03): un
              texto más largo que la caja no se podía desplazar con el
              teclado, y quien no usa ratón no leía el final. */}
          <Scrollable
            className="p-3 text-sm font-mono leading-relaxed whitespace-pre-wrap text-text-primary/85"
            wrapperStyle={{ maxHeight: 280 }}
            keyboardScrollable
            ariaLabel={`Texto completo del consentimiento, versión ${version.version}`}
          >
            {version.body}
          </Scrollable>
        </div>
      )}
    </div>
  )
}

export default function ConsentSection() {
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
      id="seccion-consentimiento"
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
