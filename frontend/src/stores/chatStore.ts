import { create } from 'zustand'
import type { AxiosResponseHeaders } from 'axios'
import apiClient, { atenderErrorDeSesion } from '../api/client'
import { leerEvento } from '../api/eventosDelChat'
import {
  GREETING_REQUEST_TIMEOUT_SECONDS,
  READ_REQUEST_TIMEOUT_SECONDS,
} from '../constants/llmWait'
import { RECORDATORIO_DEL_SOS } from '../constants/recordatorioDelSos'
import { estadoDeError, formatApiError } from '../utils/apiError'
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
  /**
   * Sin historial, la firma que el servidor le puso a este turno. Con ella el
   * turno vuelve como `contexto` en el siguiente mensaje, y así Mabel recuerda
   * lo hablado sin que se guarde nada (`app/core/firma_de_turnos.py`). Vive
   * solo en memoria, nunca en `localStorage` ni en `sessionStorage`.
   */
  firma?: string | null
}

/**
 * Topes del contexto que se manda sin historial, por debajo de los del
 * servidor (`MAX_TURNOS_DE_CONTEXTO = 50` y `MAX_CARACTERES_POR_TURNO = 8000`
 * en `schemas/chat.py`): pasarse sería un 422 y costaría el mensaje. Los
 * turnos se mandan más recientes primero en importancia —se recortan los
 * viejos— y el servidor ajusta después a su ventana (`CONTEXT_WINDOW_SIZE`).
 */
export const MAX_TURNOS_DE_CONTEXTO = 40
export const MAX_CARACTERES_POR_TURNO = 8000

interface TurnoFirmado {
  role: string
  content: string
  firma: string
}

/** Los turnos firmados del hilo, dentro de los topes, para mandarlos como contexto. */
function contextoFirmado(hilo: Message[]): TurnoFirmado[] {
  return hilo
    .filter(
      (m): m is Message & { firma: string } =>
        typeof m.firma === 'string' &&
        m.firma.length > 0 &&
        (m.role === 'user' || m.role === 'assistant') &&
        m.content.length > 0 &&
        m.content.length <= MAX_CARACTERES_POR_TURNO,
    )
    .map((m) => ({ role: m.role, content: m.content, firma: m.firma }))
    .slice(-MAX_TURNOS_DE_CONTEXTO)
}

/**
 * El saludo que el servidor no guardó: `POST /sessions/{id}/greeting` con el
 * historial apagado responde con `id: null` (ver `GreetingResponse` en el
 * backend). Solo existe en la respuesta, así que recargar el hilo lo pierde.
 */
export interface SaludoSinGuardar {
  id: null
  role: string
  content: string
  created_at: string
  firma?: string | null
}

/**
 * ¿Es un saludo que solo existe en esta respuesta?
 *
 * Exige `id === null` explícito, no «sin id»: con historial el saludo trae su
 * id y se lee del hilo del servidor. Cualquier otra forma sigue por ese
 * camino, que es el de siempre.
 */
export function esSaludoSinGuardar(saludo: unknown): saludo is SaludoSinGuardar {
  if (typeof saludo !== 'object' || saludo === null) return false
  const s = saludo as Record<string, unknown>
  return s.id === null && typeof s.content === 'string' && s.content.length > 0
}

/**
 * El saludo no llegó: su stream terminó sin el evento del saludo, o con uno de
 * error. Las pantallas lo tratan como cualquier fallo del saludo: terminan la
 * espera y avisan (cambio `saludo-con-latido`).
 */
export class SaludoSinRespuesta extends Error {
  /**
   * El aviso que mandó el servidor con el fallo (`{"error": "…"}`), o `null`:
   * entonces cada pantalla da el suyo. Desde la tercera revisión de código
   * (2026-10-18), el servidor lo manda cuando el motor activo no está
   * configurado, porque ahí «escríbele un mensaje» sería falso: el mensaje
   * fallaría igual.
   */
  readonly aviso: string | null

