import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  useChatStore,
  MensajeNoEnviado,
  MAX_CARACTERES_POR_TURNO,
  MAX_TURNOS_DE_CONTEXTO,
} from '../chatStore'
import apiClient, { atenderErrorDeSesion, setOnSessionExpired } from '../../api/client'
import { useToastStore } from '../toastStore'
import { leerBorrador } from '../../utils/sesionEnElDispositivo'

// El cliente HTTP se sustituye, pero las demás exportaciones del módulo son
// las reales: `atenderErrorDeSesion` y `setOnSessionExpired` son justo lo que
// la ruta `fetch` del chat comparte con el interceptor (A-6).
vi.mock('../../api/client', async () => {
  const real = await vi.importActual<typeof import('../../api/client')>('../../api/client')
  return {
    ...real,
    default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  }
})

/**
 * Con el historial desactivado, la conversación en curso solo existe en
 * memoria.
 *
 * `chat_service.send_message` únicamente persiste mensajes cuando
 * `save_history` está activo, así que para la mitad de los usuarios el
 * endpoint de mensajes devuelve SIEMPRE una lista vacía. Escribir esa
 * lista encima del estado borraba lo que se acababa de hablar, y se
 * manifestaba de dos formas que parecían defectos distintos:
 *
 *  - al pasar al modo voz, el panel de la conversación salía vacío;
 *  - al volver al chat, la vista creía que la sesión no tenía mensajes y
 *    mandaba al formulario de check-in inicial.
 *
 * Los dos los reportó el PO el 2026-09-15 y los dos son este mismo fallo.
 */
// Los saludos que esperan a su conversación viven en el mismo almacén que el
// resto: que no pasen de una prueba a otra.
beforeEach(() => {
  useChatStore.setState({ saludosPendientes: {} })
})

const mensaje = (id: string) => ({
  id,
  role: 'assistant' as const,
  content: 'Hola',
  created_at: new Date().toISOString(),
})

describe('loadMessages con el historial desactivado', () => {
  beforeEach(() => {
    useChatStore.setState({ messages: [], currentSession: null, messagesSessionId: null })
    vi.mocked(apiClient.get).mockReset()
  })

  it('conserva la conversación en curso cuando el servidor no guarda nada', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never)
    useChatStore.setState({
      messages: [mensaje('m1'), mensaje('m2')],
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
    })

    await useChatStore.getState().loadMessages('s1')

    expect(
      useChatStore.getState().messages.map((m) => m.id),
      'la conversación en memoria es lo único que hay: no puede borrarse',
    ).toEqual(['m1', 'm2'])
  })

  it('SÍ vacía al cambiar de conversación', () => {
    // El caso opuesto, y es igual de importante: si se conservaran los
    // mensajes al cambiar de sesión, se mezclarían dos conversaciones.
    //
    // `currentSession` es ya la nueva y el hilo en memoria todavía el de
    // antes, que es como llega aquí el flujo real: `Chat.tsx` llama a
    // `loadSession` —que apunta `currentSession`— antes de pedir el hilo.
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never)
    useChatStore.setState({
      messages: [mensaje('m1')],
      currentSession: { id: 'OTRA-SESION' } as never,
      messagesSessionId: 's1',
    })

    return useChatStore
      .getState()
      .loadMessages('OTRA-SESION')
      .then(() => {
        expect(useChatStore.getState().messages).toEqual([])
      })
  })

  it('cuando el servidor sí tiene mensajes, manda el servidor', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: [mensaje('remoto')] } as never)
    useChatStore.setState({
      messages: [mensaje('viejo')],
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
    })

    await useChatStore.getState().loadMessages('s1')

    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(['remoto'])
  })
})

/**
 * Una conversación nueva empieza vacía. Siempre.
 *
 * El PO lo reportó el 2026-09-15: «inicio una nueva conversación sin haber
 * finalizado la anterior, esta se finaliza pero el chat de mi nueva
 * conversación es la del chat que se finalizó».
 *
 * Es una regresión del arreglo de arriba. Aquel guard preguntaba «¿es la
 * misma sesión?» mirando `currentSession`, y `createSession` ya había
 * apuntado `currentSession` a la sesión NUEVA antes de que el chat pidiera
 * sus mensajes. Así que el guard respondía «sí, es la misma» sobre unos
 * mensajes que pertenecían a la conversación anterior, y los dejaba ahí.
 *
 * `currentSession` dice qué conversación se está mirando; no dice de quién
 * son los mensajes que hay en memoria. Hacía falta un dato aparte, y es
 * `messagesSessionId`.
 *
 * El daño no era solo cosmético: `Chat.tsx` decide si Mabel tiene que
 * saludar comprobando si el hilo está vacío, de modo que la sesión nueva
 * heredaba la conversación ajena Y nacía muda.
 */
