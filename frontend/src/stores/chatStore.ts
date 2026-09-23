import { create } from 'zustand'
import apiClient from '../api/client'
import { useToastStore } from './toastStore'

interface Session {
  id: string
  started_at: string
  ended_at: string | null
  topic_hint: string | null
  checkin_opt_in: boolean
  checkin_completed_at: string | null
  avatar_used: boolean
  checkin_payload?: Record<string, unknown> | null
  meta?: Record<string, unknown> | null
}

interface CreateSessionResponse extends Session {
  previous_session_closed: boolean
}

interface Message {
  id: string
  role: string
  content: string
  created_at: string
  safety_flags?: Record<string, unknown> | null
}

interface ChatState {
  sessions: Session[]
  currentSession: Session | null
  messages: Message[]
  isStreaming: boolean
  streamingText: string
  isLoadingSessions: boolean
  isLoadingMessages: boolean
  saveHistoryEnabled: boolean
  riskDetected: boolean
  /**
   * De qué conversación son los `messages` que hay ahora en memoria.
   *
   * No es lo mismo que `currentSession.id`: esa dice qué conversación se
   * está mirando, y cambia en cuanto se abre otra. Esta dice de quién es
   * el hilo cargado, y solo cambia cuando el hilo cambia. Confundir las
   * dos hacía que una conversación recién creada heredara los mensajes de
   * la anterior (reportado por el PO el 2026-09-15).
   */
  messagesSessionId: string | null

  loadSessions: () => Promise<void>
  createSession: (opts?: {
    topicHint?: string
    checkinPayload?: Record<string, unknown>
  }) => Promise<CreateSessionResponse>
  loadSession: (sessionId: string) => Promise<Session>
  loadMessages: (sessionId: string) => Promise<void>
  sendMessage: (sessionId: string, content: string, opts?: { voiceMode?: boolean }) => Promise<void>
  renameSession: (sessionId: string, titulo: string) => Promise<void>
  endSession: (sessionId: string) => Promise<void>
  loadPreferences: () => Promise<void>
  clearRisk: () => void
}

/**
 * El mensaje no llegó al servidor: lo rechazó antes de empezar a responder.
 * No se guardó, así que quien lo escribió puede reenviarlo tal cual.
 */
export class MensajeNoEnviado extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'MensajeNoEnviado'
    this.status = status
  }
}

