import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import StreamingIndicator from '../../components/chat/StreamingIndicator'
import LlmStatusChip from '../../components/chat/LlmStatusChip'
import MabelStatus from '../../components/voice/MabelStatus'
import useEsperaDelModelo from '../../hooks/useEsperaDelModelo'
import { getMabelState } from '../mabelStatus'
import { streamingStatusText } from '../streamingStatus'
import {
  COLD_WAIT_HINT,
  COLD_WAIT_IN_WORDS,
  COLD_WAIT_SECONDS,
  COUNTDOWN_ALMOST_LABEL,
  COUNTDOWN_APPEARS_AT_SECONDS,
  TYPICAL_WAIT_SECONDS,
  WAIT_STAGE_SECONDS,
  thinkingStage,
  thinkingStageFor,
  waitStageFor,
} from '../../constants/llmWait'
import type { LlmStatus } from '../../hooks/useLlmPrewarm'

/**
 * La espera en un arranque en frío de Mabel-Gemma4.
 *
 * Desde el 2026-09-21 producción sirve el fine-tune en Modal, que se apaga
 * tras cinco minutos sin tráfico. Medido con él el 2026-09-26: cinco
 * arranques en frío de 139 a 201 s hasta la primera palabra. Los avisos
 * estaban calibrados con Gemini, que no tenía arranque en frío (mediana
 * 4,1 s), y a partir del segundo 45 le decían al estudiante que algo iba
 * mal y que lo volviera a intentar, cuando el modelo solo estaba
 * despertando. Y el saludo, la espera más probable en frío, ni siquiera
 * contaba el tiempo.
 *
 * Desde el cambio `espera-en-frio` hay dos perfiles, elegidos por el estado
 * vivo del modelo (`/llm/health`): el caliente y el de arranque en frío.
 * Estas pruebas recorren segundo a segundo lo que ve el estudiante —el
 * texto del hilo, la píldora bajo el avatar, la cara de Mabel y la
 * indicación de tiempo— a través del mismo gancho que usan Chat y Voz, con
 * el reloj falso.
 *
 * Los segundos salen de `constants/llmWait.ts`, para que recalibrar las
 * cifras sea cambiar solo ese bloque. Los únicos escritos aquí son los de
 * los escenarios del spec (30, 60, 100, 139, 150 y 180 s), que no dependen
 * de los cortes.
 */

const TOPE = COLD_WAIT_SECONDS.cap
/** Un segundo después del corte de fallo del caliente. */
const DESCUBRE_TARDE = WAIT_STAGE_SECONDS.stalled + 5

/** Lo que diría el perfil caliente en cualquier segundo antes del tope. */
const TEXTOS_DEL_CALIENTE = new Set(
  Array.from({ length: TOPE }, (_, s) => streamingStatusText(s)).filter(
    // El aviso de fallo es común a los dos perfiles: se excluye aquí y se
    // vigila aparte, en «ningún texto da la espera por fallida».
    (t) => !/intent/i.test(t),
  ),
)

/** Lo que cuenta como dar la espera por fallida o invitar a abandonarla. */
const FALLIDA = /intent|algo va mal|problema|demasiado|mucho más de lo normal/i

interface Props {
  estado: LlmStatus
  activa?: boolean
  primeraPalabra?: boolean
  recheck?: () => void
  variant?: 'card' | 'inline'
}

/** Chat y Voz en miniatura: el gancho, el indicador del hilo y la píldora. */
function Espera({
  estado,
  activa = true,
  primeraPalabra = false,
  recheck = () => {},
  variant = 'card',
}: Props) {
  const espera = useEsperaDelModelo({
    activa,
    estadoDelModelo: estado,
    sinPrimeraPalabra: !primeraPalabra,
    recheck,
  })
  return (
    <>
      <div data-testid="hilo">
        <StreamingIndicator
          elapsedSeconds={espera.segundos}
          stage={espera.etapa}
          profile={espera.perfil}
          hasFirstToken={primeraPalabra}
          variant={variant}
        />
      </div>
      <div data-testid="pildora">
        <MabelStatus
          state={getMabelState({
            avatarState: 'thinking',
            llmStatus: estado,
            waitStage: espera.etapa,
          })}
        />
      </div>
      <div data-testid="cara" data-cara={espera.cara} />
    </>
  )
}

