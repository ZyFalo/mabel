import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TurnoSinRespuesta, useChatStore } from '../chatStore'

/**
 * «Reintentar» un turno que se quedó sin respuesta no lo duplica en el hilo
 * (P01, cambio `pulido-del-estudiante`).
 *
 * El mensaje del estudiante ya está en el hilo —se quedó ahí cuando Mabel no
 * respondió—, y con el historial apagado lleva la firma que trajo el cierre
 * con error. El reintento no añade otra burbuja del estudiante: pide al
 * servidor que responda a ese mismo mensaje (`reintento: true`), que lo
 * reconoce como el último turno y no lo guarda ni lo repite en el contexto
 * (`backend/tests/test_reintento_del_turno.py`). La respuesta se añade debajo.
 */

vi.mock('../../api/client', async () => {
  const real = await vi.importActual<typeof import('../../api/client')>('../../api/client')
  return {
    ...real,
    default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  }
})

const MENSAJE = 'Hoy no me concentro en nada y me siento muy cansada.'

function streamDe(...lineas: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const l of lineas) controller.enqueue(new TextEncoder().encode(`data: ${l}\n\n`))
      controller.close()
    },
  })
}

let cuerpos: Array<Record<string, unknown>> = []

beforeEach(() => {
  cuerpos = []
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init: { body: string }) => {
      cuerpos.push(JSON.parse(init.body))
      return Promise.resolve({
        ok: true,
        body: streamDe('{"token": "Suena agotador."}', '{"done": true, "message_id": "r1"}'),
      } as unknown as Response)
    }),
  )
  useChatStore.setState({
    currentSession: { id: 's1' } as never,
    messagesSessionId: 's1',
    isStreaming: false,
    streamingText: '',
    saludosPendientes: {},
    messages: [
      { id: 'saludo', role: 'assistant', content: 'Hola', created_at: '', firma: 'v1.saludo' },
      // El turno que se quedó sin respuesta, con la firma que trajo el cierre con error.
      { id: 'temp-1', role: 'user', content: MENSAJE, created_at: '', firma: 'v1.usuario' },
    ],
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('P01 · Reintentar un turno sin respuesta', () => {
  it('no añade otra burbuja del estudiante: la respuesta va debajo del mismo mensaje', async () => {
    await useChatStore.getState().sendMessage('s1', MENSAJE, { reintento: true })

    const hilo = useChatStore.getState().messages
    expect(hilo.filter((m) => m.role === 'user')).toHaveLength(1)
    expect(hilo.map((m) => m.role)).toEqual(['assistant', 'user', 'assistant'])
    expect(hilo[2].content).toBe('Suena agotador.')
  })

  it('le dice al servidor que es un reintento, con el turno firmado al final del contexto', async () => {
    await useChatStore.getState().sendMessage('s1', MENSAJE, { reintento: true })

    expect(cuerpos[0].reintento).toBe(true)
    expect(cuerpos[0].content).toBe(MENSAJE)
    const contexto = cuerpos[0].contexto as Array<{ role: string; content: string }>
    expect(contexto[contexto.length - 1]).toMatchObject({ role: 'user', content: MENSAJE })
  })

  it('un mensaje nuevo sigue añadiendo su burbuja y no dice que reintenta', async () => {
    await useChatStore.getState().sendMessage('s1', 'Otra cosa')

    expect(useChatStore.getState().messages.filter((m) => m.role === 'user')).toHaveLength(2)
    expect(cuerpos[0].reintento).toBeUndefined()
    expect(cuerpos[0].ultima_respuesta_conocida).toBeUndefined()
  })

  it('dice cuál es la última respuesta que ya tiene, para no recibirla otra vez como si fuera esta', async () => {
    await useChatStore.getState().sendMessage('s1', MENSAJE, { reintento: true })

    expect(cuerpos[0].ultima_respuesta_conocida).toBe('saludo')
  })

  it('si no hay ninguna respuesta en el hilo, no manda nada', async () => {
    useChatStore.setState({
      messages: [{ id: 'temp-1', role: 'user', content: MENSAJE, created_at: '' }],
    })

    await useChatStore.getState().sendMessage('s1', MENSAJE, { reintento: true })

    expect(cuerpos[0].reintento).toBe(true)
    expect(cuerpos[0]).not.toHaveProperty('ultima_respuesta_conocida')
  })
})

describe('Sin historial, la firma llega lo primero', () => {
  /** Un cuerpo que entrega sus líneas y después se corta, como una red que se cae. */
  function streamQueSeCorta(...lineas: string[]) {
    let entregado = false
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (entregado) {
          controller.error(new TypeError('network error'))
          return
        }
        entregado = true
        for (const l of lineas) controller.enqueue(new TextEncoder().encode(`data: ${l}\n\n`))
      },
    })
  }

  beforeEach(() => {
    useChatStore.setState({
      messages: [
        { id: 'saludo', role: 'assistant', content: 'Hola', created_at: '', firma: 'v1.saludo' },
      ],
    })
  })

  it('tras un corte, el turno queda firmado y «Reintentar» lo manda firmado al final del contexto', async () => {
    let cuerpo: Record<string, unknown> | null = null
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          body: streamQueSeCorta('{"firma_usuario": "v1.usuario"}', '{"token": "Te "}'),
        } as unknown as Response)
        .mockImplementationOnce((_url: string, init: { body: string }) => {
          cuerpo = JSON.parse(init.body)
          return Promise.resolve({
            ok: true,
            body: streamDe('{"token": "Te escucho."}', '{"done": true, "message_id": null}'),
          } as unknown as Response)
        }),
    )

    const error = await useChatStore
      .getState()
      .sendMessage('s1', MENSAJE)
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TurnoSinRespuesta)
    const turno = useChatStore.getState().messages.find((m) => m.role === 'user')
    expect(turno?.firma, 'el corte se llevó la firma que ya había llegado').toBe('v1.usuario')

    await useChatStore.getState().sendMessage('s1', MENSAJE, { reintento: true })

    const contexto = (cuerpo as unknown as { contexto: Array<Record<string, string>> }).contexto
    expect(contexto[contexto.length - 1]).toEqual({
      role: 'user',
      content: MENSAJE,
      firma: 'v1.usuario',
    })
    expect(useChatStore.getState().messages.filter((m) => m.role === 'user')).toHaveLength(1)
  })

  it('el evento que solo trae la firma no pinta nada ni cierra el turno', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: streamDe(
          '{"firma_usuario": "v1.usuario"}',
          '{"token": "Te escucho."}',
          '{"done": true, "message_id": null, "firma_usuario": "v1.usuario", "firma_respuesta": "v1.r"}',
        ),
      } as unknown as Response),
    )

    await useChatStore.getState().sendMessage('s1', MENSAJE)

    const hilo = useChatStore.getState().messages
    expect(hilo.map((m) => [m.role, m.content, m.firma])).toEqual([
      ['assistant', 'Hola', 'v1.saludo'],
      ['user', MENSAJE, 'v1.usuario'],
      ['assistant', 'Te escucho.', 'v1.r'],
    ])
  })
})
