import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trash2, X } from 'lucide-react'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { useToastStore } from '../../stores/toastStore'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import { formatApiError } from '../../utils/apiError'
import { purgarCachesDeLaApi } from '../../utils/sesionEnElDispositivo'
import Scrollable from '../ui/Scrollable'

/**
 * Supresión del historial: «Borrar todas mis conversaciones» (Ajustes → Mis
 * datos). Es la interfaz de `DELETE /users/me/messages`, el derecho de
 * supresión de la Ley 1581/2012 (art. 8 lit. e) que existía sin botón.
 *
 * El texto lo aprobó el PO el 2026-10-17 (decisión 39 del plan de cierre) y
 * no se reescribe sin pedírselo. Dice, antes de pedir nada, qué se borra, qué
 * se conserva y que no se puede deshacer (Decreto 1377/2013, art. 5). Pide
 * escribir CONFIRMAR, la palabra de borrar una conversación; borrar la cuenta
 * pide otra, ELIMINAR, porque son acciones distintas.
 *
 * Tras borrar, lo que el navegador guardó del historial se vacía (la caché
 * del service worker, el chat y la barra lateral en memoria), se avisa de
 * cuántas conversaciones fueron y se vuelve a Inicio.
 */

const SE_BORRA =
  'Se borran para siempre todas tus conversaciones con Mabel: los mensajes, el check-in del inicio y las valoraciones.'
const SE_CONSERVA =
  'Se quedan como están tu cuenta, tus preferencias y tu consentimiento. Los avisos de seguridad que se hayan registrado se conservan, sin la conversación.'

/** El aviso con el número de conversaciones, concordado. */
function avisoDeBorrado(borradas: number): string {
  if (borradas === 0) return 'No había conversaciones que borrar.'
  if (borradas === 1) return 'Se borró 1 conversación.'
  return `Se borraron ${borradas} conversaciones.`
}

interface DeleteHistoryModalProps {
  open: boolean
  onClose: () => void
  /** Se borró: quien lo hospeda cierra lo que tenga abierto (Ajustes). */
  onDeleted: () => void
}