describe('una conversación nueva empieza vacía', () => {
  beforeEach(() => {
    useChatStore.setState({ messages: [], currentSession: null, messagesSessionId: null })
    vi.mocked(apiClient.get).mockReset()
    vi.mocked(apiClient.post).mockReset()
  })

  it('no hereda los mensajes de la conversación anterior', async () => {
    // El estudiante venía hablando en `vieja`.
    useChatStore.setState({
      messages: [mensaje('de-la-vieja')],
      currentSession: { id: 'vieja' } as never,
      messagesSessionId: 'vieja',
    })

    // Pulsa «nueva conversación»: el backend cierra la anterior y abre otra.
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: 'nueva', previous_session_closed: true },
    } as never)
    await useChatStore.getState().createSession()

    // El chat pide el hilo de la nueva, que por supuesto está vacío.
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never)
    await useChatStore.getState().loadMessages('nueva')

    expect(
      useChatStore.getState().messages,
      'la conversación anterior no puede reaparecer dentro de la nueva',
    ).toEqual([])
  })

  it('crear una sesión vacía el hilo en el acto, sin esperar a la carga', async () => {
    // Importa para que no se vea un parpadeo de la conversación anterior
    // mientras la nueva carga.
    useChatStore.setState({
      messages: [mensaje('de-la-vieja')],
      currentSession: { id: 'vieja' } as never,
      messagesSessionId: 'vieja',
    })
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: 'nueva', previous_session_closed: true },
    } as never)

    await useChatStore.getState().createSession()

    expect(useChatStore.getState().messages).toEqual([])
    expect(useChatStore.getState().messagesSessionId).toBe('nueva')
  })
})

/**
 * Lo que responde una conversación no puede aterrizar en otra.
 *
 * Segundo acto del fallo de arriba, y el que de verdad lo explica. Cuando
 * se abre una conversación nueva sin cerrar la anterior, la respuesta de
 * la anterior puede seguir viajando: el modelo tarda segundos, y la
 * pantalla ya cambió. Al llegar, `sendMessage` escribía en el estado sin
 * preguntar de quién era ese estado, y todo lo suyo caía en la
 * conversación nueva: la respuesta bajo el mensaje recién escrito, el
 * nombre de la conversación vieja en la cabecera, el indicador de «está
 * escribiendo» apagándose antes de tiempo.
 *
 * Probado en producción el 2026-09-15: de tres intentos, uno mostró la
 * respuesta de la conversación anterior bajo el mensaje nuevo y otro se
 * quedó sin respuesta visible, aunque el servidor la había guardado bien
 * en las dos. Por eso el escenario se reproduce aquí completo —stream en
 * vuelo mientras se cambia de conversación— y no por partes.
 */
describe('una respuesta tardía no se cuela en otra conversación', () => {
  beforeEach(() => {
    useChatStore.setState({
      messages: [],
      currentSession: null,
      messagesSessionId: null,
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      sessions: [],
    })
    vi.mocked(apiClient.get).mockReset()
    vi.mocked(apiClient.post).mockReset()
  })

  /** Un stream SSE que emite cuando se le dice, no cuando quiere. */
  function streamControlado() {
    let mando!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        mando = controller
      },
    })
    return {
      stream,
      emitir: (linea: string) => mando.enqueue(new TextEncoder().encode(`data: ${linea}\n\n`)),
      cerrar: () => mando.close(),
    }
  }

  it('la respuesta de la conversación vieja no aparece en la nueva', async () => {
    const { stream, emitir, cerrar } = streamControlado()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, body: stream } as unknown as Response),
    )

    // El estudiante está hablando en `vieja` y Mabel empieza a contestar.
    useChatStore.setState({
      currentSession: { id: 'vieja' } as never,
      messagesSessionId: 'vieja',
      messages: [],
    })
    const enVuelo = useChatStore.getState().sendMessage('vieja', 'hola')
    await Promise.resolve()

    // Antes de que llegue la respuesta, abre una conversación nueva.
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: 'nueva', previous_session_closed: true },
    } as never)
    await useChatStore.getState().createSession()

    // Ahora sí contesta Mabel… pero a la conversación que ya se dejó atrás.
    emitir(JSON.stringify({ token: 'Sobre tu agotamiento…' }))
    emitir(
      JSON.stringify({ done: true, message_id: 'm-vieja', topic_hint: 'Agotamiento académico' }),
    )
    cerrar()
    await enVuelo

    const estado = useChatStore.getState()
    expect(estado.messages, 'la respuesta de la conversación anterior se coló en la nueva').toEqual(
      [],
    )
    expect(
      estado.currentSession?.topic_hint,
      'la cabecera acabó con el nombre de la conversación anterior',
    ).toBeUndefined()
  })

  it('el texto que va llegando tampoco se pinta en la conversación nueva', async () => {
    const { stream, emitir, cerrar } = streamControlado()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, body: stream } as unknown as Response),
    )

    useChatStore.setState({
      currentSession: { id: 'vieja' } as never,
      messagesSessionId: 'vieja',
      messages: [],
    })
    const enVuelo = useChatStore.getState().sendMessage('vieja', 'hola')
    await Promise.resolve()

    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: 'nueva', previous_session_closed: true },
    } as never)
    await useChatStore.getState().createSession()

    emitir(JSON.stringify({ token: 'texto de la vieja' }))
    await Promise.resolve()
    await Promise.resolve()

    expect(
      useChatStore.getState().streamingText,
      'se está escribiendo la respuesta de otra conversación',
    ).toBe('')

    cerrar()
    await enVuelo.catch(() => {})
  })

  it('en la MISMA conversación todo sigue llegando, claro', async () => {
    // El contrapunto: sin esto, el arreglo podría ser «no escribir nunca».
    const { stream, emitir, cerrar } = streamControlado()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, body: stream } as unknown as Response),
    )

    useChatStore.setState({
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
      messages: [],
      sessions: [{ id: 's1' } as never],
    })
    const enVuelo = useChatStore.getState().sendMessage('s1', 'hola')
    await Promise.resolve()

    emitir(JSON.stringify({ token: 'Hola, ' }))
    emitir(JSON.stringify({ token: 'te escucho.' }))
    emitir(JSON.stringify({ done: true, message_id: 'm1', topic_hint: 'Primer contacto' }))
    cerrar()
    await enVuelo

    const estado = useChatStore.getState()
    expect(estado.messages.map((m) => m.content)).toEqual(['hola', 'Hola, te escucho.'])
    expect(estado.currentSession?.topic_hint).toBe('Primer contacto')
  })
})

