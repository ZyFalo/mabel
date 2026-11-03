import { useCallback, useEffect, useState } from 'react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { formatApiError } from '../../utils/apiError'
import BannerDeError from '../../components/admin/BannerDeError'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import SeccionDelModelo from '../../components/admin/SeccionDelModelo'
import SectionCard from '../../components/admin/config/SectionCard'
import ConsentSection from '../../components/admin/config/ConsentSection'
import GuardrailsSection from '../../components/admin/config/GuardrailsSection'
import HotlinesSection from '../../components/admin/config/HotlinesSection'
import SystemStatusSection from '../../components/admin/config/SystemStatusSection'
import type { SystemConfigItem } from '../../components/admin/config/tipos'
import {
  asBool,
  asGuardrailsEnabled,
  asHotlineArray,
  asKeywordArray,
  asThreshold,
  indexByKey,
} from '../../components/admin/config/lectores'

/** Las cinco secciones, en el orden de la página: el índice de arriba. */
const SECCIONES = [
  { id: 'seccion-consentimiento', titulo: 'Consentimiento informado' },
  { id: 'seccion-deteccion', titulo: 'Detección de riesgo' },
  { id: 'seccion-lineas', titulo: 'Líneas de crisis' },
  { id: 'seccion-modelo', titulo: 'Modelo de lenguaje' },
  { id: 'seccion-estado', titulo: 'Estado del sistema' },
] as const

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

  return (
    // El contenedor común (DEF-11): con su propio ancho de 1200 px, el título
    // caía en otro sitio que el de las demás páginas.
    <PaginaDelPanel>
      <CabeceraDePagina
        antetitulo="Operación"
        titulo="Configuración del sistema"
        descripcion="Parámetros operativos, guardrails, líneas de crisis y diagnóstico técnico."
      />

      {/* El índice de las cinco secciones: la página mide 3 400 px y, para
          llegar a las líneas de crisis, había que bajar por el consentimiento
          y la detección de riesgo. */}
      <nav aria-label="Secciones de la configuración">
        <ul className="indice-de-secciones">
          {SECCIONES.map((seccion) => (
            <li key={seccion.id}>
              <a href={`#${seccion.id}`}>{seccion.titulo}</a>
            </li>
          ))}
        </ul>
      </nav>

      {/* El aviso común (⑬): era una copia con su «Reintentar» a secas. */}
      {errorMsg && (
        <BannerDeError
          mensaje={errorMsg}
          onReintentar={loadConfig}
          queSeReintenta="la configuración"
        />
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
          <SectionCard
            id="seccion-modelo"
            index="04"
            title="Modelo de lenguaje"
            description="Los motores que la plataforma tiene declarados y cuál responde. Aquí se elige; cada motor se declara en el código."
            info="Cada motor es una ficha en el código del servidor, con su dirección, su modelo, su prompt y sus topes. El panel las enseña y deja elegir cuál responde, desde el próximo mensaje de cada conversación. Para añadir otro motor, la guía «Cómo conectar otro modelo» (docs/COMO_CONECTAR_OTRO_MODELO.md)."
          >
            <SeccionDelModelo />
          </SectionCard>
          <SystemStatusSection />
        </div>
      )}
    </PaginaDelPanel>
  )
}
