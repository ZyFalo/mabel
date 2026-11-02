import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useChatStore, TurnoSinRespuesta, AVISO_DE_CONEXION_CORTADA } from '../chatStore'
import { RECORDATORIO_DEL_SOS } from '../../constants/recordatorioDelSos'

/**
 * Un turno que se cierra sin respuesta recuerda el botón SOS (B4 del plan de cierre).
 *
 * El servidor añade el recordatorio a sus avisos (`chat_service._cierre_sin_respuesta`).
 * El cliente tiene que dejarlo llegar entero, y nombrarlo como lo que es —un turno
 * sin respuesta, no un mensaje que no se envió—, porque el modo voz le anteponía
 * «No pude enviar el mensaje:». Y cuando la conexión se corta a mitad, el aviso lo
 * pone el cliente: antes se leía el error del navegador, en inglés.
 */

vi.mock('../../api/client', async () => {
  const real = await vi.importActual<typeof import('../../api/client')>('../../api/client')
  return {
    ...real,
    default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  }
})

const AVISO_DEL_SERVIDOR = `Mabel no llegó a responderte esta vez. Vuelve a escribirle cuando quieras. ${RECORDATORIO_DEL_SOS}`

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
    cortar: () => mando.error(new TypeError('network error')),
  }
}

describe('un turno que se cierra sin respuesta', () => {
  beforeEach(() => {
    useChatStore.setState({
      messages: [],
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
      isStreaming: false,
      streamingText: '',
      saludosPendientes: {},
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('el aviso del servidor llega entero, como turno sin respuesta', async () => {
    const { stream, emitir, cerrar } = streamControlado()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, body: stream } as unknown as Response),
    )

    const enVuelo = useChatStore.getState().sendMessage('s1', 'hola')
    await Promise.resolve()
    emitir(JSON.stringify({ error: AVISO_DEL_SERVIDOR }))
    cerrar()

    const error = await enVuelo.catch((e: unknown) => e)
    expect(error, 'el turno sin respuesta no se nombra como tal').toBeInstanceOf(TurnoSinRespuesta)
    expect((error as Error).message).toBe(AVISO_DEL_SERVIDOR)
    expect(useChatStore.getState().isStreaming).toBe(false)
  })

  it('si la conexión se corta a mitad, el aviso es del cliente, en español y con el SOS', async () => {
    const { stream, emitir, cortar } = streamControlado()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, body: stream } as unknown as Response),
    )

    const enVuelo = useChatStore.getState().sendMessage('s1', 'hola')
    await Promise.resolve()
    emitir('{"token": "Te "}')
    cortar()

    const error = await enVuelo.catch((e: unknown) => e)
    expect(error, 'el corte de conexión no se nombra como turno sin respuesta').toBeInstanceOf(
      TurnoSinRespuesta,
    )
    expect((error as Error).message).toBe(AVISO_DE_CONEXION_CORTADA)
    expect(AVISO_DE_CONEXION_CORTADA.endsWith(` ${RECORDATORIO_DEL_SOS}`)).toBe(true)
    expect((error as Error).message, 'se lee el error del navegador').not.toMatch(/network/i)
    expect(useChatStore.getState().isStreaming).toBe(false)
  })
})