describe('una conversación nueva no arrastra el estado de la anterior', () => {
  it('el indicador de «está escribiendo» no se queda encendido', async () => {
    // La otra cara del arreglo de arriba. Como la respuesta tardía ya no
    // toca el estado de una conversación que no es la suya, tampoco apaga
    // el indicador: si no se apagara aquí, la conversación nueva nacería
    // con Mabel «escribiendo» eternamente sobre un hilo vacío.
    useChatStore.setState({
      currentSession: { id: 'vieja' } as never,
      messagesSessionId: 'vieja',
      isStreaming: true,
      streamingText: 'a medio escribir',
      riskDetected: true,
      messages: [],
      sessions: [],
    })
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: 'nueva', previous_session_closed: true },
    } as never)

    await useChatStore.getState().createSession()

    const estado = useChatStore.getState()
    expect(estado.isStreaming).toBe(false)
    expect(estado.streamingText).toBe('')
    expect(estado.riskDetected, 'el panel de crisis de otra conversación seguiría abierto').toBe(
      false,
    )
  })
})

/**
 * Cargar el hilo de una conversación no puede pintarlo sobre otra.
 *
 * El tercer camino al mismo síntoma, y el que se escapó a los dos arreglos
 * anteriores. Al entrar en una conversación con check-in hecho, `Chat.tsx`
 * pide el saludo a Mabel y, cuando llega, recarga el hilo con
 * `loadMessages(id)`. Ese `id` es el de la conversación de la que se salió;
 * si el estudiante ya abrió otra, la respuesta llega tarde y se escribe
 * donde no debe.
 *
 * El guard de arriba solo miraba el caso de BORRAR —«no vacíes el hilo en
 * curso»— y dejaba pasar el de ESCRIBIR. Reproducido contra producción el
 * 2026-09-15: el saludo de la conversación anterior apareció como única
 * burbuja dentro de la conversación recién creada.
 *
 * Aquí se compara contra `currentSession`, que es lo que se está MIRANDO,
 * y no contra `messagesSessionId`, que es de quién es el hilo cargado: al
 * abrir una conversación, `loadSession` ya apuntó `currentSession` a ella
 * mientras el hilo en memoria sigue siendo el anterior, que es justo el
 * caso en que sí hay que escribir.
 */
describe('cargar un hilo no puede pisar la conversación que se está viendo', () => {
  beforeEach(() => {
    useChatStore.setState({
      messages: [],
      currentSession: null,
      messagesSessionId: null,
      sessions: [],
    })
    vi.mocked(apiClient.get).mockReset()
  })

  it('un saludo que llega tarde no aparece en la conversación nueva', async () => {
    useChatStore.setState({
      currentSession: { id: 'nueva' } as never,
      messagesSessionId: 'nueva',
      messages: [{ ...mensaje('de-la-nueva'), role: 'user', content: 'quiero aprender piano' }],
    })
    // El saludo de la conversación ANTERIOR, que iba en camino.
    vi.mocked(apiClient.get).mockResolvedValue({ data: [mensaje('saludo-viejo')] } as never)

    await useChatStore.getState().loadMessages('vieja')

    expect(
      useChatStore.getState().messages.map((m) => m.id),
      'el saludo de la conversación anterior se pintó en la nueva',
    ).toEqual(['de-la-nueva'])
    expect(useChatStore.getState().messagesSessionId).toBe('nueva')
  })

  it('abrir una conversación sí carga su hilo, claro', async () => {
    // El contrapunto: al abrir una conversación, `currentSession` ya es
    // ella y el hilo en memoria todavía es el de antes. Ese es el caso
    // normal y tiene que seguir funcionando.
    useChatStore.setState({
      currentSession: { id: 'abierta' } as never,
      messagesSessionId: 'otra-anterior',
      messages: [mensaje('de-otra')],
    })
    vi.mocked(apiClient.get).mockResolvedValue({ data: [mensaje('suyo')] } as never)

    await useChatStore.getState().loadMessages('abierta')

    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(['suyo'])
    expect(useChatStore.getState().messagesSessionId).toBe('abierta')
  })
})

