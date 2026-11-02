import { useEffect, useId, useRef, useState } from 'react'
import { EyeOff, X } from 'lucide-react'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import Scrollable from '../ui/Scrollable'
import { nombreDelAlcance } from '../../constants/alcanceDelConsentimiento'
import {
  NO_SE_PUEDE_DESHACER,
  SE_BORRA_EL_HISTORIAL,
  SE_CONSERVA_TRAS_BORRAR,
} from '../../constants/textosDelHistorial'

/** Si Ajustes ya sabe qué hará el servidor. */
export type ComprobacionDelAlcance = 'comprobando' | 'fallo' | 'lista'

/**
 * Lo que hará el servidor al apagar el historial, según el servidor:
 * `al_apagar_historial` en `GET /users/me/consent-status`, con los valores de
 * `behavior` en `POST /users/me/history/toggle-off`.
 */
export type AlApagarHistorial = 'soft_hide' | 'hard_delete'

/**
 * La variante del diálogo. Se decide por lo que dice el servidor, nunca por el
 * alcance: ese solo llega con el estado `ok`, y el servidor decide con el último
 * consentimiento no revocado de cualquier versión. Con una versión nueva publicada,
 * deducirlo del alcance anunciaba «Se borran para siempre», y el servidor ocultaba
 * y conservaba. Sin saberlo todavía, no se sabe, y no se deja confirmar.
 */
function queHara(alApagar: AlApagarHistorial | null, comprobacion: ComprobacionDelAlcance) {
  if (comprobacion !== 'lista' || alApagar === null) return 'sin-saber' as const
  return alApagar === 'soft_hide' ? ('ocultar' as const) : ('borrar' as const)
}

const TITULO = {
  ocultar: 'Ocultar tu historial de conversaciones',
  borrar: 'Borrar tu historial de conversaciones',
  'sin-saber': 'Apagar el historial de conversaciones',
} as const

const BOTON = {
  ocultar: 'Ocultar mi historial',
  borrar: 'Borrar mi historial',
  'sin-saber': 'Apagar el historial',
} as const

/**
 * Confirmación de apagar «Guardar historial». Cumple la Ley 1581 (art. 4,
 * transparencia) y el Decreto 1377 (art. 5, información previa): dice lo que
 * va a pasar ANTES de pedir la confirmación.
 *
 * Lo que pasa depende del consentimiento, y el diálogo dice lo que hará el
 * servidor (`HistoryService.apply_history_toggle_off`):
 *
 * - con «También para el estudio de la universidad», las conversaciones se
 *   OCULTAN: salen de la barra lateral y la universidad las conserva. Al
 *   volver a encenderlo no vuelven (es de un solo sentido). Para borrarlas de
 *   verdad queda «Borrar conversaciones» en Mis datos, que borra también las
 *   ocultas;
 * - con «Solo para acompañarte» (o sin consentimiento), se BORRAN para
 *   siempre, con las mismas palabras que «Borrar todas mis conversaciones»
 *   (decisión 39), porque el servidor hace exactamente lo mismo.
 *
 * Sin saber todavía lo que hará (`comprobacion` distinto de `lista`) no se deja
 * confirmar, y Ajustes lo vuelve a preguntar cada vez que se abre. Antes ese caso
 * se trataba como «se borra», y si la consulta había fallado a alguien con
 * «También para el estudio…», le anunciaba un borrado que el servidor no iba a
 * hacer.
 *
 * P06 del lote de D1 (2026-10-17): eran cuatro párrafos largos, con una
 * frase sobre la interfaz («Esto es así para que no parezca un cambio
 * trivial») y una salida, «borrar cada conversación desde su menú», que deja
 * de existir en cuanto se ocultan. Los textos los lee el PO antes de
 * desplegar.
 *
 * Para un lector de pantalla (2026-11-01): el foco entra directo al campo, así que
 * lo que va a pasar es la descripción del diálogo (`aria-describedby`, como en
 * «Borrar todas mis conversaciones»). Y esa descripción es una región viva: al
 * resolverse la comprobación cambian título y párrafos, y hay que anunciarlo.
 */