interface Foto {
  s: number
  hilo: string
  cuenta: string | null
  pildora: string
  cara: number
}

function leer(s: number): Foto {
  const hilo = screen.getByTestId('hilo')
  return {
    s,
    hilo: hilo.querySelector('[aria-live]')?.textContent ?? '',
    cuenta: hilo.querySelector('.streaming-countdown')?.textContent ?? null,
    pildora: screen.getByTestId('pildora').querySelector('[role="status"]')?.textContent ?? '',
    cara: Number(screen.getByTestId('cara').dataset.cara),
  }
}

/**
 * Recorre una espera segundo a segundo. `estados` dice qué devuelve
 * `/llm/health` desde cada segundo: `{ 0: 'cold', 90: 'warm' }` es un
 * arranque en frío que termina en el segundo 90.
 */
function recorrer(
  estados: Record<number, LlmStatus>,
  hasta: number,
  extra: Omit<Props, 'estado'> = {},
  alLeer?: (foto: Foto) => void,
): Foto[] {
  let estado = estados[0]
  const vista = render(<Espera estado={estado} {...extra} />)
  const fotos: Foto[] = []
  for (let s = 0; s <= hasta; s++) {
    if (s > 0) act(() => vi.advanceTimersByTime(1000))
    if (estados[s] && estados[s] !== estado) {
      estado = estados[s]
      vista.rerender(<Espera estado={estado} {...extra} />)
    }
    const foto = leer(s)
    alLeer?.(foto)
    fotos.push(foto)
  }
  vista.unmount()
  return fotos
}

