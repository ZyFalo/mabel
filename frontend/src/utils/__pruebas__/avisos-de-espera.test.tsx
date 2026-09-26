import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import LlmStatusChip from '../../components/chat/LlmStatusChip'
import { streamingStatusText } from '../streamingStatus'
import { getMabelState } from '../mabelStatus'
import { TYPICAL_WAIT_SECONDS, WAIT_STAGE_SECONDS, thinkingStage } from '../../constants/llmWait'
import type { LlmStatus } from '../../hooks/useLlmPrewarm'

/**
 * Lo que la interfaz promete sobre la espera.
 *
 * Los tres avisos de espera —el texto del hilo del chat, la píldora bajo
 * el avatar y el desplegable del chip del modelo— decían «puede tardar
 * hasta 90 segundos». Era verdad cuando el modelo vivía en Modal.com sobre
 * una GPU con apagado por inactividad, y dejó de serlo mientras producción
 * corrió Gemini, que no tiene arranque en frío: medido sobre 149
 * respuestas en la base de producción el 2026-09-21, en la peor condición
 * (primera respuesta de la sesión, o tras cinco minutos de silencio), la
 * mediana fue 4,1 s y el p90 7,4 s. Solo cinco mensajes de 149 pasaron de
 * 15 s.
 *
 * Anunciar noventa segundos a quien va a esperar cuatro no es prudencia:
 * enseña al estudiante a no creerse los avisos de la aplicación, y el día
 * que uno importe de verdad —el panel de líneas de crisis— tampoco se lo
 * va a creer. De ahí estas pruebas.
 *
 * Desde el 2026-09-21 producción vuelve a servir el modelo en Modal
 * (Mabel-Gemma4), con arranque en frío. La respuesta no fue devolver el
 * «90» a los textos, sino un segundo perfil de espera, el de arranque en
 * frío, que vigila `espera-en-frio.test.tsx`. Estas pruebas siguen
 * cubriendo el perfil caliente y la invariante común a los dos: ninguna
 * frase nombra una cifra.
 *
 * La invariante que vigilan es más fuerte que «no diga 90»: ningún texto
 * de espera nombra NINGUNA cifra. Las cifras de la interfaz son tres, y
 * ninguna está escrita a mano: la cuenta atrás del caliente, que se deriva
 * del tiempo transcurrido de verdad; la del desplegable del chip; y la
 * indicación de cuánto suele durar un arranque en frío (`COLD_WAIT_HINT`),
 * fuera de la región viva. Las dos últimas se interpolan desde
 * `constants/llmWait.ts`, igual que la duración del arranque que el texto
 * de «despertando» dice una vez en palabras. Un número escrito a mano en
 * una frase es precisamente lo que envejeció mal cuatro veces seguidas.
 */

const ESTADOS: LlmStatus[] = ['unknown', 'warm', 'cold', 'down']
/** Segundos que cruzan los cuatro cortes y se van muy por encima. */
const SEGUNDOS = [0, 1, 4, 5, 7, 9, 10, 15, 19, 20, 30, 44, 45, 60, 90, 142, 200]

describe('Ningún aviso de espera promete una duración', () => {
  it('el texto del hilo del chat no nombra cifras', () => {
    for (const s of SEGUNDOS) {
      for (const conToken of [false, true]) {
        const texto = streamingStatusText(s, conToken)
        expect(texto, `cifra escrita a mano en el segundo ${s}: «${texto}»`).not.toMatch(/\d/)
      }
    }
  })

  it('la píldora bajo el avatar tampoco', () => {
    for (const llmStatus of ESTADOS) {
      for (const s of SEGUNDOS) {
        const { text } = getMabelState({ avatarState: 'thinking', llmStatus, waitSeconds: s })
        expect(text, `cifra en la píldora (${llmStatus}, segundo ${s}): «${text}»`).not.toMatch(
          /\d/,
        )
      }
    }
  })

  it('el desplegable del chip del modelo no habla de 90 segundos', async () => {
    const usuario = userEvent.setup()
    render(<LlmStatusChip status="cold" />)

    await usuario.click(screen.getByRole('button'))

    const detalle = screen.getByRole('dialog', { name: /estado de mabel/i })
    expect(detalle.textContent, 'el desplegable sigue prometiendo 90 segundos').not.toMatch(/90/)
  })

  it('la única cifra que se dice en voz alta sale de la constante', async () => {
    // El desplegable del estado listo sí nombra un número, y debe ser el
    // mismo hacia el que cuenta el contador. Interpolado, no escrito: si
    // alguien recalibra `TYPICAL_WAIT_SECONDS`, esto lo sigue.
    const usuario = userEvent.setup()
    render(<LlmStatusChip status="warm" />)

    await usuario.click(screen.getByRole('button'))

    const detalle = screen.getByRole('dialog', { name: /estado de mabel/i })
    expect(detalle).toHaveTextContent(`menos de ${TYPICAL_WAIT_SECONDS} segundos`)
  })
})

