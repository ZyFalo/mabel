import { describe, it, expect, beforeEach } from 'vitest'
import { useChatStore } from '../chatStore'
import { camposConDatos, ensuciar } from '../../test/almacen-del-chat'

/**
 * `vaciarHistorial`: el almacén del chat queda como al entrar sin conversaciones
 * (`openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, grupo 5, hallazgo de la revisión).
 *
 * Qué protege. «Borrar todas mis conversaciones» vaciaba el almacén desde el
 * diálogo, enumerando ocho campos internos en un `setState`. Un campo que se
 * añadiera después con contenido de conversaciones —una caché, un aviso de turno
 * fallido, el saludo pendiente— se habría quedado con datos de lo que la persona
 * acaba de borrar, y las reglas de qué se vacía vivían en un componente. Ahora
 * las tiene el almacén (`vaciarHistorial`), y se vacía todo lo que declara salvo
 * lo que es una preferencia y no una conversación.
 *
 * La prueba no conoce los campos: llena todos los de datos del almacén (los que
 * tenga el día que se lea) y exige que vuelvan a su valor inicial. Quien añada un
 * campo con datos y no lo vacíe verá caer esta prueba con su nombre.
 */

// Lo único que sobrevive: `saveHistoryEnabled` es la preferencia «guardar
// historial» (se lee de /preferences/me), no un dato de ninguna conversación; y
// `sosOpen` dice si el panel SOS está abierto, que sigue igual (2026-12-07).
const CONSERVADOS = ['saveHistoryEnabled', 'sosOpen']

describe('vaciarHistorial', () => {
  beforeEach(() => {
    useChatStore.setState(useChatStore.getInitialState())
  })

  it('deja el almacén como al entrar sin conversaciones', () => {
    ensuciar()
    expect(camposConDatos(CONSERVADOS), 'la prueba no ensució nada').not.toEqual([])

    useChatStore.getState().vaciarHistorial()

    expect(
      camposConDatos(CONSERVADOS),
      'estos campos del almacén siguen con datos de lo que se borró',
    ).toEqual([])
  })

  it('no toca la preferencia de guardar historial', () => {
    useChatStore.setState({ saveHistoryEnabled: true })

    useChatStore.getState().vaciarHistorial()

    expect(useChatStore.getState().saveHistoryEnabled).toBe(true)
  })

  it('con el panel SOS abierto, las pantallas siguen sabiéndolo (MT-21)', () => {
    useChatStore.setState({ sosOpen: true })

    useChatStore.getState().vaciarHistorial()

    expect(useChatStore.getState().sosOpen).toBe(true)
  })

  it('las acciones siguen siendo las mismas: el almacén sigue funcionando', () => {
    const antes = useChatStore.getState()

    antes.vaciarHistorial()

    const despues = useChatStore.getState()
    expect(despues.loadSessions).toBe(antes.loadSessions)
    expect(despues.sendMessage).toBe(antes.sendMessage)
    expect(despues.vaciarHistorial).toBe(antes.vaciarHistorial)
  })
})
