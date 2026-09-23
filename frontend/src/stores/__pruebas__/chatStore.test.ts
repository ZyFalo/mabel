import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useChatStore, MensajeNoEnviado } from '../chatStore'
import apiClient from '../../api/client'
import { useToastStore } from '../toastStore'

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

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
 * detrás un `{"error": "...limite del proveedor alcanzado..."}`. Esta misma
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
