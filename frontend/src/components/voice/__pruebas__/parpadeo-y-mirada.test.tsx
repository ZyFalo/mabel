import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render } from '@testing-library/react'
// `?raw` trae la hoja de estilos como texto, igual que en
// `tokens-de-color.test.ts` y por el mismo motivo: jsdom no resuelve
// `var()`, ni `calc()`, ni `clamp()`, así que medir con
// `getComputedStyle` devolvería cadenas vacías. Lo que se comprueba aquí
// son los valores declarados, que es de donde sale todo lo demás.
import cssFuente from '../LayeredMabelAvatar.css?raw'
import LayeredMabelAvatar, { BLINK_CLOSED_MS, IRIS_SHIFT_MAX_Y } from '../LayeredMabelAvatar'

/**
 * Las dos formas que tenía la cara de Mabel de romperse durante la
 * espera. Las dos las vio el PO en producción, y ninguna se reproduce
 * mirando el componente en reposo: hay que cambiarle el estado en el
 * milisegundo exacto, o medir cuánto se mueve el iris.
 *
 * 1. LOS OJOS DESAPARECÍAN. El parpadeo es una cadena de temporizadores
 *    que pone `blinking` a true durante `BLINK_CLOSED_MS`. La limpieza
 *    del efecto cancelaba los temporizadores pero no restablecía
 *    `blinking`, así que si `state` o `thinkingStage` cambiaban dentro de
 *    esa ventana, el `setBlinking(false)` pendiente se iba con el
 *    temporizador y las cuatro capas del ojo se quedaban en `opacity: 0`
 *    hasta el ciclo siguiente: de 1,2 a 5,6 s de cara sin ojos. Durante
 *    una espera la etapa puede cambiar tres veces —5 s, 10 s y 20 s—, o
 *    sea tres oportunidades por espera.
 *
 * 2. EL IRIS SE SALÍA DEL PÁRPADO. `--gaze-y` se calibró (`33ea6a5`)
 *    cuando el desplazamiento movía el ojo ENTERO y nada podía asomar;
 *    tres horas después (`badb910`) el ojo se partió en párpado fijo e
 *    iris móvil y los valores se quedaron como estaban. El iris pasó a
 *    subir solo, hasta más de medio ojo, detrás de un párpado inmóvil.
 *
 * Nada de esto lo ve el tipado ni el linter: son errores de cantidad y
 * de momento, no de forma.
 */

/** Las cuatro capas del ojo: dos párpados y dos iris. Parpadean juntas. */
const CAPAS_DE_OJO = '.layered-mabel__eye, .layered-mabel__iris'
const CERRADA = 'layered-mabel__eye--closed'

function ojosCerrados(container: HTMLElement): number {
  const capas = [...container.querySelectorAll(CAPAS_DE_OJO)]
  return capas.filter((c) => c.classList.contains(CERRADA)).length
}

