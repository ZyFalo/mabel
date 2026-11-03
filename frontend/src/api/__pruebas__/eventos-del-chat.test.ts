import { describe, it, expect } from 'vitest'

// El casete del servidor, como texto: lo graba `backend/tests/test_sobre_del_chat.py` con
// cada camino del chat, y es la prueba de contrato a los dos lados (D11).
import casete from '../../../../backend/tests/datos/sobre_del_chat.json?raw'
import { leerEvento } from '../eventosDelChat'

/**
 * Cómo lee el cliente el sobre del chat (cambio `contratos-en-las-fronteras`, D11).
 *
 * `leerEvento` reconoce cada evento por sus claves, con las reglas con que `chatStore`
 * lo despachaba antes de tener tipos. Aquí se comprueba contra lo que de verdad emite
 * el servidor en cada camino, y en los casos que solo fabrican las e2e o un servidor
 * de otra versión.
 */

const CAMINOS = JSON.parse(casete) as Record<string, string[]>

/** La forma de un evento según el discriminador del servidor (`_forma_del_evento`, `schemas/chat.py`). */
function formaDelServidor(evento: Record<string, unknown>): string | null {
  if ('done' in evento) return 'cierre'
  if ('error' in evento) return 'error'
  if ('token' in evento) return 'texto'
  if ('risk_detected' in evento) return 'riesgo'
  if ('firma_usuario' in evento) return 'firma'
  return null
}

describe('leerEvento', () => {
  it('lee cada evento del casete del servidor con la forma que le da el servidor', () => {
    let leidos = 0
    for (const [camino, eventos] of Object.entries(CAMINOS)) {
      for (const texto of eventos) {
        const dato = JSON.parse(texto) as Record<string, unknown>
        expect(leerEvento(dato)?.tipo, `${camino}: ${texto}`).toBe(formaDelServidor(dato))
        leidos++
      }
    }
    // Que el casete se haya leído entero: si saliera vacío, no se habría probado nada.
    expect(Object.keys(CAMINOS).length).toBeGreaterThanOrEqual(15)
    expect(leidos).toBeGreaterThan(30)
  })

  it('el casete trae las cinco formas', () => {
    const formas = new Set(
      Object.values(CAMINOS)
        .flat()
        .map((texto) => leerEvento(JSON.parse(texto))?.tipo),
    )
    expect([...formas].sort()).toEqual(['cierre', 'error', 'firma', 'riesgo', 'texto'])
  })

  it('un cierre con riesgo es un cierre, no un aviso de riesgo', () => {
    const leido = leerEvento({ done: true, message_id: null, latency_ms: 10, risk_detected: true })
    expect(leido?.tipo).toBe('cierre')
  })

  it('un cierre parcial, como el que fabrican las e2e, es un cierre', () => {
    expect(leerEvento({ done: true, message_id: null })?.tipo).toBe('cierre')
  })

  it('un error con la firma del mensaje es un error, y la firma sola es una firma', () => {
    expect(leerEvento({ error: 'Mabel no pudo responder.', firma_usuario: 'v1x' })?.tipo).toBe(
      'error',
    )
    expect(leerEvento({ firma_usuario: 'v1x' })?.tipo).toBe('firma')
  })

  it('lo que no reconoce se ignora, como antes', () => {
    expect(leerEvento({ otra_cosa: true })).toBeNull()
    expect(leerEvento({ token: '' })).toBeNull()
    expect(leerEvento({ error: '' })).toBeNull()
    expect(leerEvento(null)).toBeNull()
    expect(leerEvento('texto')).toBeNull()
  })

  it('devuelve el evento tal cual, sin copiarlo ni completarlo', () => {
    const evento = { token: 'Hola' }
    const leido = leerEvento(evento)
    expect(leido?.tipo).toBe('texto')
    expect(leido?.evento).toBe(evento)
  })
})
