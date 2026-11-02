/**
 * useLlmPrewarm — Health check al provider LLM en cada mount.
 *
 * Nació para Mabel-Gemma4 en Modal.com con scale-to-zero (5 min idle →
 * worker apagado), donde el primer request tras un apagón paga el
 * arranque en frío. Durante unos meses producción corrió Gemini, sin
 * arranque en frío; desde el 2026-09-21 vuelve a servir Mabel-Gemma4 en
 * Modal: en la medición controlada del 2026-09-26, cinco arranques en frío
 * tardaron de 139 a 201 s hasta la primera palabra. El estado
 * que devuelve este gancho ya no solo pinta el chip: elige el perfil de
 * la espera (caliente o de arranque en frío) en `useEsperaDelModelo`, y
 * `recheck()` lo refresca al cruzar el corte anómalo. Las cifras vivas
 * están en `constants/llmWait.ts`.
 *
 * Esto pega `GET /api/v1/llm/health` cuando el usuario abre el chat, el
 * modo voz o el home: si el worker está dormido, el ping empieza a
 * despertarlo en paralelo a que el usuario lee la pantalla, así cuando
 * escribe su primer mensaje el worker ya está warm.
 *
 * Devuelve el estado para que la UI pueda mostrar "Mabel está
 * despertando..." si está cold.
 *
 * SEMÁNTICA DE ESTADOS (audit 2026-05-24):
 *   warm     → backend devolvió status:'warm' (Modal respondió 200)
 *   cold     → backend devolvió status:'cold' (Modal respondió 503 Loading)
 *   down     → backend devolvió status:'down' (Modal o intermedio caído)
 *   unknown  → algo falló localmente (404 endpoint, sin token, network)
 *
 * COMPORTAMIENTO DE POLLING (audit 2026-05-24):
 *   - Solo polled SI la pestaña está visible (document.visibilityState).
 *     Sin esto los tabs idle pingean 24/7 y Modal scale-to-zero nunca
 *     dispara → factura explota en el piloto. Al volver a visible se
 *     dispara un check inmediato.
 *   - `checking` flag SOLO toggle true en el primer check (mount) y
 *     en recheck() manuales — no en cada poll automático. Sin esto
 *     consumers que rendereen spinner basado en `checking` flickean
 *     cada 30s sin razón.
 */
import { useCallback, useEffect, useState } from 'react'
import { AxiosError } from 'axios'
import apiClient from '../api/client'

export type LlmStatus = 'unknown' | 'warm' | 'cold' | 'down'
/**
 * El nombre del motor LLM activo, tal como lo declara su ficha en el servidor
 * (`provider_label` de `/llm/health`, solo para el administrador). `null` cuando
 * aún no se ha completado el primer check o el backend no lo reportó: al
 * estudiante no se le manda nunca. El cliente no conoce ningún motor (cambio
 * `motores-declarados`, 2026-10-17).
 */
export type LlmProvider = string | null

interface UseLlmPrewarmReturn {
  status: LlmStatus
  /** Motor activo según el backend. Null hasta el primer check exitoso. */
  provider: LlmProvider
  /** True SOLO mientras el primer check (o un recheck()) está en vuelo.
   *  No flickea durante el polling automático. */
  checking: boolean
  /** Vuelve a chequear (útil tras un retry o cambio de foco). */
  recheck: () => void
}

interface UseLlmPrewarmOptions {
  /** Polling silencioso cada `pollIntervalMs` después del primer check.
   *  Solo polled cuando el tab está visible. Si se omite, solo un check
   *  al mount. */
  pollIntervalMs?: number
}

export default function useLlmPrewarm(options: UseLlmPrewarmOptions = {}): UseLlmPrewarmReturn {
  const [status, setStatus] = useState<LlmStatus>('unknown')
  const [provider, setProvider] = useState<LlmProvider>(null)
  const [checking, setChecking] = useState(false)
  const [tick, setTick] = useState(0)
  const { pollIntervalMs } = options

  useEffect(() => {
    const token = localStorage.getItem('mabel_token')
    if (!token) return

    let cancelled = false
    let intervalId: number | undefined
    let firstCheckDone = false

    async function checkOnce(opts: { silent?: boolean } = {}) {
      // Silent = no togglear `checking`. Usado por el polling para no
      // hacer flickear el flag y romper consumers que lo lean como
      // "está cargando ahora mismo".
      const silent = opts.silent ?? false
      if (!silent) setChecking(true)
      try {
        const res = await apiClient.get('/llm/health', { timeout: 20000 })
        if (cancelled) return
        const s = (res.data?.status as LlmStatus) || 'unknown'
        setStatus(s === 'warm' || s === 'cold' || s === 'down' ? s : 'unknown')
        // Desde el 2026-10-17 el backend manda, al administrador, el nombre que
        // declara la ficha del motor (`provider_label`). Si no llega, dejamos
        // null para que el chip no muestre sufijo.
        const nombre = res.data?.provider_label
        if (typeof nombre === 'string' && nombre.trim()) {
          setProvider(nombre)
        }
      } catch (err) {
        if (cancelled) return
        const axErr = err as AxiosError
        const code = axErr?.response?.status
        if (code === 401 || code === 403) {
          setStatus('unknown')
        } else if (code === 404 || code === 500 || code === 502 || code === 503) {
          setStatus('down')
        } else {
          setStatus('unknown')
        }
        // CR-B4 (review 2026-05-26): reset provider en error de red /
        // timeout. Sin esto, si el admin alterna provider mientras hay
        // un poll en vuelo que falla, el state previo persiste y el
        // chip puede mostrar contradicciones (ej. 'cold' + 'Motor
        // activo: Gemini' — Gemini no tiene cold start). Setear null
        // hace que el popover oculte el sufijo del motor hasta el
        // siguiente check exitoso, mejor que mostrar info stale.
        setProvider(null)
      } finally {
        if (!cancelled && !silent) setChecking(false)
      }
    }

    // Initial check — NO silent (consumer puede querer mostrar
    // spinner durante el primer health check).
    checkOnce().then(() => {
      firstCheckDone = true
    })

    function startInterval() {
      if (intervalId !== undefined) return
      if (!pollIntervalMs || pollIntervalMs <= 0) return
      intervalId = window.setInterval(() => {
        // Solo poll si el tab está visible Y el primer check ya completó.
        // Sin la guard de visibilidad, tabs en background siguen
        // pingueando — Modal scale-to-zero defeat + factura explota.
        if (document.visibilityState !== 'visible') return
        if (!firstCheckDone) return
        checkOnce({ silent: true })
      }, pollIntervalMs)
    }

    function stopInterval() {
      if (intervalId !== undefined) {
        window.clearInterval(intervalId)
        intervalId = undefined
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        // Al volver, dispara un check inmediato (silent — el chip se
        // actualiza sin flickear el spinner) y reanuda el intervalo.
        if (firstCheckDone) checkOnce({ silent: true })
        startInterval()
      } else {
        stopInterval()
      }
    }

    if (pollIntervalMs && pollIntervalMs > 0) {
      startInterval()
      document.addEventListener('visibilitychange', onVisibilityChange)
    }

    return () => {
      cancelled = true
      stopInterval()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [tick, pollIntervalMs])

  // Con identidad estable: quien la mete en las dependencias de un efecto
  // (el seguimiento del Resumen, `useEsperaDelModelo`) no lo relanza en cada
  // pintado.
  const recheck = useCallback(() => setTick((t) => t + 1), [])

  return { status, provider, checking, recheck }
}