  constructor(aviso: string | null = null) {
    super('El saludo no llegó: su stream terminó sin el saludo.')
    this.name = 'SaludoSinRespuesta'
    this.aviso = aviso
  }
}

/**
 * Lo que dice una pantalla cuando el saludo falla: con un 429 (R-4), cuánto
 * esperar; si el servidor mandó su aviso con el fallo, ese; si no, `porDefecto`,
 * el de la pantalla («Mabel no pudo iniciar el saludo…»).
 */
export function avisoDelSaludoFallido(error: unknown, porDefecto: string): string {
  if (estadoDeError(error) === 429) return formatApiError(error, porDefecto)
  if (error instanceof SaludoSinRespuesta && error.aviso) return error.aviso
  return porDefecto
}

/**
 * El saludo del cuerpo de `POST /sessions/{id}/greeting`.
 *
 * Desde el cambio `saludo-con-latido`, la respuesta es un stream de eventos: un
 * latido (`: keepalive`) cada 15 s mientras el modelo no responde, para que el
 * proxy no corte la espera de un arranque en frío, y un solo evento `data:` con
 * `{"greeting": …}`. Devuelve `greeting`: el saludo, o `null` si no hay saludo
 * que dar. Sin ese evento, o con uno de error, lanza `SaludoSinRespuesta`; si el
 * proveedor falló, el evento es `{"error": …}`, y su aviso viaja en el error.
 */
export function leerSaludoDelFlujo(cuerpo: unknown): unknown {
  let evento: unknown = null
  if (typeof cuerpo === 'string') {
    for (const linea of cuerpo.split('\n')) {
      if (!linea.startsWith('data: ')) continue
      try {
        evento = JSON.parse(linea.slice(6))
      } catch {
        // Una línea que no es JSON no es el evento del saludo.
      }
    }
  }
  if (typeof evento !== 'object' || evento === null || !('greeting' in evento)) {
    const aviso = (evento as { error?: unknown } | null)?.error
    throw new SaludoSinRespuesta(typeof aviso === 'string' && aviso.trim() ? aviso : null)
  }
  return (evento as { greeting: unknown }).greeting
}

/**
 * El cuerpo de la respuesta del saludo, antes de que lo vea nadie.
 *
 * El 200 es un stream de eventos y se queda como texto (`leerSaludoDelFlujo`).
 * Cualquier otra respuesta —el 404, el 403 o el 429— llega en JSON y se
 * descodifica: así el interceptor ve el `consent_status` de un 403 y
 * `formatApiError` lee el `detail` de un 429, como en el resto de la aplicación.
 */
function cuerpoDelSaludo(datos: unknown, cabeceras?: AxiosResponseHeaders): unknown {
  if (typeof datos !== 'string') return datos
  const tipo = String(cabeceras?.get('content-type') ?? '')
  if (!tipo.includes('json')) return datos
  try {
    return JSON.parse(datos)
  } catch {
    return datos
  }
}

/**
 * Pide el saludo de una conversación y devuelve `greeting`: el saludo, o `null`.
 *
 * Con axios, como el resto de la aplicación, y no con `fetch` como los
 * mensajes: no hace falta leer a trozos un solo evento, y así los errores pasan
 * por el interceptor (el 401 y el 403 de consentimiento). El cuerpo llega
 * entero al terminar el stream; los latidos ya hicieron su trabajo por el
 * camino, que es mantener viva la conexión.
 *
 * Con tope propio (`GREETING_REQUEST_TIMEOUT_SECONDS`): colgada, dejaba el cuadro
 * deshabilitado sin salida. Al vencer rechaza como cualquier fallo del saludo, y
 * la pantalla termina la espera y avisa.
 */