export const useChatStore = create<ChatState>((set) => ({
  sessions: [],
  currentSession: null,
  messages: [],
  isStreaming: false,
  streamingText: '',
  isLoadingSessions: false,
  isLoadingMessages: false,
  saveHistoryEnabled: false,
  riskDetected: false,
  messagesSessionId: null,

  loadSessions: async () => {
    set({ isLoadingSessions: true })
    try {
      const res = await apiClient.get('/sessions')
      set({ sessions: res.data })
    } finally {
      set({ isLoadingSessions: false })
    }
  },

  createSession: async (opts?: {
    topicHint?: string
    checkinPayload?: Record<string, unknown>
  }) => {
    // Lazy session creation (2026-05-23): los callers pasan
    // `checkinPayload` cuando ya tienen el formulario completado,
    // de modo que la sesión nace con el check-in marcado en una
    // sola transacción (backend atómico). Si solo viene el primer
    // mensaje, se llama sin checkinPayload y la sesión nace
    // limpia para que el primer POST /messages la pueble.
    const body: Record<string, unknown> = {}
    if (opts?.topicHint) body.topic_hint = opts.topicHint
    if (opts?.checkinPayload && Object.keys(opts.checkinPayload).length > 0) {
      body.checkin_payload = opts.checkinPayload
    }
    const res = await apiClient.post('/sessions', body)
    const session: CreateSessionResponse = res.data
    // El hilo se vacía aquí, no al cargarlo: entre crear la sesión y
    // pedir sus mensajes hay un render, y sin esto ese render enseña la
    // conversación anterior dentro de la nueva.
    //
    // Y con él se va todo lo que era de la conversación anterior. El
    // indicador de «está escribiendo» sobre todo: si la respuesta previa
    // seguía en vuelo, ya no apagará el indicador al llegar —es de otra
    // conversación, y eso es justo lo que se acaba de arreglar—, así que
    // se quedaría encendido para siempre sobre un hilo vacío.
    // Al crear esta, el servidor cerró la que estuviera abierta —lo dice en
    // `previous_session_closed`—, pero la lista seguía pintándola «en curso»
    // hasta recargar: dos conversaciones activas a la vez. Visto en
    // producción el 2026-09-15.
    //
    // Se cierran TODAS las que la lista tenga abiertas, no solo la que se
    // estaba viendo: el servidor admite una sola conversación abierta por
    // estudiante, así que cualquier otra que la lista crea activa es una
    // fila vieja. Parchear únicamente `currentSession` dejaba «en curso»
    // una conversación que se había quedado abierta sin estar a la vista,
    // y así siguió apareciendo toda la sesión de trabajo (medido en
    // producción el 2026-09-17).
    const cerroAnterior =
      (session as { previous_session_closed?: boolean }).previous_session_closed === true
    const ahora = new Date().toISOString()
    set((state) => ({
      sessions: [
        session,
        ...state.sessions.map((s) =>
          cerroAnterior && !s.ended_at && s.id !== session.id ? { ...s, ended_at: ahora } : s,
        ),
      ],
      currentSession: session,
      messages: [],
      messagesSessionId: session.id,
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
    }))
    return session
  },

  loadSession: async (sessionId: string) => {
    const res = await apiClient.get(`/sessions/${sessionId}`)
    const session: Session = res.data
    set({ currentSession: session })
    return session
  },

  loadMessages: async (sessionId: string) => {
    set({ isLoadingMessages: true })
    try {
      const res = await apiClient.get(`/sessions/${sessionId}/messages`)
      const remotos: Message[] = res.data ?? []

      // Con el historial desactivado, el servidor NO guarda los mensajes
      // (`chat_service.send_message` solo persiste si `save_history`), así
      // que este endpoint devuelve siempre una lista vacía. Escribirla
      // encima borraba la conversación en curso, que solo vive aquí en
      // memoria: al pasar del chat al modo voz —o al revés— el hilo
      // aparecía vacío aunque se acabara de hablar con Mabel.
      //
      // Se conserva lo que hay únicamente si el hilo en memoria es de
      // ESTA misma sesión. Se compara contra `messagesSessionId` y no
      // contra `currentSession`, que para entonces ya apunta a la sesión
      // nueva: mirar ahí daba por buenos unos mensajes ajenos y los
      // arrastraba a la conversación recién abierta.
      const estado = useChatStore.getState()

      // Esta carga puede llegar tarde. `Chat.tsx` pide el saludo a Mabel al
      // entrar en una conversación con check-in hecho y recarga el hilo
      // cuando llega; si para entonces el estudiante ya abrió otra, lo que
      // vuelve es de una conversación que ya no está en pantalla, y
      // escribirlo la pisa. Se vio en producción: el saludo de la anterior
      // como única burbuja dentro de la recién creada.
      //
      // Se compara contra `currentSession` —lo que se está MIRANDO— y no
      // contra `messagesSessionId` —de quién es el hilo cargado—: al abrir
      // una conversación, `loadSession` ya apuntó `currentSession` a ella
      // mientras el hilo en memoria sigue siendo el anterior, que es justo
      // el caso en que sí hay que escribir.
      if (estado.currentSession && estado.currentSession.id !== sessionId) {
        return
      }

      const sonDeEstaSesion = estado.messagesSessionId === sessionId
      if (remotos.length === 0 && sonDeEstaSesion && estado.messages.length > 0) {
        return
      }

      set({ messages: remotos, messagesSessionId: sessionId })
    } finally {
      set({ isLoadingMessages: false })
    }
  },

  sendMessage: async (sessionId: string, content: string, opts?: { voiceMode?: boolean }) => {
    // Optimistically add user message
    const userMsg: Message = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    }
    set((state) => ({
      messages: [...state.messages, userMsg],
      messagesSessionId: sessionId,
      isStreaming: true,
      streamingText: '',
    }))

    try {
      const token = localStorage.getItem('mabel_token')
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'
      const response = await fetch(`${baseUrl}/sessions/${sessionId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ content, voice_mode: opts?.voiceMode ?? false }),
      })

      if (!response.ok || !response.body) {
        // El servidor lo rechazó antes de responder, así que no se guardó:
        // se quita de la lista para no aparentar que se envió. Y el aviso
        // lleva lo que dijo el servidor —un 429 dice cuánto esperar (R-4)—.
        // Hasta el 2026-09-23 salía «Stream failed», en inglés, ante
        // cualquier error.
        const detalle: unknown = await response
          .json()
          .then((cuerpo) => cuerpo?.detail)
          .catch(() => undefined)
        set((state) => ({ messages: state.messages.filter((m) => m.id !== userMsg.id) }))
        throw new MensajeNoEnviado(
          typeof detalle === 'string'
            ? detalle
            : 'No pudimos enviar tu mensaje. Inténtalo de nuevo.',
          response.status,
        )
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let accumulated = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const text = decoder.decode(value, { stream: true })
        const lines = text.split('\n')

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const jsonStr = line.slice(6).trim()
          if (!jsonStr) continue

          try {
            const data = JSON.parse(jsonStr)

            // ¿Sigue el estudiante mirando ESTA conversación?
            //
            // El modelo tarda segundos y la pantalla puede haber cambiado
            // mientras tanto: abrir una conversación nueva sin cerrar la
            // anterior deja la respuesta de la anterior viajando. Todo lo
            // que se escribe aquí abajo es estado compartido por toda la
            // aplicación, así que sin esta comprobación la respuesta vieja
            // aterrizaba en la conversación nueva —bajo el mensaje que el
            // estudiante acababa de escribir— y su nombre se colaba en la
            // cabecera. Visto en producción el 2026-09-15.
            const enPantalla = () => useChatStore.getState().messagesSessionId === sessionId

            if (data.risk_detected && !data.done) {
              // Riesgo detectado en el pre-filtro: abre el panel de crisis.
              // Se comprueba la conversación porque abrirlo por algo que se
              // escribió en otra, ya cerrada, es desconcertante justo en el
              // momento en que menos hay que desconcertar a nadie.
              if (enPantalla()) set({ riskDetected: true })
            } else if (data.token) {
              accumulated += data.token
              if (enPantalla()) set({ streamingText: accumulated })
            } else if (data.done) {
              const assistantMsg: Message = {
                id: data.message_id || `done-${Date.now()}`,
                role: 'assistant',
                content: accumulated,
                created_at: new Date().toISOString(),
              }
              const updates: Partial<ChatState> = {
                streamingText: '',
                isStreaming: false,
              }
              // El proveedor puede fallar DESPUÉS de haber mandado la
              // respuesta. El servidor conserva lo que llegó y lo cuenta en
              // `aviso`, dentro del cierre; antes viajaba como `error`, y al
              // verlo esta misma función borraba de la pantalla una respuesta
              // que el estudiante ya estaba leyendo. Medido en producción el
              // 2026-09-15 con un límite del proveedor alcanzado.
              if (typeof data.aviso === 'string' && data.aviso && enPantalla()) {
                useToastStore.getState().addToast({ type: 'info', message: data.aviso })
              }
              // Post-filter risk detected
              if (data.risk_detected) {
                updates.riskDetected = true
              }
              // Nombre de la conversación, puesto por Mabel tras el primer
              // intercambio. Viaja en el cierre del stream porque el backend
              // lo genera justo antes de emitirlo: sin esto la cabecera
              // seguiría diciendo «Conversación» y el historial lateral
              // mostrando la hora, hasta que el estudiante recargara la
              // página — comprobado en el navegador el 2026-09-14.
              const nombreNuevo =
                typeof data.topic_hint === 'string' && data.topic_hint ? data.topic_hint : null

              const suya = enPantalla()

              set((state) => ({
                ...state,
                // El mensaje y el indicador de «está escribiendo» solo si
                // esta conversación sigue en pantalla. Si no, el servidor
                // ya lo guardó (o no, porque el historial está apagado) y
                // reaparecerá al volver a ella; lo que no puede es
                // aparecer en otra.
                ...(suya ? { messages: [...state.messages, assistantMsg], ...updates } : {}),
                // Se escribe en los dos sitios que muestran el nombre. Con
                // uno solo, la misma conversación se llamaría de dos formas
                // distintas en la misma pantalla: la cabecera lee de
                // `currentSession` y el historial lateral de `sessions`.
                //
                // El historial se actualiza siempre, porque va por id y el
                // nombre es de esa conversación mire quien mire. La
                // cabecera solo si es la que se está viendo: es lo que
                // ponía el nombre de la conversación vieja encima de la
                // nueva.
                ...(nombreNuevo
                  ? {
                      currentSession:
                        state.currentSession?.id === sessionId
                          ? { ...state.currentSession, topic_hint: nombreNuevo }
                          : state.currentSession,
                      sessions: state.sessions.map((s) =>
                        s.id === sessionId ? { ...s, topic_hint: nombreNuevo } : s,
                      ),
                    }
                  : {}),
              }))
            } else if (data.error) {
              if (enPantalla()) set({ streamingText: '', isStreaming: false })
              throw new Error(data.error)
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue
            throw e
          }
        }
      }
    } catch (error) {
      // Mismo motivo que arriba: apagar el indicador de una conversación
      // que ya no se está mirando deja muda a la que sí.
      if (useChatStore.getState().messagesSessionId === sessionId) {
        set({ isStreaming: false, streamingText: '' })
      }
      throw error
    }
  },

  renameSession: async (sessionId: string, titulo: string) => {
    const limpio = titulo.trim()
    await apiClient.patch(`/sessions/${sessionId}`, { topic_hint: limpio })
    // Mismo reparto que el título que Mabel genera sola al cerrar el
    // primer turno: el listado se actualiza siempre porque va por id y el
    // nombre es de esa conversación la mire quien la mire; la cabecera,
    // solo si es la que se está viendo. Si se actualizara a ciegas,
    // renombrar desde la barra lateral pondría ese nombre encima de la
    // conversación abierta, que es otra.
    set((state) => ({
      currentSession:
        state.currentSession?.id === sessionId
          ? { ...state.currentSession, topic_hint: limpio }
          : state.currentSession,
      sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, topic_hint: limpio } : s)),
    }))
  },

  endSession: async (sessionId: string) => {
    await apiClient.patch(`/sessions/${sessionId}`, { action: 'end' })
    set((state) => ({
      currentSession: state.currentSession
        ? { ...state.currentSession, ended_at: new Date().toISOString() }
        : null,
      sessions: state.sessions.map((s) =>
        s.id === sessionId ? { ...s, ended_at: new Date().toISOString() } : s,
      ),
    }))
  },

  loadPreferences: async () => {
    try {
      const res = await apiClient.get('/preferences/me')
      set({ saveHistoryEnabled: res.data.save_history ?? false })
    } catch {
      set({ saveHistoryEnabled: false })
    }
  },

  clearRisk: () => {
    set({ riskDetected: false })
  },
}))
