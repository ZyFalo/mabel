import { create } from 'zustand'
import apiClient from '../api/client'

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

  loadSessions: () => Promise<void>
  createSession: (opts?: {
    topicHint?: string
    checkinPayload?: Record<string, unknown>
  }) => Promise<CreateSessionResponse>
  loadSession: (sessionId: string) => Promise<Session>
  loadMessages: (sessionId: string) => Promise<void>
  sendMessage: (
    sessionId: string,
    content: string,
    opts?: { voiceMode?: boolean },
  ) => Promise<void>
  endSession: (sessionId: string) => Promise<void>
  loadPreferences: () => Promise<void>
  clearRisk: () => void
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
    set((state) => ({ sessions: [session, ...state.sessions], currentSession: session }))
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
      // Se conserva lo que hay únicamente si es de ESTA misma sesión. Al
      // cambiar de conversación sí hay que vaciar, o se mezclarían dos.
      const estado = useChatStore.getState()
      const esLaMisma = estado.currentSession?.id === sessionId
      if (remotos.length === 0 && esLaMisma && estado.messages.length > 0) {
        return
      }

      set({ messages: remotos })
    } finally {
      set({ isLoadingMessages: false })
    }
  },

  sendMessage: async (
    sessionId: string,
    content: string,
    opts?: { voiceMode?: boolean },
  ) => {
    // Optimistically add user message
    const userMsg: Message = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    }
    set((state) => ({
      messages: [...state.messages, userMsg],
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
        throw new Error('Stream failed')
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
            if (data.risk_detected && !data.done) {
              // Pre-filter risk detected — trigger SOS
              set({ riskDetected: true })
            } else if (data.token) {
              accumulated += data.token
              set({ streamingText: accumulated })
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

              set((state) => ({
                ...state,
                messages: [...state.messages, assistantMsg],
                ...updates,
                // Se escribe en los dos sitios que muestran el nombre. Con
                // uno solo, la misma conversación se llamaría de dos formas
                // distintas en la misma pantalla: la cabecera lee de
                // `currentSession` y el historial lateral de `sessions`.
                ...(nombreNuevo
                  ? {
                      currentSession: state.currentSession
                        ? { ...state.currentSession, topic_hint: nombreNuevo }
                        : state.currentSession,
                      sessions: state.sessions.map((s) =>
                        s.id === sessionId ? { ...s, topic_hint: nombreNuevo } : s,
                      ),
                    }
                  : {}),
              }))
            } else if (data.error) {
              set({ streamingText: '', isStreaming: false })
              throw new Error(data.error)
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue
            throw e
          }
        }
      }
    } catch (error) {
      set({ isStreaming: false, streamingText: '' })
      throw error
    }
  },

  endSession: async (sessionId: string) => {
    await apiClient.patch(`/sessions/${sessionId}`, { action: 'end' })
    set((state) => ({
      currentSession: state.currentSession
        ? { ...state.currentSession, ended_at: new Date().toISOString() }
        : null,
      sessions: state.sessions.map((s) =>
        s.id === sessionId ? { ...s, ended_at: new Date().toISOString() } : s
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