/**
 * Dos conversaciones «en curso» a la vez.
 *
 * Al crear una conversación, el servidor cierra la anterior y lo anuncia en
 * `previous_session_closed`. La lista lateral no se enteraba: seguía pintando
 * la anterior como activa hasta recargar la página. Medido en producción el
 * 2026-09-15, en escritorio y en tableta.
 */
describe('crear una conversación cierra la anterior en la lista', () => {
  const sesion = (id: string, ended: string | null) =>
    ({
      id,
      started_at: '2026-09-17T10:00:00Z',
      ended_at: ended,
      topic_hint: null,
    }) as never

  beforeEach(() => {
    useChatStore.setState({
      sessions: [],
      currentSession: null,
      messages: [],
      messagesSessionId: null,
    })
    vi.mocked(apiClient.post).mockReset()
  })

  it('la anterior deja de estar en curso en cuanto nace la nueva', async () => {
    const anterior = sesion('vieja', null)
    useChatStore.setState({ sessions: [anterior], currentSession: anterior })
    vi.mocked(apiClient.post).mockResolvedValue({
      data: {
        id: 'nueva',
        started_at: '2026-09-17T10:05:00Z',
        ended_at: null,
        topic_hint: null,
        previous_session_closed: true,
      },
    } as never)

    await useChatStore.getState().createSession()

    const lista = useChatStore.getState().sessions
    expect(lista[0].id).toBe('nueva')
    const vieja = lista.find((s) => s.id === 'vieja')
    expect(vieja?.ended_at, 'la anterior seguía apareciendo en curso').not.toBeNull()
  })

  it('cierra también una que estaba abierta sin estar a la vista', async () => {
    // Medido en producción el 2026-09-17: la lista mostró dos «en curso»
    // durante toda la sesión de trabajo porque la conversación abierta no era
    // la que se estaba viendo, y el parche solo miraba a `currentSession`.
    const vista = sesion('vista', null)
    const olvidada = sesion('olvidada', null)
    useChatStore.setState({ sessions: [vista, olvidada], currentSession: vista })
    vi.mocked(apiClient.post).mockResolvedValue({
      data: {
        id: 'nueva',
        started_at: '2026-09-17T10:05:00Z',
        ended_at: null,
        topic_hint: null,
        previous_session_closed: true,
      },
    } as never)

    await useChatStore.getState().createSession()

    const lista = useChatStore.getState().sessions
    const abiertas = lista.filter((s) => !s.ended_at).map((s) => s.id)
    expect(abiertas, 'quedó más de una conversación en curso').toEqual(['nueva'])
  })

  it('si el servidor no cerró nada, no se inventa un cierre', async () => {
    const anterior = sesion('vieja', null)
    useChatStore.setState({ sessions: [anterior], currentSession: anterior })
    vi.mocked(apiClient.post).mockResolvedValue({
      data: {
        id: 'nueva',
        started_at: '2026-09-17T10:05:00Z',
        ended_at: null,
        topic_hint: null,
        previous_session_closed: false,
      },
    } as never)

    await useChatStore.getState().createSession()

    const vieja = useChatStore.getState().sessions.find((s) => s.id === 'vieja')
    expect(vieja?.ended_at, 'se cerró una conversación que el servidor no cerró').toBeNull()
  })
})

/**
 * El proveedor falla DESPUÉS de mandar la respuesta.
 *
 * Medido en producción el 2026-09-15: llegó una respuesta completa y justo
 * detrás un `{"error": "...límite del proveedor alcanzado..."}`. Esta misma
 * función borraba `streamingText` al ver el error, así que el estudiante veía
 * la respuesta entera, la veía desaparecer, y se quedaba con su mensaje sin
 * contestar. Ahora el servidor conserva lo que llegó y cuenta el fallo como
 * `aviso` dentro del cierre.
 */
describe('un cierre con aviso conserva la respuesta', () => {
  function streamDeRespuesta() {
    let mando!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        mando = controller
      },
    })
    return {
      stream,
      emitir: (linea: string) => mando.enqueue(new TextEncoder().encode(`data: ${linea}\n\n`)),
      cerrar: () => mando.close(),
    }
  }

  beforeEach(() => {
    useChatStore.setState({
      messages: [],
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
      isStreaming: false,
      streamingText: '',
    })
  })

  it('el texto se queda en el hilo y el fallo se cuenta en una viñeta', async () => {
    const aviso = vi.spyOn(useToastStore.getState(), 'addToast')
    const { stream, emitir, cerrar } = streamDeRespuesta()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, body: stream } as unknown as Response),
    )

    const enVuelo = useChatStore.getState().sendMessage('s1', 'hola')
    await Promise.resolve()
    emitir('{"token": "Te escucho."}')
    emitir('{"done": true, "message_id": null, "aviso": "Mabel necesita una pausa breve."}')
    cerrar()
    await enVuelo

    const hilo = useChatStore.getState().messages
    const ultimo = hilo[hilo.length - 1]
    expect(ultimo?.role, 'la respuesta no llegó al hilo').toBe('assistant')
    expect(ultimo?.content, 'se perdió la respuesta que el estudiante ya estaba leyendo').toBe(
      'Te escucho.',
    )
    expect(aviso).toHaveBeenCalledWith({
      type: 'info',
      message: 'Mabel necesita una pausa breve.',
    })
    expect(useChatStore.getState().isStreaming).toBe(false)
    aviso.mockRestore()
  })
})

