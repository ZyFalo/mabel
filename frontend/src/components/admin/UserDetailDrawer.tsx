import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import apiClient from '../../api/client'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import { useToastStore } from '../../stores/toastStore'
import Scrollable from '../ui/Scrollable'
import BannerDeError from './BannerDeError'
import BulkActionModal from './BulkActionModal'
import ChangeEmailModal from './ChangeEmailModal'
import ChangeRoleModal from './ChangeRoleModal'
import Chip from './Chip'
import ChipDeRol from './ChipDeRol'
import MenuDeAcciones, { type OpcionDeMenu } from './MenuDeAcciones'
import { isStaffRole } from '../../constants/roles'
import DisableUserModal from './DisableUserModal'
import EnableUserModal from './EnableUserModal'
import { formatConsentScope, formatConsentStatus, hasNoConsent } from './consentLabels'
import { formatApiError } from '../../utils/apiError'
import { fechaYHora, soloFecha } from '../../utils/formatoDeFechas'

/**
 * UserDetailDrawer — ficha única del usuario, en panel lateral.
 *
 * Se abre al pulsar una fila del listado y es la única vista del usuario:
 * hasta 2026-09-13 convivía con una página `/admin/users/:id` alimentada
 * por el mismo endpoint, y mantener dos lecturas del mismo dato ya había
 * producido dos fallos que se comportaban distinto en cada vista. Aquí
 * caben la consulta y las tres acciones de ciclo de vida, así que la
 * página se retiró.
 *
 * El panel no saca al admin de la tabla: conserva scroll, filtros y
 * selección, y tras deshabilitar se queda abierto porque el siguiente
 * paso posible —eliminar— vive en esta misma vista.
 *
 * Cómo se lee (2026-10-17, cambio `repaso-del-panel`, P10): arriba, quién
 * es —nombre, correo, rol y si la cuenta está activa—; luego el
 * consentimiento, la actividad, el grupo, las preferencias y, al final, los
 * datos de la cuenta. El pie tiene dos cosas: «Cerrar» y «Acciones sobre la
 * cuenta». Hasta entonces eran hasta cuatro botones del mismo peso, con
 * «Deshabilitar cuenta» entre «Cambiar correo» y «Cerrar».
 */

/**
 * Ficha que devuelve `GET /admin/users/:id` — y también la respuesta de
 * `PATCH /admin/users/:id/role`, que la reutiliza. Se exporta para que
 * `ChangeRoleModal` tipe lo que entrega sin una segunda definición de lo
 * que es la ficha de un usuario.
 */
export interface RawUserDetail {
  id: string
  email_masked: string
  display_name: string | null
  role: string
  cohort: string | null
  created_at: string
  disabled_at: string | null
  disabled_reason: string | null
  consent_status?: string | null
  consent_version?: string | null
  consent_scope?: string | null
  consent_accepted_at?: string | null
  consent_revoked_at?: string | null
  total_sessions: number
  total_messages: number
  last_session_at: string | null
  total_reports_filed: number
  /**
   * `null` para todo rol que no sea `clinical_reviewer`: el recuento de
   * eventos de riesgo no viaja junto al nombre completo (D-29). Cuando
   * llega nulo la fila NO se pinta —ni como «0» ni como «—»—, porque las
   * dos cosas se leen como un dato medido y aquí no hay ninguno.
   */
  total_safety_events: number | null
  save_history?: boolean | null
  /**
   * Lo que el chat lee de `accessibility` (DEF-03, 2026-10-17): con la voz
   * general encendida, la lectura en voz alta y el micrófono. `null` cuando
   * la persona no tiene preferencias guardadas: la fila dice «Sin datos», no
   * «No». Hasta entonces se deducía de una voz elegida que ya no se elige.
   */
  tts_enabled?: boolean | null
  asr_enabled?: boolean | null
}

interface UserDetailDrawerProps {
  userId: string | null
  onClose: () => void
  /**
   * Avisa al listado de que la fila cambió (cohorte, estado o cuenta
   * eliminada) para que refresque sin recargar la página.
   */
  onUserChanged?: () => void
}

// Viven en `utils/formatoDeFechas` desde el 2026-10-17 (⑬): eran copias.
const formatDateTime = fechaYHora

const formatDate = soloFecha

