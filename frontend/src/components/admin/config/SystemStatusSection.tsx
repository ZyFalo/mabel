import { useCallback, useEffect, useMemo, useState } from 'react'
import apiClient from '../../../api/client'
import { useToastStore } from '../../../stores/toastStore'
import { formatApiError } from '../../../utils/apiError'
import { versionDeLaApp } from '../../../utils/versionDeLaApp'
import { haceCuanto } from '../../../utils/formatoDeFechas'
import SectionCard from './SectionCard'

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
 *   - Versión de la app: la publicada (`package.json`) y el hash corto del
 *     commit (`VITE_APP_VERSION`), «1.0.0 · d0beb8f» (decisión 26, ver
 *     `utils/versionDeLaApp.ts`).
 *   - Service Worker (PWA) — chequeo client-side (no requiere endpoint).
 *   - Timestamp del último chequeo + "hace X" relativo para que el
 *     admin sepa qué tan fresco es el dato.
 */
export default function SystemStatusSection() {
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
      detail: 'La versión publicada y el commit con el que se compiló',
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
      id="seccion-estado"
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
          {/* `tabla-de-estado` (panel.css): bajo 640 px cada fila apila su
              nombre y su valor. Con la columna del nombre fija en 260 px, a
              320 px el valor no cabía y el borde redondeado lo recortaba. */}
          <div className="border border-gray-200 rounded-md overflow-hidden">
            <table className="tabla-de-estado w-full text-sm">
              <tbody>
                {allRows.map((row, i) => (
                  <tr
                    key={row.label}
                    className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}
                    title={row.detail ?? undefined}
                  >
                    <td className="tabla-de-estado__nombre px-4 py-3 text-text-primary/70 align-top">
                      {row.label}
                    </td>
                    <td className="px-4 py-3 text-text-primary font-medium align-top">
                      <div className="flex items-start gap-2">
                        <span className="mt-1.5 shrink-0">
                          <StatusDot state={row.status} />
                        </span>
                        <div className="flex flex-col gap-0.5 min-w-0 break-words">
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
          {data ? `Último chequeo: ${haceCuanto(data.checked_at)}` : 'Sin datos aún.'}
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