/** Cuántas veces cambia un texto a lo largo del recorrido. */
function cambios(textos: (string | null)[]): number {
  let n = 0
  for (let i = 1; i < textos.length; i++) if (textos[i] !== textos[i - 1]) n++
  return n
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('La espera distingue el modelo caliente del arranque en frío', () => {
  it('con el modelo frío, la espera usa el perfil de arranque en frío', () => {
    const fotos = recorrer({ 0: 'cold' }, TOPE - 1)

    // Desde el primer segundo: Mabel despierta, y esta primera respuesta
    // suele tardar lo que tarda un arranque. Es lo que el estudiante
    // necesita saber para no irse.
    expect(fotos[0].hilo, 'con el modelo frío, el hilo no dice que Mabel despierta').toMatch(
      /despertando/i,
    )
    expect(fotos[0].hilo).toMatch(/primera respuesta suele tardar/i)
    expect(fotos[0].pildora).toMatch(/despertando/i)

    for (const f of fotos) {
      expect(
        TEXTOS_DEL_CALIENTE.has(f.hilo),
        `en el segundo ${f.s}, con el modelo frío, el hilo usa un texto del perfil caliente: «${f.hilo}»`,
      ).toBe(false)
      expect(f.pildora, `la píldora olvida que Mabel despierta (segundo ${f.s})`).toMatch(
        /despertando/i,
      )
    }
  })

  it('con el modelo caliente, la espera sigue el perfil medido del caliente', () => {
    const fotos = recorrer({ 0: 'warm' }, TOPE)
    const en = (s: number) => fotos[s]
    const { careful, slow, unusual, stalled } = WAIT_STAGE_SECONDS

    // Los textos y los cortes de siempre, medidos para el modelo caliente.
    expect(en(0).hilo).toBe('Mabel está pensando…')
    expect(en(careful - 1).hilo).toBe('Mabel está pensando…')
    expect(en(careful).hilo).toBe('Mabel está pensando una respuesta cuidadosa…')
    expect(en(slow).hilo).toBe('Mabel se está tomando más tiempo del habitual…')
    expect(en(unusual).hilo).toBe('La respuesta está tardando. Mabel sigue trabajando en ella.')
    expect(en(stalled).hilo).toMatch(/vuelve a intentarlo/i)

    // La cuenta atrás de siempre: nada antes del umbral, los segundos que
    // faltan hasta el objetivo, «ya casi» y silencio pasada la anomalía.
    expect(en(COUNTDOWN_APPEARS_AT_SECONDS - 1).cuenta).toBeNull()
    expect(en(COUNTDOWN_APPEARS_AT_SECONDS).cuenta).toBe(
      `${TYPICAL_WAIT_SECONDS - COUNTDOWN_APPEARS_AT_SECONDS} s`,
    )
    expect(en(TYPICAL_WAIT_SECONDS).cuenta).toBe(COUNTDOWN_ALMOST_LABEL)
    expect(en(unusual).cuenta).toBeNull()

    // La píldora y la cara, por los mismos cortes.
    expect(en(0).pildora).toBe('Mabel está pensando…')
    expect(en(stalled).pildora).toBe('La respuesta está tardando demasiado')
    for (const f of fotos) {
      expect(f.cara, `la cara no sigue los cortes en el segundo ${f.s}`).toBe(thinkingStage(f.s))
      expect(f.pildora).not.toMatch(/despertando/i)
    }
  })

  it.each(['down', 'unknown'] as const)(
    'con el modelo «%s», la espera usa el perfil caliente',
    (estado) => {
      // El perfil frío es solo para `cold`. Un modelo caído o un estado que
      // no se pudo saber se esperan con el caliente: no hay motivo para
      // prometer una espera larga, y `down` ya tiene su propio aviso.
      const fotos = recorrer({ 0: estado }, WAIT_STAGE_SECONDS.stalled)
      const { careful, slow, unusual, stalled } = WAIT_STAGE_SECONDS

      expect(fotos[0].hilo, `con «${estado}», el hilo no usa el perfil caliente`).toBe(
        'Mabel está pensando…',
      )
      expect(fotos[careful].hilo).toBe('Mabel está pensando una respuesta cuidadosa…')
      expect(fotos[slow].hilo).toBe('Mabel se está tomando más tiempo del habitual…')
      expect(fotos[unusual].hilo).toBe(
        'La respuesta está tardando. Mabel sigue trabajando en ella.',
      )
      expect(fotos[stalled].hilo, 'sin el aviso de fallo del caliente a su corte').toMatch(
        /vuelve a intentarlo/i,
      )
      for (const f of fotos) {
        expect(f.hilo, `con «${estado}», el hilo habla de despertar (segundo ${f.s})`).not.toMatch(
          /despertando/i,
        )
        expect(f.cuenta, `con «${estado}», la indicación del frío en el segundo ${f.s}`).not.toBe(
          COLD_WAIT_HINT,
        )
      }
    },
  )

  it('si el modelo pasa de frío a caliente a mitad de la espera, la etapa no retrocede', () => {
    const despierta = COLD_WAIT_SECONDS.stillWaking + 10
    const recheck = vi.fn()
    const preguntas: number[] = []
    const fotos = recorrer({ 0: 'cold', [despierta]: 'warm' }, TOPE, { recheck }, (f) => {
      preguntas[f.s] = recheck.mock.calls.length
    })
    const antes = fotos[despierta - 1]

    // Lo que se veía justo antes de que el modelo terminara de arrancar
    // sigue ahí: ni el hilo ni la píldora vuelven a «Mabel está pensando…».
    expect(antes.hilo).toMatch(/sigue despertando/i)
    const alDespertar = fotos[despierta]
    expect(
      TEXTOS_DEL_CALIENTE.has(alDespertar.hilo),
      `el hilo volvió a una etapa anterior: «${alDespertar.hilo}»`,
    ).toBe(false)
    expect(alDespertar.pildora, 'la píldora volvió a una etapa anterior').not.toMatch(/pensando/i)

    // Tampoco salta a darla por fallida por haber cambiado de perfil: el
    // reloj del caliente empieza cuando el modelo ya está listo, no cuando
    // empezó la espera. Leído contra los segundos de toda la espera, el
    // perfil caliente diría «vuelve a intentarlo» justo cuando la respuesta
    // está a punto de llegar.
    for (let s = despierta; s < despierta + WAIT_STAGE_SECONDS.stalled; s++) {
      expect(
        fotos[s].hilo,
        `la espera se dio por fallida ${s - despierta} s después de que el modelo estuviera listo`,
      ).not.toMatch(FALLIDA)
    }

    // Y a partir de ahí, en ningún segundo, ni el texto, ni la píldora, ni
    // la cara bajan.
    for (let s = despierta; s < despierta + WAIT_STAGE_SECONDS.stalled; s++) {
      expect(fotos[s].hilo, `el hilo cambió en el segundo ${s}`).toBe(antes.hilo)
      expect(fotos[s].pildora, `la píldora cambió en el segundo ${s}`).toBe(antes.pildora)
      expect(fotos[s].cara, `la cara se relajó en el segundo ${s}`).toBeGreaterThanOrEqual(
        antes.cara,
      )
    }

    // Pero el perfil SÍ cambia con el estado: ya caliente, su reloj cuenta
    // desde que el modelo estuvo listo. Al cruzar su corte anómalo se vuelve
    // a preguntar por el modelo, una sola vez, y al llegar a su corte de
    // fallo la espera se da por fallida, porque con el modelo listo ya no
    // hay arranque que la explique.
    const pregunta = despierta + WAIT_STAGE_SECONDS.unusual
    expect(
      preguntas[pregunta - 1],
      'se preguntó por el modelo antes del corte del tramo caliente',
    ).toBe(0)
    expect(
      preguntas[pregunta],
      'al cruzar el corte anómalo del tramo caliente no se preguntó por el modelo',
    ).toBe(1)
    expect(preguntas[TOPE], 'se preguntó más de una vez en el mismo tramo caliente').toBe(1)
    expect(
      fotos[despierta + WAIT_STAGE_SECONDS.stalled].hilo,
      'con el modelo listo, el reloj del caliente no llegó a su corte de fallo',
    ).toMatch(/vuelve a intentarlo/i)

    // La otra dirección, la del `recheck()` al cruzar el corte anómalo: una
    // espera que empezó caliente y resultó ser un arranque en frío pasa a
    // explicarlo, y la cara no se relaja al cambiar de texto.
    const descubre = WAIT_STAGE_SECONDS.unusual + 2
    const otra = recorrer({ 0: 'warm', [descubre]: 'cold' }, COLD_WAIT_SECONDS.stillWaking)
    expect(otra[descubre].hilo).toMatch(/despertando/i)
    for (let s = 1; s < otra.length; s++) {
      expect(otra[s].cara, `la cara se relajó en el segundo ${s}`).toBeGreaterThanOrEqual(
        otra[s - 1].cara,
      )
    }
  })

  it.each(['warm', 'down', 'unknown'] as const)(
    'si el frío se descubre pasado el corte de fallo del caliente («%s» → «cold»), la espera deja de darse por fallida',
    (antes) => {
      // `/llm/health` puede tardar en decir `cold`: con el modelo cargando,
      // el sondeo puede expirar (`down`) o no llegar (`unknown`). Si el frío
      // se sabe pasado el corte de fallo del caliente, «vuelve a intentarlo»
      // ya se vio. La excepción a «no retroceder»: ese fallo era un
      // diagnóstico equivocado, y cede ante la etapa del frío que toca por el
      // tiempo transcurrido. Texto, píldora y cara siguen la etapa corregida.
      const fotos = recorrer({ 0: antes, [DESCUBRE_TARDE]: 'cold' }, TOPE)
      const esperada = waitStageFor('cold', DESCUBRE_TARDE)

      expect(fotos[DESCUBRE_TARDE - 1].hilo).toMatch(/vuelve a intentarlo/i)

      const alSaberlo = fotos[DESCUBRE_TARDE]
      expect(
        alSaberlo.hilo,
        `con el perfil frío, el hilo sigue dando la espera por fallida: «${alSaberlo.hilo}»`,
      ).not.toMatch(FALLIDA)
      expect(alSaberlo.hilo).toBe(streamingStatusText(DESCUBRE_TARDE, false, esperada))
      expect(alSaberlo.pildora, 'la píldora sigue dando la espera por fallida').toMatch(
        /despertando/i,
      )
      expect(alSaberlo.cara, 'la cara no sigue a la etapa corregida').toBe(
        thinkingStageFor(esperada),
      )

      for (const f of fotos.slice(DESCUBRE_TARDE, TOPE)) {
        expect(f.hilo, `fallida en el segundo ${f.s}, con el perfil frío`).not.toMatch(FALLIDA)
        expect(f.pildora, `fallida en la píldora en el segundo ${f.s}`).not.toMatch(FALLIDA)
      }
      expect(fotos[TOPE].hilo, 'alcanzado el tope, falta el aviso de siempre').toMatch(
        /vuelve a intentarlo/i,
      )
    },
  )

  it('una espera nueva empieza desde el principio', () => {
    // Lo que no retrocede es la etapa DENTRO de una espera. La siguiente
    // respuesta, con el modelo ya caliente, vuelve a «pensando».
    const vista = render(<Espera estado="cold" />)
    act(() => vi.advanceTimersByTime(COLD_WAIT_SECONDS.stillWaking * 1000))
    expect(leer(0).hilo).toMatch(/sigue despertando/i)

    vista.rerender(<Espera estado="warm" activa={false} />)
    act(() => vi.advanceTimersByTime(1000))
    vista.rerender(<Espera estado="warm" activa />)
    act(() => vi.advanceTimersByTime(1000))
    expect(leer(0).hilo).toBe('Mabel está pensando…')
    vista.unmount()
  })
})

describe('En un arranque en frío ninguna espera se da por fallida antes del tope', () => {
  it('en frío, ningún texto da la espera por fallida antes del tope', async () => {
    const fotos = recorrer({ 0: 'cold' }, TOPE)

    for (const f of fotos.slice(0, TOPE)) {
      expect(f.hilo, `el hilo da la espera por fallida en el segundo ${f.s}`).not.toMatch(FALLIDA)
      expect(f.pildora, `la píldora da la espera por fallida en el segundo ${f.s}`).not.toMatch(
        FALLIDA,
      )
    }
    // Los arranques medidos, explícitos: el del escenario del spec (139 s)
    // y el más lento de la medición del 2026-09-26.
    for (const s of [139, COLD_WAIT_SECONDS.usualMax]) {
      expect(fotos[s].hilo, `segundo ${s}`).not.toMatch(FALLIDA)
      expect(fotos[s].pildora, `segundo ${s}`).not.toMatch(FALLIDA)
    }

    // Alcanzado el tope, el aviso de siempre.
    expect(fotos[TOPE].hilo).toMatch(/vuelve a intentarlo/i)
    expect(fotos[TOPE].pildora).toBe('La respuesta está tardando demasiado')

    // El chip de la cabecera, que es lo que ve quien no tiene el avatar a
    // la vista (móvil), tampoco.
    vi.useRealTimers()
    const usuario = userEvent.setup()
    render(<LlmStatusChip status="cold" />)
    const chip = screen.getByRole('button')
    expect(chip.getAttribute('aria-label')).not.toMatch(FALLIDA)
    await usuario.click(chip)
    expect(screen.getByRole('dialog', { name: /estado de mabel/i }).textContent).not.toMatch(
      FALLIDA,
    )
  })
})

describe('La cuenta atrás nunca se congela ni promete lo que no sostiene', () => {
  it('en frío no hay cuenta atrás por segundos ni un «ya casi» fijo', () => {
    const fotos = recorrer({ 0: 'cold' }, TOPE)
    const cuentas = fotos.map((f) => f.cuenta)

    for (const f of fotos) {
      expect(f.cuenta, `«0 s» en el segundo ${f.s}`).not.toBe('0 s')
      expect(f.cuenta, `«ya casi» en el segundo ${f.s}`).not.toBe(COUNTDOWN_ALMOST_LABEL)
      expect(f.cuenta ?? '', `cuenta atrás por segundos en el segundo ${f.s}`).not.toMatch(
        /^\s*\d+\s*s\s*$/,
      )
    }
    // Gruesa: una indicación que cambia cada segundo no lo es. Como mucho
    // aparece y desaparece.
    expect(cambios(cuentas), 'la indicación de tiempo cambia demasiadas veces').toBeLessThanOrEqual(
      2,
    )
    // Los segundos del escenario, explícitos: si hay indicación, es la
    // gruesa, en minutos.
    for (const s of [30, 60, 100, 139]) {
      const cuenta = fotos[s].cuenta
      if (cuenta !== null) expect(cuenta, `segundo ${s}`).toBe(COLD_WAIT_HINT)
    }
    expect(COLD_WAIT_HINT).toMatch(/min/)
  })

  it('la indicación del frío dice cuánto suele durar, y se ve a los 150 y a los 180 s', () => {
    // Es la duración típica de un arranque, no el tiempo que queda, y lo
    // dice: «suele tardar…». En el hueco donde el caliente cuenta los
    // segundos que faltan, una cifra sin rótulo se leería como lo que falta.
    expect(COLD_WAIT_HINT, 'la indicación no dice que es lo que suele tardar').toMatch(
      /^suele tardar /,
    )
    const fotos = recorrer({ 0: 'cold' }, TOPE)
    for (const s of [150, 180]) {
      expect(fotos[s].cuenta, `sin la indicación del frío en el segundo ${s}`).toBe(COLD_WAIT_HINT)
    }
  })

  it('pasado lo medido, la indicación del frío desaparece', () => {
    // Pasado el arranque más lento medido, «suele tardar» ya no describe
    // esta espera: se calla y deja hablar al texto, como la cuenta atrás del
    // caliente se calla pasada la anomalía.
    const fotos = recorrer({ 0: 'cold' }, TOPE)
    expect(fotos[COLD_WAIT_SECONDS.usualMax].cuenta).toBe(COLD_WAIT_HINT)
    for (let s = COLD_WAIT_SECONDS.usualMax + 1; s <= TOPE; s++) {
      expect(fotos[s].cuenta, `la indicación sigue en el segundo ${s}, pasado lo medido`).toBeNull()
    }
  })

  it('con el modelo ya listo, la indicación del frío desaparece', () => {
    // El modelo terminó de arrancar: la etapa no retrocede (el texto sigue
    // diciendo que despertaba), pero ya no hay arranque que medir.
    const despierta = 150
    const fotos = recorrer({ 0: 'cold', [despierta]: 'warm' }, TOPE)
    expect(fotos[despierta - 1].cuenta).toBe(COLD_WAIT_HINT)
    for (let s = despierta; s <= TOPE; s++) {
      expect(
        fotos[s].cuenta,
        `la indicación del frío sigue en el segundo ${s}, con el modelo ya listo`,
      ).toBeNull()
    }
  })
})

describe('El lector de pantalla recibe solo los cambios de etapa', () => {
  // Los recorridos que puede tener una espera real: los dos perfiles puros
  // y los cambios de estado a mitad (el primer sondeo que llega tarde, el
  // `recheck()` que descubre el arranque, el frío que se sabe pasado el
  // corte de fallo y el arranque que termina).
  const RECORRIDOS: [string, Record<number, LlmStatus>][] = [
    ['caliente', { 0: 'warm' }],
    ['en frío', { 0: 'cold' }],
    ['primer sondeo en frío', { 0: 'unknown', 2: 'cold' }],
    ['frío descubierto por el recheck', { 0: 'warm', [WAIT_STAGE_SECONDS.unusual + 2]: 'cold' }],
    ['frío descubierto tarde', { 0: 'warm', [DESCUBRE_TARDE]: 'cold' }],
    ['caído y luego frío', { 0: 'down', [DESCUBRE_TARDE]: 'cold' }],
    ['frío que despierta', { 0: 'cold', [COLD_WAIT_SECONDS.stillWaking + 30]: 'warm' }],
  ]

  describe.each(['card', 'inline'] as const)('variante %s', (variant) => {
    it.each(RECORRIDOS)(
      'en toda la espera, la región viva cambia pocas veces (%s)',
      (_nombre, estados) => {
        const fotos = recorrer(estados, TOPE, { variant }, () => {
          const hilo = screen.getByTestId('hilo')
          const cifra = hilo.querySelector('.streaming-countdown')
          if (cifra) {
            expect(
              cifra.closest('[aria-live], [role="status"]'),
              `la indicación de tiempo está DENTRO de una región viva: «${cifra.textContent}»`,
            ).toBeNull()
            expect(cifra.getAttribute('aria-hidden')).toBe('true')
          }
          for (const region of document.querySelectorAll('[aria-live], [role="status"]')) {
            expect(region.textContent, 'una cifra dentro de una región viva').not.toMatch(/\d/)
          }
        })

        // Entre el envío y el tope: el tope termina la espera con el aviso
        // de siempre, y ese último cambio no cuenta.
        const antesDelTope = fotos.slice(0, TOPE)
        expect(
          cambios(antesDelTope.map((f) => f.hilo)),
          'el texto del hilo se anuncia demasiadas veces',
        ).toBeLessThanOrEqual(6)
        expect(
          cambios(antesDelTope.map((f) => f.pildora)),
          'la píldora se anuncia demasiadas veces',
        ).toBeLessThanOrEqual(6)
      },
    )
  })

  it('la duración típica del arranque se anuncia una sola vez, en palabras', () => {
    // Quien usa lector de pantalla no ve la indicación gruesa, que va con
    // `aria-hidden`. La magnitud le llega una vez, en palabras y sin cifras,
    // con el texto de «despertando». Mientras ese texto está en pantalla, la
    // indicación no lo repite al lado.
    const fotos = recorrer({ 0: 'cold' }, TOPE)
    expect(fotos[0].hilo, 'el texto de «despertando» no dice cuánto suele tardar').toContain(
      COLD_WAIT_IN_WORDS,
    )
    for (let s = 0; s < COLD_WAIT_SECONDS.stillWaking; s++) {
      expect(
        fotos[s].cuenta,
        `la indicación repite al lado lo que el texto ya dice (segundo ${s})`,
      ).toBeNull()
    }
    const conLaDuracion = new Set(
      fotos.map((f) => f.hilo).filter((texto) => texto.includes(COLD_WAIT_IN_WORDS)),
    )
    expect(conLaDuracion.size, 'la duración se anuncia en más de un texto').toBe(1)

    // Las palabras y la indicación dicen lo mismo.
    const EN_PALABRAS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete']
    const [desde, hasta] = (COLD_WAIT_HINT.match(/\d+/g) ?? []).map(Number)
    expect(COLD_WAIT_IN_WORDS).toContain(EN_PALABRAS[desde])
    expect(COLD_WAIT_IN_WORDS).toContain(EN_PALABRAS[hasta])
  })
})

describe('El estado del modelo se refresca cuando importa', () => {
  it('al cruzar el corte anómalo sin primera palabra, se vuelve a preguntar por el modelo', () => {
    // El sondeo es de 30 s y el servidor cachea 15 s: el estado puede ir
    // hasta 45 s por detrás. Una comprobación puntual al cruzar el corte
    // descubre a tiempo un arranque en frío que empezó con el modelo
    // «caliente» en pantalla.
    const recheck = vi.fn()
    const vista = render(<Espera estado="warm" recheck={recheck} />)
    act(() => vi.advanceTimersByTime((WAIT_STAGE_SECONDS.unusual - 1) * 1000))
    expect(recheck, 'se preguntó antes del corte').not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1000))
    expect(
      recheck,
      'al cruzar el corte anómalo no se preguntó por el modelo',
    ).toHaveBeenCalledTimes(1)

    act(() => vi.advanceTimersByTime(WAIT_STAGE_SECONDS.stalled * 1000))
    expect(recheck, 'una sola vez por espera, no en cada segundo').toHaveBeenCalledTimes(1)
    vista.unmount()
  })

  it('con la primera palabra en pantalla, o con el modelo frío, no se pregunta', () => {
    const recheck = vi.fn()
    const escribiendo = render(<Espera estado="warm" primeraPalabra recheck={recheck} />)
    act(() => vi.advanceTimersByTime(WAIT_STAGE_SECONDS.stalled * 1000))
    escribiendo.unmount()

    const enFrio = render(<Espera estado="cold" recheck={recheck} />)
    act(() => vi.advanceTimersByTime(WAIT_STAGE_SECONDS.stalled * 1000))
    enFrio.unmount()

    expect(recheck).not.toHaveBeenCalled()
  })
})

describe('Los textos de los dos perfiles', () => {
  it('ningún texto del perfil frío nombra cifras', () => {
    // La misma invariante que `avisos-de-espera.test.tsx` vigila en el
    // perfil caliente: una cifra escrita a mano en una frase es lo que
    // envejeció mal cuatro veces seguidas. La duración típica va en
    // palabras, sacadas de las constantes, y la única cifra del perfil frío
    // es la indicación gruesa, fuera de la región viva.
    const fotos = recorrer({ 0: 'cold' }, TOPE)
    for (const f of fotos) {
      expect(f.hilo, `cifra en el hilo en el segundo ${f.s}`).not.toMatch(/\d/)
      expect(f.pildora, `cifra en la píldora en el segundo ${f.s}`).not.toMatch(/\d/)
    }
  })
})
