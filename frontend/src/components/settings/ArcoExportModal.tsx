import { useEffect, useId, useRef, useState } from 'react'
import { X, Download } from 'lucide-react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import Scrollable from '../ui/Scrollable'
import Cargando from '../ui/Cargando'
import { ROLE_LABEL } from '../../constants/roles'
import { nombreDelAlcance } from '../../constants/alcanceDelConsentimiento'

interface ArcoExportModalProps {
  open: boolean
  onClose: () => void
}

interface ExportData {
  account: Record<string, unknown>
  consent: Record<string, unknown> | null
  preferences: Record<string, unknown> | null
  usage_stats: { total_sessions: number; total_messages: number; total_reports: number }
}

/**
 * Lo que se pinta de cada dato: para quien lo lee, no para quien lo procesa.
 *
 * Es lo que lee un estudiante que ejerce su derecho de acceso (Ley 1581), y
 * hasta el 2026-10-17 enseñaba las claves internas (`display_name`,
 * `uso_mejora_anon`), fechas ISO con microsegundos partidas a media cifra,
 * `null` y el JSON de `accessibility` pegado (DEF-04). El archivo que se
 * descarga conserva las claves y los valores tal cual: es lo que sirve a quien
 * lo procese, y es exactamente lo que el servidor guarda.
 *
 * Un dato que el servidor añada y aquí no tenga nombre se pinta igual, con su
 * clave: el derecho de acceso no admite que algo guardado no se vea.
 */
interface Fila {
  etiqueta: string
  valor: string
}

const SIN_DATO = '—'

function siNo(v: unknown): string {
  return v === true ? 'Sí' : v === false ? 'No' : SIN_DATO
}

