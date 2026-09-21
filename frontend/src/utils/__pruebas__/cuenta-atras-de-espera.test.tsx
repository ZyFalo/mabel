import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'

import StreamingIndicator from '../../components/chat/StreamingIndicator'
import { streamingStatusText, waitCountdownLabel } from '../streamingStatus'
import {
  COUNTDOWN_ALMOST_LABEL,
  COUNTDOWN_APPEARS_AT_SECONDS,
  TYPICAL_WAIT_SECONDS,
  WAIT_STAGE_SECONDS,
} from '../../constants/llmWait'

/**
 * La cuenta atrás de la espera del modelo.
 *
 * Lo que se vigila aquí no es que el número exista, sino las cuatro formas
 * en que una cuenta atrás honesta se convierte en una que miente:
 *
 *   1. Apareciendo desde el segundo 0. La mediana medida en producción es
 *      4,1 s (149 respuestas, 2026-09-21): un contador que arranque de
 *      inmediato parpadea y se va antes de que nadie lo lea, y más de la
 *      mitad de las veces sobra por completo.
 *   2. Congelándose en «0 s» al agotarse. Un cero que no avanza es la
 *      señal más rápida de que una pantalla está colgada — y sería falso,
 *      porque el modelo sigue trabajando.
 *   3. Sosteniendo «ya casi» indefinidamente. En el segundo 90, «ya casi»
 *      es exactamente el mismo error que cometía el «puede tardar hasta 90
 *      segundos» que esto reemplaza.
 *   4. Quedándose en pantalla cuando la respuesta ya empezó a llegar.
 *
 * Y una quinta, que es el riesgo de accesibilidad y la razón principal de
 * este archivo: la cifra NO puede estar dentro de la región `aria-live`.
 * Un número que baja cada segundo ahí dentro son decenas de anuncios
 * seguidos de lector de pantalla, que tapan el hilo de la conversación.
 * Quien escucha la pantalla necesita el cambio de etapa (cuatro veces como
 * máximo), no el tictac.
 */

const VARIANTES = ['card', 'inline'] as const

/** La región viva y la cifra de un render, para compararlas. */
function partes(contenedor: HTMLElement) {
  const regiones = contenedor.querySelectorAll('[aria-live]')
  return {
    regiones,
    region: regiones[0] as HTMLElement | undefined,
    cifra: contenedor.querySelector('.streaming-countdown') as HTMLElement | null,
  }
}

describe('Cuándo se ve la cuenta atrás', () => {
  it('no aparece en los primeros segundos, que es cuando llega la mayoría', () => {
    for (let s = 0; s < COUNTDOWN_APPEARS_AT_SECONDS; s++) {
      expect(
        waitCountdownLabel(s),
        `hay cuenta atrás en el segundo ${s}, antes del umbral: parpadearía y se iría sin que nadie la lea`,
      ).toBeNull()
    }
  })

  it('aparece cuando la espera ya se alargó, diciendo los segundos que faltan', () => {
    // Entre el umbral y el objetivo, la resta exacta: nada de una barra
    // decorativa que avanza a su ritmo.
    for (let s = COUNTDOWN_APPEARS_AT_SECONDS; s < TYPICAL_WAIT_SECONDS; s++) {
      expect(waitCountdownLabel(s), `mal contado en el segundo ${s}`).toBe(
        `${TYPICAL_WAIT_SECONDS - s} s`,
      )
    }
    // El primer segundo visible y el último, explícitos, para que se lea
    // qué ve el estudiante y no solo la fórmula.
    expect(waitCountdownLabel(5)).toBe('5 s')
    expect(waitCountdownLabel(9)).toBe('1 s')
  })

  it('al agotarse el objetivo dice «ya casi», y nunca un cero congelado', () => {
    for (let s = TYPICAL_WAIT_SECONDS; s < WAIT_STAGE_SECONDS.unusual; s++) {
      expect(waitCountdownLabel(s), `no dice «ya casi» en el segundo ${s}`).toBe(
        COUNTDOWN_ALMOST_LABEL,
      )
    }
    // Barrido largo: en ningún segundo imaginable puede salir un «0 s».
    for (let s = 0; s <= 200; s++) {
      expect(waitCountdownLabel(s), `cero congelado en el segundo ${s}`).not.toBe('0 s')
    }
  })

  it('deja de prometer cuando la espera ya es anómala', () => {
    // Pasado el 97 % de lo medido, la cuenta atrás se calla: sostener «ya
    // casi» en el segundo 90 sería la misma mentira que prometer 90 s.
    for (const s of [WAIT_STAGE_SECONDS.unusual, 30, WAIT_STAGE_SECONDS.stalled, 90, 141]) {
      expect(waitCountdownLabel(s), `sigue prometiendo en el segundo ${s}`).toBeNull()
    }
  })

  it('desaparece en cuanto llega la primera palabra', () => {
    // No hace falta un temporizador que la apague: si hay token, no hay
    // nada que contar. Incluso con el elapsed acumulado de una espera larga.
    for (const s of [0, 6, 12, 30, 90]) {
      expect(
        waitCountdownLabel(s, true),
        `cuenta atrás visible en el segundo ${s} con la respuesta ya llegando`,
      ).toBeNull()
    }
  })

  it('cuenta en segundos enteros, no en decimales del reloj', () => {
    // `useElapsedSeconds` hace tick cada 500 ms; un 6,5 no puede pintar
    // «3,5 s» en pantalla.
    expect(waitCountdownLabel(6.9)).toBe('4 s')
  })
})