export default function DeleteHistoryModal({ open, onClose, onDeleted }: DeleteHistoryModalProps) {
  // Diálogo de verdad: el foco entra, no se escapa con el tabulador y vuelve a
  // su sitio al cerrar. `pausado` mientras borra: Escape no cierra a media
  // petición, y el foco no se mueve.
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()
  const descripcionId = useId()
  const campoId = useId()
  const [confirmation, setConfirmation] = useState('')
  const [deleting, setDeleting] = useState(false)
  useDialogoModal(open, panelRef, onClose, deleting)

  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)

  // La palabra escrita en una apertura anterior no se queda esperando.
  useEffect(() => {
    if (open) setConfirmation('')
  }, [open])

  if (!open) return null

  const puedeBorrar = confirmation === 'CONFIRMAR' && !deleting

  async function handleDelete() {
    if (!puedeBorrar) return
    setDeleting(true)
    try {
      const { data } = await apiClient.delete('/users/me/messages', {
        data: { confirmation },
      })
      const borradas =
        typeof data?.affected_sessions === 'number' ? (data.affected_sessions as number) : 0
      // Lo que el navegador guardó del historial se va con él: la caché del
      // service worker y lo que el chat y la barra lateral tienen en memoria.
      await purgarCachesDeLaApi()
      useChatStore.setState({
        sessions: [],
        currentSession: null,
        messages: [],
        messagesSessionId: null,
        saludosPendientes: {},
        isStreaming: false,
        streamingText: '',
        riskDetected: false,
      })
      addToast({ type: 'success', message: avisoDeBorrado(borradas) })
      onDeleted()
      navigate('/home')
    } catch (e) {
      addToast({
        type: 'error',
        message: formatApiError(e, 'No pudimos borrar tus conversaciones. Inténtalo de nuevo.'),
      })
    } finally {
      setDeleting(false)
    }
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
        padding: 'var(--space-6)',
      }}
    >
      <div
        style={{ position: 'absolute', inset: 0 }}
        onClick={() => {
          if (!deleting) onClose()
        }}
        aria-hidden
      />
      <div
        ref={panelRef}
        className="scale-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={descripcionId}
        tabIndex={-1}
        style={{
          position: 'relative',
          background: 'var(--white)',
          border: '1px solid var(--ink-200)',
          borderRadius: 'var(--r-xl)',
          boxShadow: 'var(--shadow-xl)',
          width: 'min(100%, 480px)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={deleting}
          aria-label="Cerrar"
          style={{
            position: 'absolute',
            // Fuera del scroller: es cromo del diálogo, no contenido.
            zIndex: 1,
            top: 14,
            right: 14,
            width: 32,
            height: 32,
            borderRadius: 'var(--r-sm)',
            background: 'transparent',
            border: 'none',
            color: 'var(--ink-500)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: deleting ? 'not-allowed' : 'pointer',
          }}
          onMouseEnter={(e) => {
            if (!deleting) e.currentTarget.style.background = 'var(--ink-100)'
          }}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <X size={16} />
        </button>
        <Scrollable style={{ padding: 'var(--space-6) 26px' }}>
          <div
            style={{ display: 'flex', justifyContent: 'center', marginBottom: 'var(--space-3)' }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: 'var(--danger-50)',
                color: 'var(--danger-600)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Trash2 size={24} aria-hidden />
            </div>
          </div>

          <h2
            id={tituloId}
            style={{
              fontSize: 'var(--text-2xl)',
              fontWeight: 700,
              color: 'var(--ink-900)',
              margin: '0 0 var(--space-4)',
              textAlign: 'center',
              fontFamily: 'var(--font-sans)',
              letterSpacing: '-0.015em',
            }}
          >
            Borrar todas tus conversaciones
          </h2>

          {/* El texto va en tres párrafos —lo que se pierde, lo que queda y
              que no hay vuelta atrás— con las palabras que aprobó el PO. */}
          <div
            id={descripcionId}
            style={{
              fontSize: 'var(--text-base)',
              lineHeight: 1.55,
              color: 'var(--ink-700)',
              margin: '0 0 var(--space-5)',
            }}
          >
            <p style={{ margin: '0 0 var(--space-3)' }}>{SE_BORRA}</p>
            <p style={{ margin: '0 0 var(--space-3)' }}>{SE_CONSERVA}</p>
            <p style={{ margin: 0, fontWeight: 700, color: 'var(--danger-700)' }}>
              No se puede deshacer.
            </p>
          </div>

          <label
            htmlFor={campoId}
            style={{
              display: 'block',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              color: 'var(--ink-700)',
              marginBottom: 'var(--space-2)',
            }}
          >
            Escribe <strong>CONFIRMAR</strong> para continuar
          </label>
          <input
            id={campoId}
            type="text"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            disabled={deleting}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            style={{
              width: '100%',
              padding: '11px 14px',
              background: 'var(--white)',
              border: `1px solid ${confirmation ? 'var(--danger-600)' : 'var(--ink-200)'}`,
              borderRadius: 'var(--r-sm)',
              fontSize: 'var(--text-base)',
              color: 'var(--ink-900)',
              outline: 'none',
              fontFamily: 'var(--font-sans)',
              marginBottom: 'var(--space-4)',
              boxSizing: 'border-box',
            }}
          />

          <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={deleting}
              style={{
                flex: 1,
                padding: '11px 18px',
                background: 'transparent',
                color: 'var(--ink-700)',
                border: '1px solid var(--ink-300)',
                borderRadius: 'var(--r-sm)',
                fontSize: 'var(--text-sm)',
                fontWeight: 600,
                cursor: deleting ? 'not-allowed' : 'pointer',
                fontFamily: 'var(--font-sans)',
              }}
              onMouseEnter={(e) => {
                if (!deleting) e.currentTarget.style.background = 'var(--ink-100)'
              }}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={!puedeBorrar}
              style={{
                flex: 1,
                padding: '11px 18px',
                background: 'var(--danger-600)',
                color: 'var(--white)',
                // Apagado se atenúa, como el botón de eliminar la cuenta: un
                // control deshabilitado queda exento de contraste, pero así
                // se sigue sabiendo que es el de borrar.
                opacity: puedeBorrar ? 1 : 0.45,
                border: 'none',
                borderRadius: 'var(--r-sm)',
                fontSize: 'var(--text-sm)',
                fontWeight: 600,
                cursor: puedeBorrar ? 'pointer' : 'not-allowed',
                fontFamily: 'var(--font-sans)',
                boxShadow: puedeBorrar ? '0 4px 12px -3px rgba(220,38,38,0.35)' : 'none',
              }}
            >
              {deleting ? 'Borrando…' : 'Borrar todo'}
            </button>
          </div>
        </Scrollable>
      </div>
    </div>
  )
}