function texto(v: unknown): string {
  if (v === null || v === undefined || v === '') return SIN_DATO
  if (typeof v === 'boolean') return siNo(v)
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function fechaLarga(v: unknown): string {
  if (typeof v !== 'string' || !v) return SIN_DATO
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return SIN_DATO
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
}

const IDIOMA: Record<string, string> = { es: 'Español' }
const MODO: Record<string, string> = { chat: 'Chat', avatar: 'Modo voz' }

/** Las claves que no tienen nombre propio, con su valor, para no esconderlas. */
function resto(obj: Record<string, unknown>, conocidas: string[]): Fila[] {
  return Object.entries(obj)
    .filter(([k]) => !conocidas.includes(k))
    .map(([k, v]) => ({ etiqueta: k, valor: texto(v) }))
}

function filasDeCuenta(c: Record<string, unknown>): Fila[] {
  return [
    { etiqueta: 'Correo', valor: texto(c.email) },
    { etiqueta: 'Nombre', valor: texto(c.display_name) },
    { etiqueta: 'Rol', valor: ROLE_LABEL[String(c.role)] ?? texto(c.role) },
    { etiqueta: 'Cuenta creada', valor: fechaLarga(c.created_at) },
    ...resto(c, ['email', 'display_name', 'role', 'created_at']),
  ]
}

function filasDeConsentimiento(c: Record<string, unknown>): Fila[] {
  return [
    {
      etiqueta: 'Participación',
      valor: nombreDelAlcance(c.scope as string | null) ?? texto(c.scope),
    },
    { etiqueta: 'Aceptado el', valor: fechaLarga(c.accepted_at) },
    { etiqueta: 'Revocado el', valor: fechaLarga(c.revoked_at) },
    { etiqueta: 'Versión del consentimiento', valor: texto(c.version) },
    ...resto(c, ['scope', 'accepted_at', 'revoked_at', 'version']),
  ]
}

function filasDePreferencias(p: Record<string, unknown>): Fila[] {
  const voz = (p.accessibility ?? {}) as Record<string, unknown>
  const filas: Fila[] = [
    { etiqueta: 'Guardar historial', valor: siNo(p.save_history) },
    { etiqueta: 'Idioma', valor: IDIOMA[String(p.ui_language)] ?? texto(p.ui_language) },
    { etiqueta: 'Check-in al empezar', valor: siNo(p.checkin_enabled) },
    {
      etiqueta: 'Modo de conversación',
      valor: MODO[String(p.preferred_chat_mode)] ?? texto(p.preferred_chat_mode),
    },
    // Los tres interruptores de voz, con el valor que se aplica: si falta la
    // clave, el de siempre (la voz y el modo voz encendidos, la lectura
    // automática apagada), como los leen el chat y el modo voz.
    { etiqueta: 'Voz de Mabel', valor: siNo(voz.voice_enabled !== false) },
    { etiqueta: 'Modo voz', valor: siNo(voz.voice_mode_enabled !== false) },
    { etiqueta: 'Mabel lee sus respuestas en el chat', valor: siNo(voz.tts_enabled === true) },
    ...resto(voz, ['voice_enabled', 'voice_mode_enabled', 'tts_enabled']),
  ]
  // La voz no se elige desde la decisión 24 (femenina por defecto, sin
  // selector); solo se enseña si una cuenta guardó alguna antes.
  if (p.tts_voice) filas.push({ etiqueta: 'Voz elegida (ya no se usa)', valor: texto(p.tts_voice) })
  return [
    ...filas,
    ...resto(p, [
      'save_history',
      'ui_language',
      'checkin_enabled',
      'preferred_chat_mode',
      'accessibility',
      'tts_voice',
    ]),
  ]
}

function filasDeUso(u: Record<string, unknown>): Fila[] {
  return [
    { etiqueta: 'Conversaciones', valor: texto(u.total_sessions) },
    { etiqueta: 'Mensajes', valor: texto(u.total_messages) },
    { etiqueta: 'Reportes que hiciste', valor: texto(u.total_reports) },
    ...resto(u, ['total_sessions', 'total_messages', 'total_reports']),
  ]
}

export default function ArcoExportModal({ open, onClose }: ArcoExportModalProps) {
  // Diálogo de verdad: el foco entra, no se escapa con el tabulador y
  // vuelve a su sitio al cerrar. Declaraba una capa modal sin nada de
  // esto, así que con el teclado se recorría la página de detrás.
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()
  useDialogoModal(open, panelRef, onClose)

  const addToast = useToastStore((s) => s.addToast)
  const [data, setData] = useState<ExportData | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    apiClient
      .get('/users/me/export', { params: { format: 'json' } })
      .then((res) => setData(res.data))
      .catch(() => addToast({ type: 'error', message: 'Error al cargar datos' }))
      .finally(() => setLoading(false))
  }, [open, addToast])

  if (!open) return null

  function downloadJson() {
    if (!data) return
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'mabel-datos.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function downloadCsv() {
    try {
      const res = await apiClient.get('/users/me/export', {
        params: { format: 'csv' },
        responseType: 'blob',
      })
      const blob = new Blob([res.data], { type: 'text/csv' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'mabel-datos.csv'
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      addToast({ type: 'error', message: 'Error al descargar CSV' })
    }
  }

  function renderSection(title: string, filas: Fila[] | null) {
    if (!filas) return <p style={{ fontSize: 12, color: 'var(--ink-500)' }}>Sin datos</p>
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <p
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: 'var(--ink-500)',
            margin: 0,
          }}
        >
          {title}
        </p>
        <div
          style={{
            padding: 12,
            borderRadius: 10,
            background: 'var(--ink-50)',
            border: '1px solid var(--ink-100)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {filas.map(({ etiqueta, valor }) => (
            <div
              key={etiqueta}
              style={{
                display: 'flex',
                // Si el valor no cabe junto a su rótulo (el correo, en el
                // móvil), baja entero a la línea de debajo en vez de partirse.
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                columnGap: 12,
                fontSize: 13,
                lineHeight: 1.45,
              }}
            >
              <span style={{ color: 'var(--ink-500)' }}>{etiqueta}</span>
              {/* `anywhere` y no `break-all`: solo se parte lo que no cabe ni en
                  una línea entera, nunca una fecha a media cifra. */}
              <span
                style={{
                  color: 'var(--ink-900)',
                  textAlign: 'right',
                  marginLeft: 'auto',
                  overflowWrap: 'anywhere',
                }}
              >
                {valor}
              </span>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div
      className="fade-in"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        background: 'rgba(26,17,16,0.32)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div style={{ position: 'absolute', inset: 0 }} onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        className="scale-in dialogo-sin-anillo"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        style={{
          position: 'relative',
          background: '#fff',
          border: '1px solid var(--ink-200)',
          borderRadius: 18,
          boxShadow: 'var(--shadow-xl)',
          width: 'min(100%, 560px)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <button
          onClick={onClose}
          aria-label="Cerrar"
          style={{
            position: 'absolute',
            // Fuera del scroller: es cromo del diálogo, no contenido. Dentro
            // quedaba fijo sobre el texto que pasa por debajo al desplazar.
            zIndex: 1,
            top: 14,
            right: 14,
            width: 32,
            height: 32,
            borderRadius: 8,
            background: 'transparent',
            border: 'none',
            color: 'var(--ink-500)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <X size={16} />
        </button>
        <Scrollable style={{ padding: '24px 26px' }}>
          <h2
            id={tituloId}
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: 'var(--ink-900)',
              margin: '0 0 4px',
              textAlign: 'center',
              fontFamily: 'var(--font-sans)',
              letterSpacing: '-0.015em',
            }}
          >
            Mis datos personales
          </h2>
          <p
            style={{
              fontSize: 12,
              color: 'var(--ink-500)',
              textAlign: 'center',
              margin: '0 0 20px',
            }}
          >
            Ley 1581 de 2012 - Derecho de acceso a datos personales
          </p>

          {loading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 36 }}>
              <Cargando texto="Preparando tus datos…" tamano={28} />
            </div>
          ) : data ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 20 }}>
              {renderSection('Cuenta', filasDeCuenta(data.account))}
              {renderSection(
                'Consentimiento',
                data.consent ? filasDeConsentimiento(data.consent) : null,
              )}
              {renderSection(
                'Preferencias',
                data.preferences ? filasDePreferencias(data.preferences) : null,
              )}
              {renderSection(
                'Estadísticas de uso',
                filasDeUso(data.usage_stats as unknown as Record<string, unknown>),
              )}
            </div>
          ) : null}

          {/* Los dos botones van uno al lado del otro mientras caben (120 px cada
              uno); a 320 px no caben, y en vez de salirse por la derecha y
              desplazar el diálogo de lado, bajan a dos filas (matriz de la
              decisión 51). */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
            <button
              onClick={downloadJson}
              disabled={!data}
              style={{
                flex: '1 1 120px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '11px 18px',
                background: !data ? 'var(--ink-200)' : 'var(--mabel-600)',
                color: '#fff',
                border: 'none',
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: !data ? 'not-allowed' : 'pointer',
                opacity: !data ? 0.6 : 1,
                fontFamily: 'var(--font-sans)',
                boxShadow: !data ? 'none' : 'var(--shadow-sm)',
              }}
            >
              <Download size={14} />
              Descargar JSON
            </button>
            <button
              onClick={downloadCsv}
              disabled={!data}
              style={{
                flex: '1 1 120px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '11px 18px',
                background: !data ? 'var(--ink-200)' : 'var(--mabel-600)',
                color: '#fff',
                border: 'none',
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: !data ? 'not-allowed' : 'pointer',
                opacity: !data ? 0.6 : 1,
                fontFamily: 'var(--font-sans)',
                boxShadow: !data ? 'none' : 'var(--shadow-sm)',
              }}
            >
              <Download size={14} />
              Descargar CSV
            </button>
          </div>
          <button
            onClick={onClose}
            style={{
              width: '100%',
              padding: '11px',
              background: 'transparent',
              color: 'var(--ink-700)',
              border: '1px solid var(--ink-300)',
              borderRadius: 10,
              fontSize: 13.5,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            Cerrar
          </button>
        </Scrollable>
      </div>
    </div>
  )
}
