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
 * una GPU con apagado por inactividad. Producción corre Gemini desde hace
 * meses y no tiene arranque en frío: medido sobre 149 respuestas en la
 * base de producción el 2026-09-21, en la peor condición (primera
 * respuesta de la sesión, o tras cinco minutos de silencio), la mediana es
 * 4,1 s y el p90 7,4 s. Solo cinco mensajes de 149 pasaron de 15 s.
 *
 * Anunciar noventa segundos a quien va a esperar cuatro no es prudencia:
 * enseña al estudiante a no creerse los avisos de la aplicación, y el día
 * que uno importe de verdad —el panel de líneas de crisis— tampoco se lo
 * va a creer. De ahí estas pruebas.
 *
 * La invariante que vigilan es más fuerte que «no diga 90»: ningún texto
 * de espera nombra NINGUNA cifra. La única cifra de la interfaz es la
 * cuenta atrás, que se deriva del tiempo transcurrido de verdad, más la
 * del desplegable, que se interpola desde `constants/llmWait.ts`. Un
 * número escrito a mano en una frase es precisamente lo que envejeció mal
 * cuatro veces seguidas.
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
    // Lo contrario de tranquilizar a ciegas: pasado el 97 % de lo medido,
    // seguir diciendo «pensando…» es indistinguible de una pantalla colgada.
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

  it('una tardanza anómala manda sobre el arranque en frío', () => {
    // Si se pasó del corte, lo que le importa al estudiante es que algo va
    // lento, no por qué el modelo estaba dormido.
    const { text } = getMabelState({
      avatarState: 'thinking',
      llmStatus: 'cold',
      waitSeconds: WAIT_STAGE_SECONDS.stalled,
    })
    expect(text).toMatch(/tard/i)
    expect(text, 'el arranque en frío tapa una tardanza anómala').not.toMatch(/despertando/i)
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