describe('Los avisos escalan por los cortes medidos', () => {
  it('el texto del chat cambia exactamente en los cuatro cortes', () => {
    const { careful, slow, unusual, stalled } = WAIT_STAGE_SECONDS
    for (const corte of [careful, slow, unusual, stalled]) {
      expect(
        streamingStatusText(corte),
        `el texto no cambia al cruzar el corte de ${corte} s`,
      ).not.toBe(streamingStatusText(corte - 1))
    }
    // Y dentro de un tramo NO cambia: un texto que se mueve cada segundo
    // es ruido, y en la región viva es ruido anunciado.
    expect(streamingStatusText(0)).toBe(streamingStatusText(careful - 1))
    expect(streamingStatusText(careful)).toBe(streamingStatusText(slow - 1))
    expect(streamingStatusText(slow)).toBe(streamingStatusText(unusual - 1))
    expect(streamingStatusText(unusual)).toBe(streamingStatusText(stalled - 1))
  })

  it('a partir del corte anómalo el texto admite que está tardando', () => {
    // Lo contrario de tranquilizar a ciegas: pasado todo lo medido con el
    // modelo caliente, seguir diciendo «pensando…» es indistinguible de una
    // pantalla colgada.
    expect(streamingStatusText(WAIT_STAGE_SECONDS.unusual)).toMatch(/tard/i)
    expect(streamingStatusText(WAIT_STAGE_SECONDS.stalled)).toMatch(/tard/i)
    // Y ofrece una salida, en vez de dejar al estudiante mirando.
    expect(streamingStatusText(WAIT_STAGE_SECONDS.stalled)).toMatch(/intent/i)
  })

  it('la píldora del avatar escala por los mismos cortes', () => {
    const conEspera = (s: number) =>
      getMabelState({ avatarState: 'thinking', llmStatus: 'warm', waitSeconds: s }).text
    const { careful, unusual, stalled } = WAIT_STAGE_SECONDS

    expect(conEspera(0)).toBe('Mabel está pensando…')
    expect(conEspera(careful)).not.toBe(conEspera(careful - 1))
    expect(conEspera(unusual)).not.toBe(conEspera(unusual - 1))
    expect(conEspera(stalled)).not.toBe(conEspera(stalled - 1))
  })

  it('una tardanza anómala se dice como tal, pero solo con el modelo caliente', () => {
    // CAMBIO INTENCIONADO del 2026-09-26 (cambio `espera-en-frio`). Hasta
    // ese día este caso se llamaba «una tardanza anómala manda sobre el
    // arranque en frío» y fijaba que, con el modelo `cold` y 45 s de
    // espera, la píldora dijera «La respuesta está tardando demasiado».
    // Era cierto con Gemini, que no tenía arranque en frío. Con Mabel-Gemma4
    // en Modal, un arranque de dos a tres minutos es NORMAL (cinco medidos
    // el 2026-09-26, de 139 a 201 s), y decirle a los 45 s al estudiante que
    // algo va mal lo empujaba a abandonar una espera que iba a terminar bien.
    //
    // La regla sigue valiendo donde tiene sentido: con el modelo caliente,
    // pasado el corte, lo que le importa al estudiante es que algo va
    // lento. En frío manda la explicación hasta el tope; eso lo vigila
    // `espera-en-frio.test.tsx`.
    const caliente = getMabelState({
      avatarState: 'thinking',
      llmStatus: 'warm',
      waitSeconds: WAIT_STAGE_SECONDS.stalled,
    })
    expect(caliente.text).toMatch(/tard/i)

    const enFrio = getMabelState({
      avatarState: 'thinking',
      llmStatus: 'cold',
      waitSeconds: WAIT_STAGE_SECONDS.stalled,
    })
    expect(enFrio.text, 'un arranque en frío normal se anuncia como fallo').toMatch(/despertando/i)
    expect(enFrio.text).not.toMatch(/demasiado/i)
  })

  it('lo que bloquea la conversación sigue mandando sobre la espera', () => {
    // Red de seguridad del orden de reglas: recalibrar los cortes no puede
    // hacer que una sesión cerrada o un modelo caído se anuncien como una
    // espera que nunca va a terminar.
    expect(
      getMabelState({
        avatarState: 'thinking',
        llmStatus: 'warm',
        sessionEnded: true,
        waitSeconds: 30,
      }).tone,
    ).toBe('neutral')
    expect(
      getMabelState({ avatarState: 'thinking', llmStatus: 'down', waitSeconds: 30 }).tone,
    ).toBe('alert')
  })
})

describe('Las etapas de la cara de Mabel usan los mismos cortes', () => {
  it('cada tramo tiene su etapa, sin huecos ni saltos', () => {
    const { careful, slow, unusual } = WAIT_STAGE_SECONDS
    expect(thinkingStage(0)).toBe(0)
    expect(thinkingStage(careful - 1)).toBe(0)
    expect(thinkingStage(careful)).toBe(1)
    expect(thinkingStage(slow - 1)).toBe(1)
    expect(thinkingStage(slow)).toBe(2)
    expect(thinkingStage(unusual - 1)).toBe(2)
    expect(thinkingStage(unusual)).toBe(3)
    expect(thinkingStage(200)).toBe(3)
  })

  it('la etapa nunca retrocede mientras se espera', () => {
    // La cara de Mabel se tensa con el tiempo; volver atrás la haría
    // parecer que se relaja mientras la espera crece.
    let previa = -1
    for (let s = 0; s <= 200; s++) {
      const etapa = thinkingStage(s)
      expect(etapa, `la etapa retrocedió en el segundo ${s}`).toBeGreaterThanOrEqual(previa)
      previa = etapa
    }
  })
})