export default function ConfirmHideHistoryModal({
  open,
  scope,
  alApagar = null,
  comprobacion = 'lista',
  onCancel,
  onConfirm,
  submitting,
}: {
  open: boolean
  /** El alcance, solo para nombrarlo con un consentimiento vigente; null si no lo hay. */
  scope: string | null
  /** Lo que hará el servidor. Es lo que decide qué dice el diálogo. */
  alApagar?: AlApagarHistorial | null
  /** Si Ajustes ya lo sabe. Mientras no, el diálogo no deja confirmar. */
  comprobacion?: ComprobacionDelAlcance
  onCancel: () => void
  onConfirm: () => void
  submitting: boolean
}) {
  const [confirmText, setConfirmText] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const descripcionId = useId()

  useEffect(() => {
    if (open) {
      setConfirmText('')
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [open])

  // Escape, foco dentro y devolución al cerrar. El propio Escape estaba
  // escrito aquí; ahora lo pone el hook, que además atrapa el tabulador —lo
  // que faltaba— y devuelve el foco a quien abrió el modal.
  //
  // `!submitting` conserva lo que ya hacía: mientras el borrado viaja, Escape
  // no cierra. Cerrar a media petición deja al estudiante sin saber si sus
  // conversaciones se borraron o no.
  const panelRef = useRef<HTMLDivElement | null>(null)
  useDialogoModal(open && !submitting, panelRef, onCancel)

  if (!open) return null

  const hara = queHara(alApagar, comprobacion)
  const canSubmit =
    hara !== 'sin-saber' && confirmText.trim().toUpperCase() === 'CONFIRMAR' && !submitting
  // El nombre que el estudiante eligió, nunca el código (DEF-05).
  const nombre = nombreDelAlcance(scope)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hide-history-title"
      aria-describedby={descripcionId}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(26, 17, 16, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1100,
        padding: 20,
        fontFamily: 'var(--font-sans)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onCancel()
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="scale-in dialogo-sin-anillo"
        style={{
          background: '#fff',
          borderRadius: 16,
          maxWidth: 540,
          width: '100%',
          boxShadow: '0 20px 50px -10px rgba(0,0,0,0.3)',
          overflow: 'hidden',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '18px 22px',
            borderBottom: '1px solid var(--ink-100)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <EyeOff size={18} color="var(--mabel-600)" />
            <h2
              id="hide-history-title"
              style={{
                fontSize: 16,
                fontWeight: 700,
                color: 'var(--ink-900)',
                margin: 0,
                letterSpacing: '-0.01em',
              }}
            >
              {TITULO[hara]}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Cerrar"
            style={closeButtonStyle(submitting)}
            onMouseEnter={(e) => {
              if (!submitting) e.currentTarget.style.background = 'var(--ink-100)'
            }}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <X size={16} />
          </button>
        </div>

        <Scrollable wrapperStyle={{ flex: 1 }} style={{ padding: '20px 22px' }}>
          <div id={descripcionId} role="status" aria-atomic="true">
            {hara === 'ocultar' && (
              <>
                <p style={paragraphStyle}>
                  Tus conversaciones <strong>dejarán de aparecer en tu barra lateral</strong>.
                </p>
                <p style={paragraphStyle}>
                  No se borran: la universidad las conserva para el estudio, como aceptaste en tu
                  consentimiento{nombre ? ` («${nombre}»)` : ''}. Mientras el historial esté
                  apagado, tus mensajes nuevos no se guardan, y si lo vuelves a encender, las que
                  ocultes ahora no vuelven a aparecer.
                </p>
                <p style={paragraphStyle}>
                  ¿Prefieres borrarlas de verdad? En <em>Mis datos</em>, «Borrar conversaciones» las
                  borra todas, también las ocultas.
                </p>
              </>
            )}
            {hara === 'borrar' && (
              <>
                <p style={paragraphStyle}>
                  {nombre
                    ? `Aceptaste «${nombre}», así que apagar el historial no oculta tus conversaciones: las borra.`
                    : 'No tienes un consentimiento vigente, así que apagar el historial no oculta tus conversaciones: las borra.'}
                </p>
                <p style={paragraphStyle}>{SE_BORRA_EL_HISTORIAL}</p>
                <p style={paragraphStyle}>{SE_CONSERVA_TRAS_BORRAR}</p>
                <p style={paragraphStyle}>
                  Mientras el historial esté apagado, tus mensajes nuevos no se guardan.
                </p>
                <p style={{ ...paragraphStyle, fontWeight: 700, color: 'var(--danger-700)' }}>
                  {NO_SE_PUEDE_DESHACER}
                </p>
              </>
            )}
            {hara === 'sin-saber' &&
              (comprobacion === 'fallo' ? (
                <p style={paragraphStyle}>
                  No pudimos comprobar qué consentimiento aceptaste, y de eso depende si tus
                  conversaciones se ocultan o se borran. Cierra este aviso y vuelve a intentarlo.
                </p>
              ) : (
                <p style={paragraphStyle}>
                  Comprobando qué consentimiento aceptaste… De eso depende si tus conversaciones se
                  ocultan o se borran.
                </p>
              ))}
          </div>

          <label htmlFor="hide-history-confirm" style={confirmLabelStyle}>
            Para confirmar, escribe <code style={codeChipStyle}>CONFIRMAR</code> abajo:
          </label>
          <input
            id="hide-history-confirm"
            ref={inputRef}
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="Escribe CONFIRMAR"
            disabled={submitting}
            autoComplete="off"
            spellCheck={false}
            style={{
              width: '100%',
              padding: '10px 12px',
              border: `1px solid ${canSubmit ? 'var(--mabel-600)' : 'var(--ink-300)'}`,
              borderRadius: 8,
              fontSize: 14,
              color: 'var(--ink-900)',
              fontFamily: 'var(--font-sans)',
              outline: 'none',
              transition: 'border-color 0.15s ease',
            }}
          />
        </Scrollable>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            padding: '14px 22px 20px',
            borderTop: '1px solid var(--ink-100)',
          }}
        >
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            style={{
              padding: '10px 18px',
              borderRadius: 10,
              border: '1px solid var(--ink-300)',
              background: '#fff',
              color: 'var(--ink-700)',
              fontSize: 13,
              fontWeight: 500,
              cursor: submitting ? 'not-allowed' : 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!canSubmit}
            style={{
              padding: '10px 18px',
              borderRadius: 10,
              border: 'none',
              background: canSubmit
                ? hara === 'borrar'
                  ? 'var(--danger-600, #DC2626)'
                  : 'var(--mabel-600)'
                : 'var(--ink-200)',
              color: canSubmit ? '#fff' : 'var(--ink-400)',
              fontSize: 13,
              fontWeight: 600,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              fontFamily: 'var(--font-sans)',
              transition: 'background-color 0.15s ease',
            }}
          >
            {submitting ? 'Procesando…' : BOTON[hara]}
          </button>
        </div>
      </div>
    </div>
  )
}

const paragraphStyle: React.CSSProperties = {
  fontSize: 14,
  color: 'var(--ink-700)',
  margin: '0 0 12px',
  lineHeight: 1.55,
}

const confirmLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--ink-700)',
  marginBottom: 6,
  marginTop: 6,
}

const codeChipStyle: React.CSSProperties = {
  background: 'var(--ink-100)',
  padding: '1px 6px',
  borderRadius: 4,
  fontFamily: 'var(--font-mono, monospace)',
  fontSize: 11.5,
  color: 'var(--ink-900)',
}

function closeButtonStyle(submitting: boolean): React.CSSProperties {
  return {
    width: 28,
    height: 28,
    borderRadius: 8,
    border: 'none',
    background: 'transparent',
    cursor: submitting ? 'not-allowed' : 'pointer',
    color: 'var(--ink-400)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  }
}