describe('un mensaje que el servidor rechaza antes de responder (R-4)', () => {
  const DETALLE =
    'Estás escribiendo muy seguido. Espera 30 segundos y vuelve a intentarlo. Si necesitas ayuda ahora mismo, pulsa el botón SOS.'

  beforeEach(() => {
    useChatStore.setState({
      messages: [],
      currentSession: null,
      messagesSessionId: 's1',
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      sessions: [],
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  function responde(json: () => Promise<unknown>) {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue({ ok: false, status: 429, body: null, json } as unknown as Response),
    )
  }

  it('dice lo que dijo el servidor, y no «Stream failed»', async () => {
    responde(() => Promise.resolve({ detail: DETALLE }))

    const envio = useChatStore.getState().sendMessage('s1', 'hola')

    await expect(envio).rejects.toBeInstanceOf(MensajeNoEnviado)
    await expect(envio).rejects.toThrow(DETALLE)
  })

  it('quita el mensaje de la lista: no llegó, y no puede aparentar que sí', async () => {
    responde(() => Promise.resolve({ detail: DETALLE }))

    await useChatStore
      .getState()
      .sendMessage('s1', 'hola')
      .catch(() => undefined)

    expect(useChatStore.getState().messages).toEqual([])
    expect(useChatStore.getState().isStreaming).toBe(false)
  })

  it('sin un detalle legible, un aviso en español', async () => {
    responde(() => Promise.reject(new Error('no es JSON')))

    await expect(useChatStore.getState().sendMessage('s1', 'hola')).rejects.toThrow(
      'No pudimos enviar tu mensaje. Inténtalo de nuevo.',
    )
  })
})

/**
 * El token caduca justo al enviar (A-6).
 *
 * El envío del chat va por `fetch` y no por axios —consume el stream—, así que
 * el interceptor de `api/client.ts` no lo veía: con un 401 el estudiante
 * perdía lo que había escrito y no se enteraba de que la sesión había caducado,
 * y con un 403 de consentimiento no se le mandaba a re-aceptar. Ahora las dos
 * rutas comparten `atenderErrorDeSesion`.
 */
describe('un error de sesión al enviar se atiende como en el resto de la aplicación', () => {
  const aviso = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('mabel_token', 'token-caducado')
    localStorage.setItem('mabel_user', '{"id":"u1"}')
    aviso.mockReset()
    setOnSessionExpired(aviso)
    useChatStore.setState({
      messages: [],
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      sessions: [],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function responde(status: number, detail: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status,
        body: null,
        json: () => Promise.resolve({ detail }),
      } as unknown as Response),
    )
  }

  async function caducaAlEnviar(opts?: { voiceMode?: boolean }) {
    responde(401, 'Token expirado')
    const envio = useChatStore.getState().sendMessage('s1', 'lo que estaba escribiendo', opts)
    await expect(envio).rejects.toBeInstanceOf(MensajeNoEnviado)

    expect(
      leerBorrador('u1'),
      'con 401 el texto que se intentaba enviar no quedó como borrador de su cuenta',
    ).toBe('lo que estaba escribiendo')
    expect(localStorage.getItem('mabel_token'), 'el token caducado sigue guardado').toBeNull()
    expect(localStorage.getItem('mabel_user')).toBeNull()
    expect(aviso, 'no se abrió el aviso de sesión caducada').toHaveBeenCalledTimes(1)
    expect(useChatStore.getState().messages, 'el mensaje aparece como enviado').toEqual([])
  }

  it('con 401 guarda el borrador y avisa de la sesión caducada', async () => {
    await caducaAlEnviar()
  })

  it('con 401 en modo voz también', async () => {
    await caducaAlEnviar({ voiceMode: true })
  })

  it('con 403 de consentimiento manda a re-aceptar', async () => {
    vi.useFakeTimers()
    const destino = { pathname: '/session/s1/chat', href: '/session/s1/chat' }
    vi.stubGlobal('location', destino)
    responde(403, { message: 'Consentimiento requerido', consent_status: 'outdated' })

    const envio = useChatStore.getState().sendMessage('s1', 'hola')
    await expect(envio).rejects.toBeInstanceOf(MensajeNoEnviado)
    vi.advanceTimersByTime(0)

    expect(destino.href, 'no se mandó a re-aceptar el consentimiento').toBe('/consent-required')
    expect(
      localStorage.getItem('mabel_token'),
      'un 403 de consentimiento no caduca la sesión',
    ).toBe('token-caducado')
    expect(aviso).not.toHaveBeenCalled()
    // La redirección se rearma a los 5 s: se deja rearmada para la siguiente.
    vi.advanceTimersByTime(5000)
  })

  // El diseño lo daba por comprobado aquí y no lo estaba (validación, D7): el
  // envío y otra petición de la aplicación caducan a la vez. La otra pasa por
  // el interceptor de axios, que llama a la misma función sin texto que
  // guardar; da igual cuál llegue antes.
  it.each([
    ['la otra petición llega antes', 'antes'],
    ['la otra petición llega después', 'despues'],
  ] as const)('dos 401 a la vez no se pisan: %s', async (_d, orden) => {
    const destino = { pathname: '/session/s1/chat', href: '/session/s1/chat' }
    vi.stubGlobal('location', destino)
    responde(401, 'Token expirado')

    if (orden === 'antes') atenderErrorDeSesion(401, 'Token expirado')
    const envio = useChatStore.getState().sendMessage('s1', 'lo que estaba escribiendo')
    await expect(envio).rejects.toBeInstanceOf(MensajeNoEnviado)
    if (orden === 'despues') atenderErrorDeSesion(401, 'Token expirado')

    expect(
      leerBorrador('u1'),
      'el otro 401 se llevó el borrador del mensaje que se estaba enviando',
    ).toBe('lo que estaba escribiendo')
    expect(localStorage.getItem('mabel_token')).toBeNull()
    // El mismo aviso, abierto dos veces: `App.tsx` pone un estado a `true`,
    // así que sigue siendo un solo modal, y nadie salta a /login por detrás.
    expect(aviso).toHaveBeenCalledTimes(2)
    expect(destino.href, 'un 401 se saltó el aviso y mandó a /login').toBe('/session/s1/chat')
  })

  it('un 403 que no es de consentimiento no redirige ni caduca nada', async () => {
    const destino = { pathname: '/session/s1/chat', href: '/session/s1/chat' }
    vi.stubGlobal('location', destino)
    responde(403, 'Acceso denegado')

    await expect(useChatStore.getState().sendMessage('s1', 'hola')).rejects.toThrow(
      'Acceso denegado',
    )

    expect(destino.href).toBe('/session/s1/chat')
    expect(localStorage.getItem('mabel_token')).toBe('token-caducado')
    expect(localStorage.getItem('mabel_draft')).toBeNull()
  })
})

/**
 * Sin historial, la conversación abierta tiene memoria (2.bis del diseño).
 *
 * El servidor no guarda nada, así que lo hablado solo existe en el hilo en
 * memoria. Cada turno llega firmado por el servidor —el del estudiante y la
 * respuesta en el cierre del stream, el saludo en su respuesta— y el cliente
 * los devuelve como `contexto` con el siguiente mensaje. Las firmas viven
 * solo en memoria: nunca en `localStorage` ni en `sessionStorage`.
 */
describe('sin historial, los turnos firmados viajan como contexto', () => {
  function streamControlado() {
    let mando!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        mando = controller
      },
    })
    const codificar = (texto: string) => new TextEncoder().encode(texto)
    return {
      stream,
      emitir: (linea: string) => mando.enqueue(codificar(`data: ${linea}\n\n`)),
      emitirCrudo: (texto: string) => mando.enqueue(codificar(texto)),
      cerrar: () => mando.close(),
    }
  }

  /** Cada `fetch` responde con su propio stream; guarda los cuerpos enviados. */
  function servidor() {
    const cuerpos: Record<string, unknown>[] = []
    const streams: ReturnType<typeof streamControlado>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        cuerpos.push(JSON.parse(String(init.body)))
        const s = streamControlado()
        streams.push(s)
        return Promise.resolve({ ok: true, body: s.stream } as unknown as Response)
      }),
    )
    return { cuerpos, streams }
  }

  const firmado = (id: string, role: string, content: string, firma: string) => ({
    id,
    role,
    content,
    firma,
    created_at: new Date().toISOString(),
  })

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    useChatStore.setState({
      messages: [],
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      sessions: [],
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('guarda en memoria las firmas del cierre', async () => {
    const { streams } = servidor()

    const envio = useChatStore.getState().sendMessage('s1', 'Dormí poco')
    await Promise.resolve()
    streams[0].emitir(JSON.stringify({ token: 'Te escucho.' }))
    streams[0].emitir(
      JSON.stringify({
        done: true,
        message_id: null,
        firma_usuario: 'v1.u',
        firma_respuesta: 'v1.a',
      }),
    )
    streams[0].cerrar()
    await envio

    const hilo = useChatStore.getState().messages
    expect(
      hilo.map((m) => [m.role, m.content, m.firma]),
      'las firmas del cierre no quedaron en el hilo en memoria',
    ).toEqual([
      ['user', 'Dormí poco', 'v1.u'],
      ['assistant', 'Te escucho.', 'v1.a'],
    ])
  })

  it.each([
    ['en el chat', undefined],
    ['en el modo voz', { voiceMode: true }],
  ])('envía los turnos firmados como contexto con el siguiente mensaje, %s', async (_d, opts) => {
    const { cuerpos, streams } = servidor()
    useChatStore.setState({
      messages: [
        firmado('saludo-s1', 'assistant', 'Hola, ¿cómo llegas?', 'v1.s'),
        firmado('temp-1', 'user', 'Dormí poco', 'v1.u'),
        // Sin firma: de un turno que falló. No se manda.
        { id: 'temp-2', role: 'user', content: 'sin respuesta', created_at: '' },
        firmado('done-3', 'assistant', 'Te escucho.', 'v1.a'),
      ],
    })

    const envio = useChatStore.getState().sendMessage('s1', 'Y tengo parcial', opts)
    await Promise.resolve()
    streams[0].cerrar()
    await envio.catch(() => undefined)

    expect(cuerpos[0].contexto, 'el mensaje salió sin los turnos anteriores').toEqual([
      { role: 'assistant', content: 'Hola, ¿cómo llegas?', firma: 'v1.s' },
      { role: 'user', content: 'Dormí poco', firma: 'v1.u' },
      { role: 'assistant', content: 'Te escucho.', firma: 'v1.a' },
    ])
    expect(cuerpos[0].content).toBe('Y tengo parcial')
    expect(cuerpos[0].voice_mode).toBe(opts?.voiceMode ?? false)
  })

  it('un mensaje sin respuesta guarda la firma del error y vuelve como contexto', async () => {
    // Con historial ese mensaje ya estaba guardado y el modelo lo recibe en el
    // turno siguiente; sin historial, vuelve con la firma que trae el error
    // (validación, C5). El hilo ya tiene turnos firmados, cada uno con la
    // suya: la del error es solo del mensaje que falló, y ponérsela a otro
    // turno —otro mensaje del estudiante— haría que el servidor lo
    // descartara, y Mabel olvidaría lo dicho antes (segunda validación, P3).
    const { cuerpos, streams } = servidor()
    const previos = [
      firmado('saludo-s1', 'assistant', 'Hola, ¿cómo llegas?', 'v1.s'),
      firmado('temp-1', 'user', 'Dormí poco', 'v1.u'),
      firmado('done-2', 'assistant', 'Te escucho.', 'v1.a'),
    ]
    useChatStore.setState({ messages: previos })

    const primero = useChatStore.getState().sendMessage('s1', '¿Me escuchas?')
    await Promise.resolve()
    streams[0].emitir(
      JSON.stringify({ error: 'La respuesta tardó demasiado.', firma_usuario: 'v1.e' }),
    )
    streams[0].cerrar()
    await primero.catch(() => undefined)

    expect(
      useChatStore.getState().messages.map((m) => [m.content, m.firma]),
      'el error tocó la firma de un turno que no era el suyo',
    ).toEqual([
      ['Hola, ¿cómo llegas?', 'v1.s'],
      ['Dormí poco', 'v1.u'],
      ['Te escucho.', 'v1.a'],
      ['¿Me escuchas?', 'v1.e'],
    ])

    const segundo = useChatStore.getState().sendMessage('s1', '¿Sigues ahí?')
    await Promise.resolve()
    streams[1].cerrar()
    await segundo.catch(() => undefined)

    expect(cuerpos[1].contexto, 'el mensaje sin respuesta no volvió como contexto').toEqual([
      { role: 'assistant', content: 'Hola, ¿cómo llegas?', firma: 'v1.s' },
      { role: 'user', content: 'Dormí poco', firma: 'v1.u' },
      { role: 'assistant', content: 'Te escucho.', firma: 'v1.a' },
      { role: 'user', content: '¿Me escuchas?', firma: 'v1.e' },
    ])
  })

  it('el saludo que llega con otra conversación abierta espera en memoria a la suya', async () => {
    // Sin historial, el servidor da el saludo por dado al entregarlo. Si el
    // estudiante abrió otra conversación mientras llegaba, tirarlo dejaba la
    // primera sin saludo para siempre (segunda validación, C3).
    const deB = [firmado('temp-1', 'user', 'Hola desde B', 'v1.b')]
    useChatStore.setState({
      currentSession: { id: 's2' } as never,
      messagesSessionId: 's2',
      messages: deB,
    })

    useChatStore.getState().anadirSaludoEnMemoria('s1', {
      id: null,
      role: 'assistant',
      content: 'Hola, soy Mabel (de A)',
      created_at: '2026-09-26T18:00:00Z',
      firma: 'v1.s',
    })
    expect(useChatStore.getState().messages, 'el saludo de A pisó el hilo de B').toEqual(deB)
    expect(
      JSON.stringify([Object.values(localStorage), Object.values(sessionStorage)]),
      'el saludo pendiente salió de la memoria',
    ).not.toContain('Hola, soy Mabel (de A)')

    // Vuelve a A: el servidor no guardó nada y su hilo llega vacío.
    useChatStore.setState({ currentSession: { id: 's1' } as never })
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: [] })
    await useChatStore.getState().loadMessages('s1')

    const estado = useChatStore.getState()
    expect(estado.messagesSessionId).toBe('s1')
    expect(
      estado.messages.map((m) => [m.content, m.firma]),
      'el saludo de A se perdió al abrir otra conversación',
    ).toEqual([['Hola, soy Mabel (de A)', 'v1.s']])
    expect(estado.saludosPendientes).toEqual({})
  })

  it('un saludo de otra conversación no pisa el hilo que se está viendo', () => {
    // El chat lo añade aunque se haya desmontado, y Voz también (C2): el
    // saludo de A puede llegar con B ya abierta (validación, P6).
    const deB = [firmado('temp-1', 'user', 'Hola desde B', 'v1.b')]
    useChatStore.setState({
      currentSession: { id: 's2' } as never,
      messagesSessionId: 's2',
      messages: deB,
    })

    useChatStore.getState().anadirSaludoEnMemoria('s1', {
      id: null,
      role: 'assistant',
      content: 'Hola, soy Mabel (de A)',
      created_at: '2026-09-26T18:00:00Z',
      firma: 'v1.s',
    })

    expect(
      useChatStore.getState().messagesSessionId,
      'el saludo de otra conversación cambió la conversación a la vista',
    ).toBe('s2')
    expect(
      useChatStore.getState().messages,
      'el saludo de otra conversación pisó el hilo que se está viendo',
    ).toEqual(deB)
  })

  it('no manda los turnos de otra conversación', async () => {
    const { cuerpos, streams } = servidor()
    useChatStore.setState({
      messages: [firmado('done-1', 'assistant', 'De la otra', 'v1.x')],
      messagesSessionId: 'otra',
    })

    const envio = useChatStore.getState().sendMessage('s1', 'hola')
    await Promise.resolve()
    streams[0].cerrar()
    await envio.catch(() => undefined)

    expect(cuerpos[0].contexto, 'viajaron turnos de otra conversación').toBeUndefined()
  })

  it('respeta los topes del servidor: ni más turnos ni turnos más largos', async () => {
    const { cuerpos, streams } = servidor()
    const largo = firmado('largo', 'assistant', 'x'.repeat(MAX_CARACTERES_POR_TURNO + 1), 'v1.l')
    const muchos = Array.from({ length: MAX_TURNOS_DE_CONTEXTO + 10 }, (_, i) =>
      firmado(`m${i}`, i % 2 ? 'user' : 'assistant', `turno ${i}`, `v1.${i}`),
    )
    useChatStore.setState({ messages: [largo, ...muchos] })

    const envio = useChatStore.getState().sendMessage('s1', 'hola')
    await Promise.resolve()
    streams[0].cerrar()
    await envio.catch(() => undefined)

    const contexto = cuerpos[0].contexto as { content: string }[]
    expect(contexto, 'se mandaron más turnos que el tope').toHaveLength(MAX_TURNOS_DE_CONTEXTO)
    expect(contexto[contexto.length - 1]?.content, 'no son los más recientes').toBe(
      `turno ${MAX_TURNOS_DE_CONTEXTO + 9}`,
    )
    expect(contexto.some((t) => t.content.length > MAX_CARACTERES_POR_TURNO)).toBe(false)
  })

  it('el saludo sin guardar entra al contexto con su firma', () => {
    useChatStore.getState().anadirSaludoEnMemoria('s1', {
      id: null,
      role: 'assistant',
      content: 'Hola, ¿cómo llegas?',
      created_at: '2026-09-26T18:00:00Z',
      firma: 'v1.saludo',
    })

    expect(useChatStore.getState().messages[0]?.firma).toBe('v1.saludo')
  })

  it('las firmas no salen de la memoria', async () => {
    const { streams } = servidor()

    const envio = useChatStore.getState().sendMessage('s1', 'algo personal')
    await Promise.resolve()
    streams[0].emitir(JSON.stringify({ token: 'Te escucho.' }))
    streams[0].emitir(
      JSON.stringify({
        done: true,
        message_id: null,
        firma_usuario: 'v1.u',
        firma_respuesta: 'v1.a',
      }),
    )
    streams[0].cerrar()
    await envio

    const guardado = JSON.stringify([Object.values(localStorage), Object.values(sessionStorage)])
    expect(guardado).not.toContain('v1.u')
    expect(guardado).not.toContain('algo personal')
  })

  it('un evento partido entre dos lecturas no se pierde', async () => {
    // Un proxy puede cortar la respuesta en cualquier byte. Si el lector
    // partiera cada lectura por su cuenta, perdería el trozo cortado: un
    // pedazo de la respuesta, o una firma que ya no cuadra con el texto.
    const { streams } = servidor()

    const envio = useChatStore.getState().sendMessage('s1', 'hola')
    await Promise.resolve()
    streams[0].emitirCrudo('data: {"token": "Hola, "}\n\ndata: {"tok')
    streams[0].emitirCrudo(
      'en": "te escucho."}\n\ndata: {"done": true, "message_id": null, "firma_res',
    )
    streams[0].emitirCrudo('puesta": "v1.a"}\n\n')
    streams[0].cerrar()
    await envio

    const { messages } = useChatStore.getState()
    const ultimo = messages[messages.length - 1]
    expect(ultimo?.content, 'se perdió el trozo que llegó partido').toBe('Hola, te escucho.')
    expect(ultimo?.firma).toBe('v1.a')
    expect(useChatStore.getState().isStreaming).toBe(false)
  })
})
