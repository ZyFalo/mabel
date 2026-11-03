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
import FichaDeLaCuenta from './usuario/FichaDeLaCuenta'
import Chip from './Chip'
import ChipDeRol from './ChipDeRol'
import MenuDeAcciones, { type OpcionDeMenu } from './MenuDeAcciones'
import { isStaffRole } from '../../constants/roles'
import DisableUserModal from './DisableUserModal'
import EnableUserModal from './EnableUserModal'
import { formatApiError } from '../../utils/apiError'
import ActionButton from './usuario/ActionButton'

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
            <FichaDeLaCuenta
              detail={detail}
              isDisabled={isDisabled}
              isStaffAccount={isStaffAccount}
              handleChanged={handleChanged}
            />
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
