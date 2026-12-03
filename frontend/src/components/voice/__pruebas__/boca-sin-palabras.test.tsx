import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render } from '@testing-library/react'
import LayeredMabelAvatar from '../LayeredMabelAvatar'

/**
 * La boca, cuando la voz no dice dónde empieza cada palabra (2026-12-02).
 *
 * El ciclo fijo de respaldo solo corría sin `wordTick`, y el chat y el modo voz
 * siempre lo pasan: con una voz que no informa las palabras (las de Google en
 * Chrome para Windows y Android) la boca se quedaba quieta mientras Mabel
 * hablaba. La tesis promete lo contrario (3.7.11.7): la boca arranca a ritmo
 * fijo, la primera palabra real le cede el control a la voz para siempre, y
 * «en ningún caso el avatar queda con la boca inmóvil mientras suena la voz».
 */

const REPOSO = 'Boca/boca.svg'
const boca = (c: HTMLElement) =>
  (c.querySelector('.layered-mabel__mouth') as HTMLImageElement).getAttribute('src') ?? ''

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('la boca de Mabel mientras habla', () => {
  it('con una voz que no informa las palabras, la boca nunca se queda quieta', () => {
    const { container } = render(<LayeredMabelAvatar state="speaking" wordTick={0} />)
    // En cada par de ciclos hay al menos una boca abierta: el ciclo fijo alterna
    // seis formas y solo una es la de reposo. Al empezar a hablar la boca se abre
    // una vez y se cierra a los 360 ms; antes, desde ahí y hasta que arrancaba el
    // ciclo (nunca, o a los 700 ms), se quedaba quieta mientras sonaba la voz.
    for (let tramo = 1; tramo <= 6; tramo++) {
      const formas: string[] = []
      for (let i = 0; i < 2; i++) {
        act(() => {
          vi.advanceTimersByTime(130)
        })
        formas.push(boca(container))
      }
      expect(
        formas.some((src) => !src.includes(REPOSO)),
        `la boca se quedó quieta en el tramo ${tramo} mientras Mabel hablaba`,
      ).toBe(true)
    }
  })

  it('con una voz que sí las informa, la boca sigue a la voz y respeta sus pausas', () => {
    const { container, rerender } = render(<LayeredMabelAvatar state="speaking" wordTick={0} />)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    rerender(<LayeredMabelAvatar state="speaking" wordTick={1} />)
    expect(boca(container), 'la palabra no abrió la boca').toMatch(/Boca\/Boca[AEIOU]\.svg/)
    // Sin más palabras, la boca vuelve al reposo y no arranca el ciclo fijo:
    // es una pausa de la voz, no una voz sin señal.
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(boca(container)).toContain(REPOSO)
  })

  it('si la primera palabra llega tarde, el ciclo fijo para y manda la voz', () => {
    const { container, rerender } = render(<LayeredMabelAvatar state="speaking" wordTick={0} />)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    rerender(<LayeredMabelAvatar state="speaking" wordTick={1} />)
    act(() => {
      vi.advanceTimersByTime(800)
    })
    expect(boca(container), 'el ciclo fijo siguió después de llegar una palabra').toContain(REPOSO)
  })

  it('sin wordTick (Inicio), ciclo fijo desde el principio, como antes', () => {
    const { container } = render(<LayeredMabelAvatar state="speaking" />)
    const vistas = new Set<string>()
    for (let i = 0; i < 6; i++) {
      act(() => {
        vi.advanceTimersByTime(130)
      })
      vistas.add(boca(container))
    }
    expect(vistas.size).toBeGreaterThan(3)
  })

  it('al dejar de hablar, la boca vuelve al reposo', () => {
    const { container, rerender } = render(<LayeredMabelAvatar state="speaking" wordTick={0} />)
    act(() => {
      vi.advanceTimersByTime(1200)
    })
    rerender(<LayeredMabelAvatar state="idle" wordTick={0} />)
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(boca(container)).toContain(REPOSO)
  })
})