describe('La cifra no se anuncia; el cambio de etapa sí', () => {
  it.each(VARIANTES)('la cifra queda fuera de la región viva (%s)', (variant) => {
    const { container } = render(
      <StreamingIndicator elapsedSeconds={7} hasFirstToken={false} variant={variant} />,
    )
    const { region, cifra, regiones } = partes(container)

    expect(cifra, 'no se pintó ninguna cuenta atrás en el segundo 7').not.toBeNull()
    expect(cifra).toHaveTextContent('3 s')
    expect(regiones.length, 'más de una región viva: el aviso se anunciaría por duplicado').toBe(1)
    expect(
      region!.contains(cifra!),
      'la cifra está DENTRO del aria-live: un lector de pantalla anunciaría un número nuevo cada segundo',
    ).toBe(false)
    expect(cifra!.closest('[aria-live]'), 'la cifra cuelga de una región viva').toBeNull()
    expect(region!.textContent, 'el número se cuela en el texto que se anuncia').not.toMatch(/\d/)
    // Cinturón y tirantes: fuera de la región viva Y oculta al árbol de
    // accesibilidad, porque la conducta de los AT ante cambios en nodos
    // ocultos no es uniforme.
    expect(cifra!.getAttribute('aria-hidden')).toBe('true')
  })

  it.each(VARIANTES)('en la región viva va el texto de la etapa (%s)', (variant) => {
    const { container } = render(
      <StreamingIndicator elapsedSeconds={7} hasFirstToken={false} variant={variant} />,
    )
    // Esto es lo que SÍ debe oírse, y cambia cuatro veces como máximo.
    expect(partes(container).region).toHaveTextContent(streamingStatusText(7))
  })

  it.each(VARIANTES)('sin cifra antes del umbral, aunque ya se esté esperando (%s)', (variant) => {
    const { container } = render(
      <StreamingIndicator elapsedSeconds={2} hasFirstToken={false} variant={variant} />,
    )
    expect(partes(container).cifra).toBeNull()
  })

  it.each(VARIANTES)('con la primera palabra no queda cifra en pantalla (%s)', (variant) => {
    const { container } = render(
      <StreamingIndicator elapsedSeconds={12} hasFirstToken variant={variant} />,
    )
    const { region, cifra } = partes(container)
    expect(cifra, 'la cuenta atrás sobrevivió a la llegada de la respuesta').toBeNull()
    expect(region).toHaveTextContent('Mabel está escribiendo…')
  })
})