export async function pedirSaludo(
  sessionId: string,
  opts?: { voiceMode?: boolean },
): Promise<unknown> {
  const res = await apiClient.post(
    `/sessions/${sessionId}/greeting${opts?.voiceMode ? '?voice_mode=true' : ''}`,
    undefined,
    {
      responseType: 'text',
      transformResponse: [cuerpoDelSaludo],
      timeout: GREETING_REQUEST_TIMEOUT_SECONDS * 1000,
    },
  )
  return leerSaludoDelFlujo(res.data)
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
  /**
   * Saludos sin guardar que llegaron cuando ya se miraba otra conversación,
   * por conversación. El servidor los dio por dados y no los volverá a
   * generar, así que esperan aquí a que se cargue el hilo de la suya
   * (segunda validación de `flujo-del-estudiante`, C3). Solo en memoria:
   * nunca en `localStorage` ni en `sessionStorage`.
   */
  saludosPendientes: Record<string, Message>

  loadSessions: () => Promise<void>
  createSession: (opts?: {
    topicHint?: string
    checkinPayload?: Record<string, unknown>
  }) => Promise<CreateSessionResponse>
  loadSession: (sessionId: string) => Promise<Session>
  loadMessages: (sessionId: string) => Promise<void>
  /**
   * Añade al hilo en memoria el saludo que el servidor no guardó.
   *
   * Sin historial, `loadMessages` devuelve siempre una lista vacía: recargar
   * el hilo tras el saludo lo tiraba sin que nadie lo viera, y la siguiente
   * entrada lo volvía a pedir —una generación en GPU cada vez— (ARQ2-01).
   */
  anadirSaludoEnMemoria: (sessionId: string, saludo: SaludoSinGuardar) => void
  /**
   * Envía un mensaje. Con `reintento`, vuelve a pedir la respuesta de un turno
   * que se quedó sin ella (P01): el mensaje ya está en el hilo y no se añade otra
   * vez, y el servidor lo reconoce como el último turno y no lo guarda ni lo
   * repite en el contexto.
   */
  sendMessage: (
    sessionId: string,
    content: string,
    opts?: { voiceMode?: boolean; reintento?: boolean },
  ) => Promise<void>
  renameSession: (sessionId: string, titulo: string) => Promise<void>
  endSession: (sessionId: string) => Promise<void>
  loadPreferences: () => Promise<void>
  clearRisk: () => void
  /**
   * Deja el almacén como al entrar sin conversaciones: lo que tenía de ellas
   * (la lista, la que se mira, el hilo, los saludos pendientes, lo que se
   * estaba escribiendo o cargando…) vuelve a su valor inicial. Lo llama «Borrar
   * todas mis conversaciones» cuando el servidor ya las borró.
   *
   * Vacía TODO lo que el almacén declara, sin una lista de campos aquí: un campo
   * nuevo con datos de una conversación queda cubierto sin acordarse de
   * añadirlo. Lo único que sobrevive es `saveHistoryEnabled`, que es la
   * preferencia «guardar historial» y no un dato de ninguna conversación.
   * `stores/__pruebas__/vaciar-historial.test.ts` lo vigila campo por campo.
   */
  vaciarHistorial: () => void
}

/**
 * El turno se cerró sin respuesta de Mabel: el servidor recibió el mensaje, pero
 * cerró con un `error` (el proveedor falló, la respuesta se cortó o salió vacía), o
 * la conexión se cortó, a mitad o antes de empezar (entonces puede que no llegara:
 * «Reintentar» lo averigua con el servidor). `message` es el aviso entero, con el
 * recordatorio del botón SOS, y se muestra tal cual.
 */
export class TurnoSinRespuesta extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TurnoSinRespuesta'
  }
}

/**
 * Lo que se lee cuando la conexión se corta mientras llega la respuesta: el único
 * aviso de un turno sin respuesta que pone el cliente. Antes se veía el error del
 * navegador, en inglés («network error», «Load failed»).
 */
export const AVISO_DE_CONEXION_CORTADA = `Se cortó la conexión con Mabel y su respuesta no llegó. Vuelve a escribirle en un momento. ${RECORDATORIO_DEL_SOS}`

/**
 * El navegador abandonó la petición porque se sale de la página: ya no hay a quién
 * avisar. Nadie más aborta este `fetch`.
 */