/** Cuerpo de una regla del CSS, sin sus comentarios. */
function cuerpoDeRegla(selector: RegExp): string {
  const m = cssFuente.match(selector)
  if (!m) throw new Error(`no se encontró la regla ${selector} en LayeredMabelAvatar.css`)
  return m[1].replace(/\/\*[\s\S]*?\*\//g, '')
}

/** El tope de desplazamiento del iris tal y como lo declara el CSS. */
function topeDeclaradoEnCss(): number {
  // `(?:^|\n)` y no `\n`: la regla raíz abre el archivo, sin salto delante.
  const cuerpo = cuerpoDeRegla(/(?:^|\n)\.layered-mabel\s*\{([\s\S]*?)\n\}/)
  const m = cuerpo.match(/--iris-shift-max:\s*(-?[\d.]+)px/)
  if (!m) throw new Error('`--iris-shift-max` desapareció de .layered-mabel')
  return parseFloat(m[1])
}

/** Lo que cada etapa de espera suma a la mirada, en píxeles de pantalla. */
function gazePorEtapa(): Record<string, number> {
  const etapas: Record<string, number> = {}
  for (const m of cssFuente.matchAll(
    /data-thinking-stage='(\d)'\]\s*\{\s*--gaze-y:\s*(-?[\d.]+)px/g,
  )) {
    etapas[m[1]] = parseFloat(m[2])
  }
  return etapas
}

/** Las duraciones del fundido del párpado declaradas en el CSS. */
function fundidosDeclarados(): number[] {
  return [...cssFuente.matchAll(/--blink-fade:\s*([\d.]+)ms/g)].map((m) => parseFloat(m[1]))
}

/**
 * Reproduce lo que hace el navegador con el eje vertical del iris: suma
 * los dos mandos que escriben en él —el puntero y la mirada de espera— y
 * aplica el recorte declarado en la propia regla.
 *
 * Se lee el `clamp` del CSS en vez de darlo por hecho: si alguien lo
 * quita, esta función devuelve la suma sin recortar y las pruebas de
 * amplitud caen, que es exactamente lo que deben hacer.
 */
function desplazamientoVertical(gazeY: number, punteroY: number): number {
  const suma = gazeY + punteroY
  const translate = cuerpoDeRegla(/(?:^|\n)\.layered-mabel__iris\s*\{([\s\S]*?)\n\}/).match(
    /translate:\s*([^;]+);/,
  )
  if (!translate) throw new Error('el iris dejó de declarar `translate`')
  const acotado =
    /clamp\(/.test(translate[1]) &&
    (translate[1].match(/--iris-shift-max/g) ?? []).length >= 2 &&
    /var\(--eye-y/.test(translate[1]) &&
    /var\(--gaze-y/.test(translate[1])
  if (!acotado) return suma
  const tope = topeDeclaradoEnCss()
  return Math.min(tope, Math.max(-tope, suma))
}

const ETAPAS = Object.entries(gazePorEtapa())

describe('El parpadeo de Mabel', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // Sin esto el ritmo del parpadeo es aleatorio y la prueba no sabría
    // cuándo avanzar el reloj. Con 0, la primera espera dura justo el
    // mínimo de la etapa (1200 ms cuando lleva rato pensando).
    vi.spyOn(Math, 'random').mockReturnValue(0)
  })
  afterEach(() => vi.useRealTimers())

  const montar = (stage = 2) =>
    render(<LayeredMabelAvatar state="thinking" thinkingStage={stage} />)

  it('cierra los cuatro ojos y los vuelve a abrir', async () => {
    // Además de comprobar el gesto, esta prueba vigila el entorno: si el
    // `matchMedia` de `test/setup.ts` devolviera `matches: true`, el
    // componente entendería que se pidió menos movimiento y NO parpadearía,
    // y las tres pruebas siguientes pasarían sin probar nada.
    const { container } = montar()
    expect(ojosCerrados(container), 'los ojos nacen cerrados').toBe(0)

    await act(async () => {
      vi.advanceTimersByTime(1200)
    })
    expect(
      ojosCerrados(container),
      'el parpadeo no llegó a cerrar los ojos: o cambió el ritmo, o el componente cree que se pidió menos movimiento',
    ).toBe(4)

    await act(async () => {
      vi.advanceTimersByTime(BLINK_CLOSED_MS)
    })
    expect(ojosCerrados(container), 'los ojos se quedaron cerrados solos').toBe(0)
  })

  it('cambiar de estado a mitad del parpadeo no deja la cara sin ojos', async () => {
    const { container, rerender } = montar()
    await act(async () => {
      vi.advanceTimersByTime(1200)
    })
    expect(ojosCerrados(container), 'no se llegó a la situación que se quería probar').toBe(4)

    // Mabel empieza a hablar justo en los ~130 ms que dura el parpadeo.
    await act(async () => {
      rerender(<LayeredMabelAvatar state="speaking" thinkingStage={2} />)
    })

    expect(
      ojosCerrados(container),
      'los ojos quedaron invisibles: la limpieza del efecto canceló el temporizador que iba a reabrirlos y nadie restableció `blinking`',
    ).toBe(0)
  })

  it('subir de etapa a mitad del parpadeo tampoco', async () => {
    // Este es el caso real: la etapa sube a los 5 s, 10 s y 20 s sin que
    // el estudiante toque nada.
    const { container, rerender } = montar()
    await act(async () => {
      vi.advanceTimersByTime(1200)
    })
    expect(ojosCerrados(container), 'no se llegó a la situación que se quería probar').toBe(4)

    await act(async () => {
      rerender(<LayeredMabelAvatar state="thinking" thinkingStage={3} />)
    })

    expect(
      ojosCerrados(container),
      'los ojos quedaron invisibles al pasar de la etapa 2 a la 3',
    ).toBe(0)
  })

  it('los ojos llegan a estar cerrados de verdad, no a medio fundir', () => {
    // Si el fundido de opacidad dura lo mismo que el cierre, la opacidad
    // empieza a volver justo al llegar a 0: no hay ni un instante con los
    // ojos cerrados y el gesto se lee como un desvanecido. Es lo que
    // pasaba con 120 ms y 120 ms.
    const fundidos = fundidosDeclarados()
    expect(fundidos.length, 'el CSS dejó de declarar `--blink-fade`').toBeGreaterThanOrEqual(2)

    const masLento = Math.max(...fundidos)
    expect(
      masLento,
      `el fundido del párpado (${masLento} ms) dura tanto o más que el cierre (${BLINK_CLOSED_MS} ms), así que la opacidad nunca llega a 0`,
    ).toBeLessThan(BLINK_CLOSED_MS)
  })
})

describe('La mirada de Mabel mientras espera', () => {
  it('el CSS y el componente declaran el mismo tope', () => {
    // El tope está repetido —el componente lo necesita para el puntero y
    // el CSS para la mirada de espera— y nada obliga a que coincidan.
    expect(
      topeDeclaradoEnCss(),
      'el tope del CSS (`--iris-shift-max`) y el del componente (`IRIS_SHIFT_MAX_Y`) se separaron',
    ).toBeCloseTo(IRIS_SHIFT_MAX_Y, 5)
  })

  it('las tres etapas se notan y van a más', () => {
    // Recortar la amplitud no puede acabar borrando el gesto: si las tres
    // etapas fueran 0, todo lo de abajo pasaría igual y Mabel volvería a
    // sostener la misma cara durante los 90 s de arranque en frío.
    expect(ETAPAS.length, 'desaparecieron etapas de espera del CSS').toBe(3)
    const [e1, e2, e3] = ETAPAS.map(([, px]) => px)
    expect(e1, 'la etapa 1 ya no levanta la mirada').toBeLessThan(0)
    expect(e2, 'la etapa 2 no levanta la mirada más que la 1').toBeLessThan(e1)
    expect(e3, 'la etapa 3 no levanta la mirada más que la 2').toBeLessThan(e2)
  })

  it.each(ETAPAS)('la etapa %s no saca el iris del párpado por sí sola', (_etapa, px) => {
    // El iris mide 26 unidades de alto en un lienzo de 912×1173 que se
    // dibuja al 21-36 % de su tamaño, así que cada píxel de pantalla vale
    // entre 2,8 y 4,8 unidades: −4 px movían el iris más de medio ojo.
    expect(
      Math.abs(px),
      `la etapa ${_etapa} desplaza el iris ${Math.abs(px)} px, por encima del tope medido de ${IRIS_SHIFT_MAX_Y} px`,
    ).toBeLessThanOrEqual(IRIS_SHIFT_MAX_Y)
  })

  it.each(ETAPAS)('la etapa %s tampoco lo saca sumada al puntero', (_etapa, px) => {
    // Las dos miradas se suman, y el puntero puede aportar el tope entero
    // hacia arriba. Es el caso que se veía en producción: espera larga
    // con el cursor en la parte de arriba de la pantalla.
    for (const puntero of [-IRIS_SHIFT_MAX_Y, 0, IRIS_SHIFT_MAX_Y]) {
      const total = desplazamientoVertical(px, puntero)
      expect(
        Math.abs(total),
        `con el puntero en ${puntero} px la etapa ${_etapa} desplaza el iris ${Math.abs(total).toFixed(2)} px, por encima del tope de ${IRIS_SHIFT_MAX_Y} px`,
      ).toBeLessThanOrEqual(IRIS_SHIFT_MAX_Y + 1e-9)
    }
  })
})