export default function UserDetailDrawer({
  userId,
  onClose,
  onUserChanged,
}: UserDetailDrawerProps) {
  const addToast = useToastStore((s) => s.addToast)
  const [data, setData] = useState<RawUserDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Se incrementa para volver a pedir el detalle tras una acción, sin
  // tocar `userId` (que es quien abre y cierra el panel).
  const [reloadToken, setReloadToken] = useState(0)
  const reload = useCallback(() => setReloadToken((t) => t + 1), [])

  const [disableOpen, setDisableOpen] = useState(false)
  const [enableOpen, setEnableOpen] = useState(false)
  // La eliminación permanente reutiliza BulkActionModal con un único
  // usuario: ya trae la verja de escribir "CONFIRMAR" y el resumen de
  // impacto, así que el admin recorre el mismo camino que en lote.
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [roleOpen, setRoleOpen] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const modalOpen = disableOpen || enableOpen || deleteOpen || roleOpen || emailOpen

  // Un diálogo de verdad (`useDialogoModal`): el foco entra al abrir, el
  // tabulador no se escapa a la página de detrás, Escape cierra y el foco
  // vuelve a quien abrió la ficha. Hasta el 2026-09-22 solo se cerraba con
  // Escape: declaraba `aria-modal` y dejaba recorrer con el tabulador la
  // tabla de detrás, que ese atributo promete inerte.
  //
  // Mientras hay un modal encima, la ficha se PAUSA (`modalOpen`): se apagan
  // su Escape y su trampa, que le robarían el foco al modal, pero el foco no
  // se toca, y al cerrar el modal vuelve a su botón. Desactivarla, como se
  // hizo primero, devolvía el foco a la tabla de detrás.
  const panelRef = useRef<HTMLDivElement>(null)
  const idTitulo = useId()
  useDialogoModal(!!userId, panelRef, onClose, modalOpen)

  // Carga del detalle. El flag `cancelled` descarta la respuesta de un
  // usuario que ya no es el abierto: sin él, pulsar rápido entre filas
  // podía dejar en pantalla los datos del usuario equivocado.
  useEffect(() => {
    if (!userId) {
      setData(null)
      setError(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    apiClient
      // `userId` llega del parámetro `?user=` de la URL, que cualquiera
      // puede teclear: se codifica para que no pueda salirse del segmento
      // de ruta y apuntar la petición a otro endpoint.
      .get<RawUserDetail>(`/admin/users/${encodeURIComponent(userId)}`)
      .then((res) => {
        if (cancelled) return
        setData(res.data ?? null)
      })
      .catch((err) => {
        if (cancelled) return
        // El mensaje acaba dentro de un `<div role="alert">`: si llegara el
        // array de objetos de un 422 sin pasar por `formatApiError`, React
        // lanzaría al renderizarlo y, sin ErrorBoundary, se caería la página
        // entera en lugar de este panel.
        setError(formatApiError(err, 'No se pudo cargar la ficha de esta persona.'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [userId, reloadToken])

  // Mientras llega la respuesta del usuario recién abierto, `data` todavía
  // contiene el anterior: comparar el id evita pintar la ficha equivocada.
  const detail = data && data.id === userId ? data : null
  // Solo la primera carga muestra esqueleto; al recargar tras una acción
  // el contenido se queda en pantalla y cambia cuando llega el dato.
  const showSkeleton = loading && !detail

  const isDisabled = !!detail?.disabled_at
  // Las cuentas de personal —administración y revisión clínica— quedan
  // fuera del ciclo de vida. En el caso del admin es lo que impide que se
  // bloquee a sí mismo; en el del revisor clínico, que una cuenta de
  // bienestar de la universidad se trate como si fuera una estudiante del
  // piloto. La salida para un revisor que se va es retirarle el rol, no
  // borrarle la cuenta: así se conserva la trazabilidad de lo que atendió.
  const isAdminAccount = detail?.role === 'admin'
  const isStaffAccount = isStaffRole(detail?.role)
  const canDisableOrDelete = !!detail && !isStaffAccount
  // Reactivar sí se ofrece sobre un revisor clínico deshabilitado —el
  // backend no lo impide— porque si no la cuenta quedaría en un callejón
  // sin salida: protegida contra deshabilitar/eliminar, sin botón para
  // volver a activarla y sin poder cambiarle el rol mientras siga inactiva.
  const canEnable = !!detail && isDisabled && !isAdminAccount

  // El rol solo se reparte entre estudiante y revisión clínica; cualquier
  // otro valor (backend nuevo, frontend viejo) se queda fuera en vez de
  // ofrecer un cambio que no sabemos leer.
  const isRoleChangeable = detail?.role === 'student' || detail?.role === 'clinical_reviewer'
  // Y solo sobre una cuenta activa: el backend responde 409 USER_DISABLED
  // si no lo está, así que no se ofrece un botón que va a fallar seguro.
  const canChangeRole = isRoleChangeable && !isDisabled

  function handleChanged() {
    onUserChanged?.()
    reload()
  }

  // El endpoint de rol devuelve la ficha ya actualizada: se pinta tal cual
  // en vez de volver a pedirla. Un GET extra escribiría otra fila
  // `view_user` en la bitácora por una consulta que nadie hizo.
  function handleRoleChanged(updated: RawUserDetail) {
    setData(updated)
    onUserChanged?.()
  }

  // Lo que se puede hacer con esta cuenta, en el desplegable del pie. Lo
  // destructivo va al final, en rojo y separado por una línea.
  const opciones: OpcionDeMenu[] = []
  if (detail && !isStaffAccount) {
    opciones.push({
      clave: 'correo',
      etiqueta: 'Cambiar correo',
      alElegir: () => setEmailOpen(true),
    })
  }
  if (detail && canChangeRole) {
    const retirar = detail.role === 'clinical_reviewer'
    opciones.push({
      clave: 'rol',
      etiqueta: retirar ? 'Retirar revisión clínica' : 'Conceder revisión clínica',
      tono: retirar ? 'peligro' : 'marca',
      alElegir: () => setRoleOpen(true),
    })
  }
  if (canEnable) {
    opciones.push({
      clave: 'reactivar',
      etiqueta: 'Reactivar cuenta',
      tono: 'exito',
      separadaAntes: opciones.length > 0,
      alElegir: () => setEnableOpen(true),
    })
  }
  if (canDisableOrDelete && !isDisabled) {
    opciones.push({
      clave: 'deshabilitar',
      etiqueta: 'Deshabilitar cuenta…',
      tono: 'peligro',
      separadaAntes: opciones.length > 0,
      alElegir: () => setDisableOpen(true),
    })
  }
  if (canDisableOrDelete && isDisabled) {
    opciones.push({
      clave: 'eliminar',
      etiqueta: 'Eliminar permanentemente…',
      tono: 'peligro',
      separadaAntes: opciones.length > 0,
      alElegir: () => setDeleteOpen(true),
    })
  }

  // Cada hueco se explica en vez de dejarse mudo. Hay dos cuentas de personal
  // distintas y la nota no las confunde: la administrativa no se toca desde el
  // panel (lo dice el pie, sin desplegable); la de revisión clínica sí tiene
  // salida, retirarle el rol.
  const notas: string[] = []
  if (detail && isStaffAccount && !isAdminAccount) {
    notas.push(
      'Las cuentas de revisión clínica no se deshabilitan ni se eliminan desde aquí: son personal de la universidad, no estudiantes del piloto. Si la persona deja de revisar, retírale el rol: la cuenta vuelve a ser de estudiante y se conserva el registro de lo que atendió.',
    )
  }
  // La verja de dos pasos: no se ofrece eliminar porque la cuenta sigue activa.
  if (canDisableOrDelete && !isDisabled) {
    notas.push('Para eliminar una cuenta hay que deshabilitarla primero.')
  }
  // El rol no se cambia en una cuenta deshabilitada: el backend la rechaza (409).
  if (isRoleChangeable && isDisabled) {
    notas.push('Para cambiar el rol, la cuenta tiene que estar activa.')
  }

  if (!userId) return null

  return (
    <>
      {/* Fondo — pulsar fuera del panel lo cierra. */}
      <div
        onClick={onClose}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(26, 17, 16, 0.35)',
          zIndex: 50,
          // `fadeIn`, no `fade-in`: lo segundo es una CLASE de utilidad
          // (`.fade-in`), no un fotograma. CSS ignora en silencio una
          // `animation` cuyo nombre no resuelve, así que este fondo llevaba
          // desde su creación apareciendo de golpe sin que nadie lo notara.
          animation: 'fadeIn var(--dur-fast) var(--ease-out)',
        }}
      />
      {/* Panel fijo a la derecha. */}
      {/* `div` y no `aside`: ARIA no admite `role="dialog"` en un `<aside>`
          (axe: `aria-allowed-role`). Es un diálogo, no contenido complementario. */}
      <div
        ref={panelRef}
        role="dialog"
        aria-labelledby={idTitulo}
        aria-modal="true"
        // -1: recibe el foco al abrirse sin ser una parada del tabulador.
        tabIndex={-1}
        style={{
          outline: 'none',
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: 'min(440px, 92vw)',
          background: '#fff',
          boxShadow: '-12px 0 32px -8px rgba(26, 17, 16, 0.18)',
          zIndex: 51,
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'var(--font-sans)',
          animation: 'slide-in-right var(--dur-base) var(--ease-out)',
        }}
      >
        <header
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid var(--ink-200)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <p
              // El diálogo se nombra con el antetítulo, que no cambia. El título
              // con el nombre de la persona se pinta «Cargando…» cuando el foco
              // entra, y el nombre de un diálogo se anuncia justo entonces: se oía
              // «Cargando…» y no se corregía.
              id={idTitulo}
              style={{
                fontSize: 'var(--text-xs)',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.16em',
                color: 'var(--ink-500)',
                margin: 0,
              }}
            >
              Detalle de usuario
            </p>
            <h2
              style={{
                fontSize: 18,
                fontWeight: 700,
                color: 'var(--ink-900)',
                margin: '4px 0 0',
                letterSpacing: '-0.01em',
                lineHeight: 1.2,
              }}
            >
              {showSkeleton ? 'Cargando…' : (detail?.display_name ?? 'Sin nombre')}
            </h2>
            {/* Quién es, de un vistazo: el correo, el rol y si la cuenta está
                activa. Vivían a media ficha, en «Identidad» y «Estado». */}
            {detail && (
              <div className="flex flex-wrap items-center" style={{ gap: '6px 8px', marginTop: 8 }}>
                <span
                  style={{
                    fontFamily: 'var(--font-mono, monospace)',
                    fontSize: 'var(--text-sm)',
                    color: 'var(--ink-700)',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {detail.email_masked}
                </span>
                <ChipDeRol rol={detail.role} />
                <Chip color={isDisabled ? 'gris' : 'verde'}>
                  {isDisabled ? 'Deshabilitada' : 'Activa'}
                </Chip>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              flexShrink: 0,
              color: 'var(--ink-500)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onMouseEnter={(e) =>
              ((e.currentTarget as HTMLElement).style.background = 'var(--ink-100)')
            }
            onMouseLeave={(e) =>
              ((e.currentTarget as HTMLElement).style.background = 'transparent')
            }
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <Scrollable wrapperStyle={{ flex: 1 }} style={{ padding: '18px 22px' }}>
          {showSkeleton ? (
            <div className="flex flex-col gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="animate-pulse"
                  style={{
                    height: 56,
                    background: 'var(--ink-100)',
                    borderRadius: 8,
                  }}
                />
              ))}
            </div>
          ) : error ? (
            // El aviso común del panel (⑬). Sin «Reintentar»: una ficha que no
            // abre se cierra y se vuelve a abrir.
            <BannerDeError mensaje={error} titulo="No se pudo abrir la ficha" />
          ) : detail ? (
            <div className="flex flex-col gap-4">
              {/* Una cuenta deshabilitada lo dice arriba, con su fecha y su
                  motivo: es lo primero que hay que saber antes de tocarla. */}
              {isDisabled && (
                <div
                  role="note"
                  aria-label="Cuenta deshabilitada"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--danger-50)',
                    border: '1px solid var(--danger-200)',
                    color: 'var(--danger-700)',
                    fontSize: 'var(--text-sm)',
                    lineHeight: 1.45,
                  }}
                >
                  <p style={{ margin: 0, fontWeight: 700 }}>
                    Deshabilitada el {formatDateTime(detail.disabled_at)}
                  </p>
                  {detail.disabled_reason && (
                    <p style={{ margin: '4px 0 0', color: 'var(--ink-700)' }}>
                      Motivo: {detail.disabled_reason}
                    </p>
                  )}
                </div>
              )}

              <Section title="Consentimiento">
                {/*
                  Trampa del truthy: `consent_status` es obligatorio en el
                  backend y la ausencia de consentimiento viaja como la cadena
                  'no_consent', que en JS es truthy. Con la condición anterior
                  (`data.consent_status ? … : …`) un usuario que nunca
                  consintió entraba por la rama con datos y, al no tener
                  `consent_revoked_at`, acababa mostrando «Vigente» — el peor
                  error posible en el único dato del panel con consecuencia
                  legal (Ley 1581/2012). Hay que comparar el valor, nunca la
                  existencia del campo.
                */}
                {hasNoConsent(detail.consent_status) ? (
                  // La etiqueta sale del mismo mapa que el resto del panel en
                  // vez de estar escrita a mano aquí: es el único dato con
                  // consecuencia legal y no puede llamarse de dos formas
                  // distintas en dos pantallas contiguas.
                  <Row label="Estado" value={formatConsentStatus(detail.consent_status)} />
                ) : (
                  <>
                    <Row label="Estado" value={formatConsentStatus(detail.consent_status)} />
                    <Row label="Versión" value={detail.consent_version ?? '—'} />
                    <Row label="Alcance" value={formatConsentScope(detail.consent_scope)} />
                    <Row label="Aceptado" value={formatDateTime(detail.consent_accepted_at)} />
                    {detail.consent_revoked_at && (
                      <Row label="Revocado" value={formatDateTime(detail.consent_revoked_at)} />
                    )}
                  </>
                )}
              </Section>

              <Section title="Actividad">
                <Row label="Conversaciones" value={detail.total_sessions} />
                <Row label="Última conversación" value={formatDateTime(detail.last_session_at)} />
                {/*
                  Un cero que no es un cero medido. `total_messages` cuenta
                  filas de `messages`, y con «Guarda historial» desactivado el
                  backend no guarda ninguna (`chat_service`): la cuenta daba
                  0 y el promedio se pintaba como «0.0» para alguien que había
                  conversado durante semanas. Se lee igual que un dato real, y
                  no lo es. Cuando el historial está apagado se dice por qué
                  no hay número; el guion queda para el caso honesto de no
                  haber conversado nunca.
                */}
                <Row
                  label="Mensajes por conversación"
                  value={
                    detail.save_history === false ? (
                      <span style={{ color: 'var(--ink-500)', fontWeight: 400 }}>
                        No se puede calcular: esta persona pidió no guardar su historial
                      </span>
                    ) : detail.total_sessions > 0 ? (
                      (detail.total_messages / detail.total_sessions).toLocaleString('es-CO', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })
                    ) : (
                      '—'
                    )
                  }
                />
                <Row label="Respuestas que reportó" value={detail.total_reports_filed} />
                {/*
                  La fila existe solo si el número llegó. Al administrador
                  técnico el backend le manda `null` a propósito: el nombre
                  completo está arriba, y leer «Juan Pérez — Eventos de
                  seguridad: 3» es justo el vínculo que el rol de revisión
                  clínica existe para no regalar (D-29). Pintarla como «0» o
                  como «—» sería peor que no pintarla: las dos se leen como
                  una medición, y una diría además que no hay ningún evento.
                */}
                {typeof detail.total_safety_events === 'number' && (
                  <Row label="Eventos de seguridad" value={detail.total_safety_events} />
                )}
              </Section>

              <Section title="Grupo">
                <CohortField
                  key={detail.id}
                  userId={detail.id}
                  currentCohort={detail.cohort}
                  isStaffAccount={isStaffAccount}
                  onSaved={handleChanged}
                />
              </Section>

              {/*
                Solo banderas, nunca contenido (D-03). `checkin_enabled` no
                se muestra: el endpoint de detalle no lo devuelve, así que
                las dos vistas anteriores lo inventaban —y con signo
                contrario cada una.

                La voz (DEF-03, 2026-10-17): se lee como la lee el chat, y
                sin preferencias guardadas dice «Sin datos». Decía «No» a
                quien sí escuchaba a Mabel, porque se deducía de una voz
                elegida, y «Voz elegida» salía de un selector que ya no
                existe (decisión 24).
              */}
              <Section title="Preferencias">
                <Row
                  label="Guarda su historial"
                  value={siNo(detail.save_history, 'Sí', 'No, lo pidió apagado')}
                />
                {/* «Voz TTS configurada» dejaba tres letras de siglas en la
                    ficha de una persona. Es la lectura en voz alta de las
                    respuestas de Mabel, y así se llama. */}
                <Row label="Escucha a Mabel en voz alta" value={siNo(detail.tts_enabled)} />
                <Row label="Le habla a Mabel por voz" value={siNo(detail.asr_enabled)} />
              </Section>

              {/* Los datos de la cuenta, al final: se consultan, no se leen. */}
              <Section title="Datos de la cuenta">
                <Row label="ID" value={detail.id.slice(0, 8) + '…'} mono />
                <Row label="Registrado" value={formatDate(detail.created_at)} />
              </Section>
            </div>
          ) : null}
        </Scrollable>

        {/* El pie: «Cerrar» y «Acciones sobre la cuenta» (P10). Lo que no se
            puede hacer se explica dentro del desplegable, no con un hueco. */}
        <footer
          style={{
            padding: '14px 22px',
            borderTop: '1px solid var(--ink-200)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <ActionButton tone="ghost" onClick={onClose}>
            Cerrar
          </ActionButton>
          {/* Una cuenta de administración no ofrece ninguna acción: un
              desplegable vacío sería un botón que no lleva a nada. Se dice
              por qué, en el pie. */}
          {detail && isAdminAccount && (
            <p
              style={{
                flex: '1 1 220px',
                margin: 0,
                fontSize: 'var(--text-xs)',
                color: 'var(--ink-500)',
                lineHeight: 1.4,
                textAlign: 'right',
              }}
            >
              Las cuentas administrativas no se pueden deshabilitar, eliminar ni cambiar de rol
              desde el panel.
            </p>
          )}
          {detail && !isAdminAccount && (
            <MenuDeAcciones
              etiqueta="Acciones sobre la cuenta"
              opciones={opciones}
              nota={
                notas.length > 0
                  ? notas.map((n) => (
                      <span key={n} style={{ display: 'block' }}>
                        {n}
                      </span>
                    ))
                  : undefined
              }
              abrirHacia="arriba"
              alinear="derecha"
            />
          )}
        </footer>
      </div>

      {/*
        Los modales se apilan por encima del panel: comparten contexto de
        apilamiento con él (z-index 51) y, con su z-50 propio, quedarían
        justo debajo. El contenedor les levanta el nivel sin tocar el CSS
        de cada modal, que también se usa fuera del panel.
      */}
      {detail && (
        <div style={{ position: 'relative', zIndex: 60 }}>
          <DisableUserModal
            open={disableOpen}
            userId={detail.id}
            onClose={() => setDisableOpen(false)}
            // El panel se queda abierto y se recarga: el siguiente paso
            // posible (eliminar) aparece aquí mismo.
            onDisabled={handleChanged}
          />
          {emailOpen && (
            <ChangeEmailModal
              open={emailOpen}
              userId={detail.id}
              userLabel={detail.display_name?.trim() || detail.email_masked}
              currentEmailMasked={detail.email_masked}
              onClose={() => setEmailOpen(false)}
              onChanged={handleRoleChanged}
            />
          )}
          {detail && (
            <ChangeRoleModal
              open={roleOpen}
              userId={detail.id}
              userLabel={detail.display_name?.trim() || detail.email_masked}
              currentRole={detail.role}
              onClose={() => setRoleOpen(false)}
              onChanged={handleRoleChanged}
            />
          )}
          {enableOpen && (
            <EnableUserModal
              open={enableOpen}
              userId={detail.id}
              userLabel={detail.display_name?.trim() || detail.email_masked}
              previousReason={detail.disabled_reason}
              onClose={() => setEnableOpen(false)}
              onEnabled={handleChanged}
            />
          )}
          {deleteOpen && (
            <BulkActionModal
              open={deleteOpen}
              action="delete"
              selected={[
                {
                  id: detail.id,
                  email_masked: detail.email_masked,
                  display_name: detail.display_name,
                  role: detail.role,
                  disabled_at: detail.disabled_at,
                },
              ]}
              onClose={() => setDeleteOpen(false)}
              onApplied={(res) => {
                setDeleteOpen(false)
                if (res.applied > 0) {
                  addToast({ type: 'success', message: 'Cuenta eliminada permanentemente.' })
                  onUserChanged?.()
                  onClose()
                  return
                }
                // El backend rechazó la eliminación (p. ej. la cuenta volvió
                // a estar activa desde otra pestaña): el panel sigue abierto
                // y recarga para mostrar el estado real.
                addToast({
                  type: 'warning',
                  message: 'No se eliminó la cuenta. Revisa su estado actual.',
                })
                handleChanged()
              }}
            />
          )}
        </div>
      )}
    </>
  )
}

// ---------- Grupo ----------
//
// En pantalla se lee «Grupo»; la columna se llama `cohort` y asi se queda.
// El termino metodologico es el de la base y el de la tesis; la etiqueta es
// la palabra que usa quien mira el panel sin haber escrito la tesis. No es
// una incoherencia que haya que «arreglar» igualandolas.

function CohortField({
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

// ---------- Átomos ----------

type ActionTone = 'ghost' | 'brand' | 'danger' | 'danger-outline' | 'success'

interface ToneStyle {
  background: string
  color: string
  border: string
  hoverBackground: string
  hoverShadow?: string
}

const TONES: Record<ActionTone, ToneStyle> = {
  ghost: {
    background: 'transparent',
    color: 'var(--ink-600)',
    border: '1px solid transparent',
    hoverBackground: 'var(--ink-100)',
  },
  brand: {
    background: 'var(--mabel-600)',
    color: '#fff',
    border: '1px solid var(--mabel-600)',
    hoverBackground: 'var(--mabel-700)',
    hoverShadow: 'var(--shadow-brand)',
  },
  danger: {
    background: 'var(--danger-600)',
    color: '#fff',
    border: '1px solid var(--danger-600)',
    hoverBackground: 'var(--danger-700)',
    hoverShadow: 'var(--ring-danger)',
  },
  'danger-outline': {
    background: 'transparent',
    color: 'var(--danger-700)',
    border: '1px solid var(--danger-200)',
    hoverBackground: 'var(--danger-50)',
  },
  success: {
    // 700 y no 600: el blanco sobre el 600 se quedaba en 3,76:1.
    background: 'var(--success-700)',
    color: '#fff',
    border: '1px solid var(--success-700)',
    // El reposo ya es el 700; al pasar el ratón se oscurece un poco más.
    hoverBackground: 'color-mix(in srgb, var(--success-700) 85%, black)',
    hoverShadow: '0 0 0 4px rgba(5, 150, 105, 0.18)',
  },
}

function ActionButton({
  tone,
  onClick,
  disabled = false,
  children,
}: {
  tone: ActionTone
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  const palette = TONES[tone]
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: '8px 14px',
        borderRadius: 8,
        border: palette.border,
        background: palette.background,
        color: palette.color,
        fontSize: 'var(--text-sm)',
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        transition:
          'background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
      }}
      onMouseEnter={(e) => {
        if (disabled) return
        ;(e.currentTarget as HTMLElement).style.background = palette.hoverBackground
        if (palette.hoverShadow) {
          ;(e.currentTarget as HTMLElement).style.boxShadow = palette.hoverShadow
        }
      }}
      onMouseLeave={(e) => {
        ;(e.currentTarget as HTMLElement).style.background = palette.background
        ;(e.currentTarget as HTMLElement).style.boxShadow = 'none'
      }}
    >
      {children}
    </button>
  )
}

/** «Sí», «No» o, cuando el dato no llegó, «Sin datos» en vez de un «No» que no se midió. */
function siNo(valor: boolean | null | undefined, si = 'Sí', no = 'No'): React.ReactNode {
  if (valor == null) {
    return <span style={{ color: 'var(--ink-500)', fontWeight: 400 }}>Sin datos</span>
  }
  return valor ? si : no
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3
        style={{
          fontSize: 'var(--text-xs)',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.16em',
          color: 'var(--ink-500)',
          margin: '0 0 8px',
        }}
      >
        {title}
      </h3>
      <div
        style={{
          border: '1px solid var(--ink-200)',
          borderRadius: 10,
          overflow: 'hidden',
        }}
      >
        {children}
      </div>
    </section>
  )
}

function Row({
  label,
  value,
  mono = false,
}: {
  label: string
  value: React.ReactNode
  mono?: boolean
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 12,
        padding: '8px 12px',
        borderBottom: '1px solid var(--ink-100)',
        fontSize: 'var(--text-sm)',
      }}
      className="last:border-b-0"
    >
      <span style={{ color: 'var(--ink-500)', flexShrink: 0 }}>{label}</span>
      <span
        style={{
          color: 'var(--ink-900)',
          fontWeight: 500,
          textAlign: 'right',
          fontFamily: mono ? 'var(--font-mono, monospace)' : 'inherit',
          fontSize: mono ? 'var(--text-xs)' : 'var(--text-sm)',
          wordBreak: 'break-word',
        }}
      >
        {value}
      </span>
    </div>
  )
}