function esUnAbandono(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === 'AbortError'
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
  saludosPendientes: {},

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
    // Con tope, y lo mismo el hilo: de las dos depende que el cuadro se libere.
    const res = await apiClient.get(`/sessions/${sessionId}`, {
      timeout: READ_REQUEST_TIMEOUT_SECONDS * 1000,
    })
    const session: Session = res.data
    set({ currentSession: session })
    return session
  },

  loadMessages: async (sessionId: string) => {
    set({ isLoadingMessages: true })
    try {
      const res = await apiClient.get(`/sessions/${sessionId}/messages`, {
        timeout: READ_REQUEST_TIMEOUT_SECONDS * 1000,
      })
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

      // El saludo sin guardar que llegó cuando se miraba otra conversación
      // (`anadirSaludoEnMemoria`): el servidor ya no lo volverá a dar, así
      // que va al hilo de la suya ahora que se carga. Se retira del mapa
      // siempre que se carga su hilo.
      const { [sessionId]: pendiente, ...otrosPendientes } = estado.saludosPendientes
      if (pendiente) set({ saludosPendientes: otrosPendientes })

      if (remotos.length === 0) {
        const enMemoria = sonDeEstaSesion ? estado.messages : []
        if (pendiente && !enMemoria.some((m) => m.id === pendiente.id)) {
          set({ messages: [pendiente, ...enMemoria], messagesSessionId: sessionId })
          return
        }
        if (enMemoria.length > 0) return
      }

      set({ messages: remotos, messagesSessionId: sessionId })
    } finally {
      set({ isLoadingMessages: false })
    }
  },

  anadirSaludoEnMemoria: (sessionId: string, saludo: SaludoSinGuardar) => {
    // Un id por conversación: si llegara dos veces, no se duplica.
    const mensaje: Message = {
      id: `saludo-${sessionId}`,
      role: 'assistant',
      content: saludo.content,
      created_at: saludo.created_at,
      // Con su firma vuelve como contexto en el primer mensaje: Mabel recuerda
      // cómo abrió la conversación.
      firma: typeof saludo.firma === 'string' ? saludo.firma : null,
    }

    // Mismo cuidado que `loadMessages`: el saludo tarda, y si para entonces el
    // estudiante ya abrió otra conversación, este no es de la que está mirando
    // y no puede pisar su hilo. Pero tampoco se tira: el servidor ya lo dio
    // por dado y no lo volverá a generar. Espera en memoria a que se cargue el
    // hilo de su conversación (segunda validación, C3).
    const { currentSession } = useChatStore.getState()
    if (currentSession && currentSession.id !== sessionId) {
      set((state) => ({
        saludosPendientes: { ...state.saludosPendientes, [sessionId]: mensaje },
      }))
      return
    }

    set((state) => {
      const previos = state.messagesSessionId === sessionId ? state.messages : []
      if (previos.some((m) => m.id === mensaje.id)) return {}
      // Delante: es el primer mensaje de la conversación, y el orden del hilo
      // es también el del contexto que el modelo recibe después.
      return { messages: [mensaje, ...previos], messagesSessionId: sessionId }
    })
  },

  sendMessage: async (
    sessionId: string,
    content: string,
    opts?: { voiceMode?: boolean; reintento?: boolean },
  ) => {
    // Sin historial, lo hablado solo existe aquí: los turnos firmados del
    // hilo viajan como `contexto` para que Mabel lo recuerde (2.bis del
    // diseño). Con historial no hay firmas y no se manda nada: la memoria es
    // la base. Se toma antes de añadir el mensaje nuevo, que aún no tiene
    // firma.
    const estado = useChatStore.getState()
    const hilo = estado.messagesSessionId === sessionId ? estado.messages : []
    const contexto = contextoFirmado(hilo)

    // Al reintentar (P01), el mensaje ya está en el hilo: el último del
    // estudiante, que se quedó sin respuesta. No se añade otra burbuja; la
    // respuesta, y la firma si llega, son de ese mismo mensaje.
    const yaEnElHilo = opts?.reintento
      ? [...hilo].reverse().find((m) => m.role === 'user' && m.content === content)
      : undefined
    // Y se dice qué respuesta es la última que ya se tiene: si la guardada es esa,
    // es de un mensaje anterior con el mismo texto («sí»), y este no llegó.
    const ultimaRespuesta = yaEnElHilo
      ? [...hilo].reverse().find((m) => m.role === 'assistant')
      : undefined

    // Optimistically add user message
    const userMsg: Message = yaEnElHilo ?? {
      id: `temp-${Date.now()}`,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    }
    set((state) => ({
      messages: yaEnElHilo ? state.messages : [...state.messages, userMsg],
      messagesSessionId: sessionId,
      isStreaming: true,
      streamingText: '',
    }))

    try {
      const token = localStorage.getItem('mabel_token')
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'
      let response: Response
      try {
        response = await fetch(`${baseUrl}/sessions/${sessionId}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            content,
            voice_mode: opts?.voiceMode ?? false,
            ...(contexto.length > 0 ? { contexto } : {}),
            ...(yaEnElHilo ? { reintento: true } : {}),
            ...(ultimaRespuesta ? { ultima_respuesta_conocida: ultimaRespuesta.id } : {}),
          }),
        })
      } catch (error) {
        // La red se cayó antes de empezar a responder. El mensaje se queda en el
        // hilo con su aviso y «Reintentar», en español y con el recordatorio del SOS;
        // antes el estudiante leía «Failed to fetch». Puede que no llegara al
        // servidor: al reintentar, él lo reconoce o lo trata como nuevo.
        throw esUnAbandono(error) ? error : new TurnoSinRespuesta(AVISO_DE_CONEXION_CORTADA)
      }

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
        // Al reintentar, el mensaje ya estaba antes de este envío y se queda.
        if (!yaEnElHilo) {
          set((state) => ({ messages: state.messages.filter((m) => m.id !== userMsg.id) }))
        }
        // Un error de sesión se atiende igual que en el resto de la
        // aplicación, que va por axios y su interceptor: con 401 lo que se
        // intentaba enviar queda como borrador y se avisa de la sesión
        // caducada; con 403 de consentimiento, a re-aceptar (A-6). Después
        // sigue el camino de siempre, para que la pantalla devuelva el texto
        // al cuadro.
        atenderErrorDeSesion(response.status, detalle, content)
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
      let pendiente = ''
      let llegoElCierre = false

      while (true) {
        let leido: ReadableStreamReadResult<Uint8Array>
        try {
          leido = await reader.read()
        } catch (error) {
          // La conexión se cortó mientras llegaba la respuesta: el mensaje sí
          // llegó al servidor, la respuesta no llegó aquí. El aviso es del
          // cliente, en español y con el recordatorio del SOS (B4); antes se
          // leía el error del navegador, en inglés.
          throw esUnAbandono(error) ? error : new TurnoSinRespuesta(AVISO_DE_CONEXION_CORTADA)
        }
        const { done, value } = leido
        if (done) break

        // Una lectura puede cortar una línea por la mitad: la última,
        // incompleta, espera a la siguiente. Partir cada lectura por su cuenta
        // perdía el trozo cortado —un pedazo de la respuesta, o el cierre
        // entero, con el indicador de «está escribiendo» encendido para
        // siempre—, y sin historial dejaba una firma que ya no cuadraba con el
        // texto (2026-09-26).
        pendiente += decoder.decode(value, { stream: true })
        const lines = pendiente.split('\n')
        pendiente = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const jsonStr = line.slice(6).trim()
          if (!jsonStr) continue

          try {
            // Cada evento, con su forma y su tipo del contrato (`api/eventosDelChat.ts`):
            // las mismas reglas con que este despacho lo leía antes de tener tipos.
            const leido = leerEvento(JSON.parse(jsonStr))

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

            if (leido?.tipo === 'riesgo') {
              // Riesgo detectado en el pre-filtro: abre el panel de crisis.
              // Se comprueba la conversación porque abrirlo por algo que se
              // escribió en otra, ya cerrada, es desconcertante justo en el
              // momento en que menos hay que desconcertar a nadie.
              if (enPantalla()) set({ riskDetected: true })
            } else if (leido?.tipo === 'texto') {
              accumulated += leido.evento.token
              if (enPantalla()) set({ streamingText: accumulated })
            } else if (leido?.tipo === 'cierre') {
              const data = leido.evento
              llegoElCierre = true
              // Sin historial, el cierre trae las firmas del turno: el mensaje
              // del estudiante y la respuesta vuelven con ellas como contexto
              // en el siguiente mensaje.
              const firmaUsuario =
                typeof data.firma_usuario === 'string' ? data.firma_usuario : null
              const assistantMsg: Message = {
                id: data.message_id || `done-${Date.now()}`,
                role: 'assistant',
                content: accumulated,
                created_at: new Date().toISOString(),
                firma: typeof data.firma_respuesta === 'string' ? data.firma_respuesta : null,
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
              // Riesgo en la respuesta: una clave (posfiltro) o la segunda capa,
              // que reconoce cuándo Mabel deriva a una línea de crisis aunque
              // ninguna clave haya casado (cambio `deteccion-en-dos-capas`). El
              // chat y el modo voz abren el panel SOS con esta misma señal.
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
                ...(suya
                  ? {
                      messages: [
                        ...state.messages.map((m) =>
                          m.id === userMsg.id && firmaUsuario ? { ...m, firma: firmaUsuario } : m,
                        ),
                        assistantMsg,
                      ],
                      ...updates,
                    }
                  : {}),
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
            } else if (leido?.tipo === 'error') {
              const data = leido.evento
              // Sin historial, el error de un turno sin respuesta trae la firma
              // del mensaje: el servidor lo recibió y lo filtró, y así vuelve
              // como contexto en el siguiente, como con historial, donde ya
              // estaba guardado (validación de `flujo-del-estudiante`, C5).
              const firmaUsuario =
                typeof data.firma_usuario === 'string' ? data.firma_usuario : null
              if (firmaUsuario) {
                set((state) => ({
                  messages: state.messages.map((m) =>
                    m.id === userMsg.id ? { ...m, firma: firmaUsuario } : m,
                  ),
                }))
              }
              if (enPantalla()) set({ streamingText: '', isStreaming: false })
              // El aviso del servidor ya es una frase entera, con el
              // recordatorio del SOS: se muestra tal cual.
              throw new TurnoSinRespuesta(data.error)
            } else if (leido?.tipo === 'firma') {
              // Sin historial, lo primero del stream es la firma del mensaje: si
              // la conexión se corta, el turno queda firmado igual que con el
              // `error` de arriba, y «Reintentar» no cuenta como mensaje nuevo ni
              // deja un segundo evento en la bandeja clínica.
              const firmaUsuario: string = leido.evento.firma_usuario
              set((state) => ({
                messages: state.messages.map((m) =>
                  m.id === userMsg.id ? { ...m, firma: firmaUsuario } : m,
                ),
              }))
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue
            throw e
          }
        }
      }

      // El stream terminó sin su cierre: la conexión se cortó sin avisar. Sin esto
      // el indicador de «está escribiendo» y el cuadro se quedaban como estaban.
      if (!llegoElCierre) throw new TurnoSinRespuesta(AVISO_DE_CONEXION_CORTADA)
    } catch (error) {
      // Mismo motivo que arriba: apagar el indicador de una conversación
      // que ya no se está mirando deja muda a la que sí.
      if (useChatStore.getState().messagesSessionId === sessionId) {
        set({ isStreaming: false, streamingText: '' })
      }
      if (esUnAbandono(error)) return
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

  vaciarHistorial: () => {
    const { saveHistoryEnabled } = useChatStore.getState()
    set({ ...useChatStore.getInitialState(), saveHistoryEnabled })
  },
}))
