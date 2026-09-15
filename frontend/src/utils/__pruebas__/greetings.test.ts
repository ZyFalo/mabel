import { describe, it, expect } from 'vitest'
import {
  GREETING_POOLS,
  MAX_GREETING_LENGTH,
  getGreetingPeriod,
  getTimedGreeting,
  type GreetingPeriod,
} from '../greetings'

const FRANJAS: GreetingPeriod[] = ['morning', 'afternoon', 'evening', 'late_night']
const TODAS = FRANJAS.flatMap((f) => GREETING_POOLS[f].map((frase) => [f, frase] as const))

/** Una fecha con la hora exacta que se quiera probar (el día da igual). */
const aLas = (hora: number) => new Date(2026, 8, 15, hora, 30, 0)

describe('repertorio de saludos', () => {
  it('cada franja tiene al menos 20 frases', () => {
    for (const franja of FRANJAS) {
      expect(GREETING_POOLS[franja].length, `pocas frases en ${franja}`).toBeGreaterThanOrEqual(20)
    }
  })

  it('la madrugada tiene repertorio propio, no el de la noche', () => {
    // La razón de existir de la cuarta franja: a las 3am la persona que abre
    // Mabel no es la misma que a las 8pm. Si alguien vuelve a apuntar
    // `late_night` al pool de `evening`, esto lo detiene.
    expect(GREETING_POOLS.late_night).not.toBe(GREETING_POOLS.evening)
    const noche = new Set(GREETING_POOLS.evening)
    const compartidas = GREETING_POOLS.late_night.filter((f) => noche.has(f))
    expect(compartidas, 'frases repetidas entre noche y madrugada').toEqual([])
  })

  it('no repite frases dentro de una misma franja', () => {
    for (const franja of FRANJAS) {
      const pool = GREETING_POOLS[franja]
      expect(new Set(pool).size, `frases duplicadas en ${franja}`).toBe(pool.length)
    }
  })

  it('ninguna frase supera el largo máximo del H1', () => {
    // A 32 px en Fraunces, pasarse de aquí parte el saludo en dos líneas.
    for (const [franja, frase] of TODAS) {
      expect(frase.length, `demasiado larga en ${franja}: ${frase}`).toBeLessThanOrEqual(
        MAX_GREETING_LENGTH,
      )
    }
  })

  it('ninguna frase lleva marcas de género', () => {
    // El estudiante puede ser de cualquier género y el saludo se pinta antes
    // de que exista cualquier dato sobre él. Nada de «listo/lista» ni de
    // parches tipo «sol@» o «cansadx».
    const GENERO =
      /\b(list[oa]s?|cansad[oa]s?|sol[oa]s?|tranquil[oa]s?|bienvenid[oa]s?|preocupad[oa]s?|content[oa]s?|agotad[oa]s?|despiert[oa]s?|dispuest[oa]s?|segur[oa]s?|ocupad[oa]s?|nuev[oa]s? por aquí)\b/iu
    // Y tampoco los parches tipo «sol@», «todxs» o «cansad_»: se leen fatal
    // en voz alta y el lector de pantalla los destroza.
    const PARCHE = /[@]|[a-zá-úñ]xs?\b|[a-zá-úñ]_\b/iu
    for (const [franja, frase] of TODAS) {
      expect(GENERO.test(frase), `marca de género en ${franja}: ${frase}`).toBe(false)
      expect(PARCHE.test(frase), `parche inclusivo en ${franja}: ${frase}`).toBe(false)
    }
  })

  it('ninguna frase lleva emojis', () => {
    for (const [franja, frase] of TODAS) {
      expect(/\p{Extended_Pictographic}/u.test(frase), `emoji en ${franja}: ${frase}`).toBe(false)
    }
  })

  it('como mucho un signo de exclamación por frase, y en pocas frases', () => {
    for (const [franja, frase] of TODAS) {
      expect(frase, `exclamación doble en ${franja}`).not.toMatch(/¡¡|!!/)
      const cierres = (frase.match(/!/g) ?? []).length
      expect(cierres, `más de una exclamación en ${franja}: ${frase}`).toBeLessThanOrEqual(1)
      // Si abre exclamación, tiene que cerrarla: es español, no inglés.
      expect(frase.includes('¡'), `¡ sin ! en ${franja}: ${frase}`).toBe(frase.includes('!'))
    }
    const conExclamacion = TODAS.filter(([, frase]) => frase.includes('!'))
    expect(conExclamacion.length / TODAS.length, 'demasiada euforia en el repertorio').toBeLessThan(
      0.1,
    )
  })

  it('la madrugada no pregunta por qué sigue despierto ni da consejos de sueño', () => {
    // Las tres cosas que a las 3am piden cuentas, culpabilizan o diagnostican.
    const PROHIBIDO =
      /¿est[áa]s bien|¿te pasa algo|deber[íi]as|duerme|dormir|descansa|acu[ée]state|a[úu]n despiert/iu
    for (const frase of GREETING_POOLS.late_night) {
      expect(PROHIBIDO.test(frase), `presiona o aconseja: ${frase}`).toBe(false)
    }
  })

  it('la madrugada reconoce la hora en buena parte de sus frases', () => {
    // No es decoración: si ninguna nombrara la hora, la franja no aportaría
    // nada sobre la de la noche.
    const HORA = /madrugada|esta hora|es tarde|la noche|noches|reloj/iu
    const reconocen = GREETING_POOLS.late_night.filter((f) => HORA.test(f))
    expect(reconocen.length).toBeGreaterThanOrEqual(GREETING_POOLS.late_night.length / 2)
  })
})

describe('getGreetingPeriod', () => {
  it('acierta en los bordes de las cuatro franjas', () => {
    expect(getGreetingPeriod(0)).toBe('late_night')
    expect(getGreetingPeriod(4)).toBe('late_night')
    expect(getGreetingPeriod(5)).toBe('morning')
    expect(getGreetingPeriod(11)).toBe('morning')
    expect(getGreetingPeriod(12)).toBe('afternoon')
    expect(getGreetingPeriod(18)).toBe('afternoon')
    expect(getGreetingPeriod(19)).toBe('evening')
    expect(getGreetingPeriod(23)).toBe('evening')
  })

  it('cubre las 24 horas sin huecos', () => {
    for (let h = 0; h < 24; h++) {
      expect(FRANJAS, `hora ${h} sin franja`).toContain(getGreetingPeriod(h))
    }
  })
})

describe('getTimedGreeting', () => {
  it('sustituye {name} en todas las frases de todas las franjas', () => {
    // Recorre el pool entero forzando el índice aleatorio, para que no se
    // cuele una frase con el marcador mal escrito («{nombre}», «{ name }»).
    const original = Math.random
    try {
      for (const franja of FRANJAS) {
        const hora = { morning: 8, afternoon: 15, evening: 21, late_night: 3 }[franja]
        const pool = GREETING_POOLS[franja]
        for (let i = 0; i < pool.length; i++) {
          Math.random = () => i / pool.length
          const saludo = getTimedGreeting('Juliana', aLas(hora))
          expect(saludo, `marcador sin sustituir en ${franja}`).not.toContain('{')
          expect(saludo, `marcador sin sustituir en ${franja}`).not.toContain('}')
        }
      }
    } finally {
      Math.random = original
    }
  })

  it('usa el nombre cuando la frase lo lleva', () => {
    const original = Math.random
    try {
      const pool = GREETING_POOLS.late_night
      const conNombre = pool.findIndex((f) => f.includes('{name}'))
      Math.random = () => conNombre / pool.length
      expect(getTimedGreeting('Mateo', aLas(2))).toContain('Mateo')
    } finally {
      Math.random = original
    }
  })

  it('a las 3 de la mañana saluda desde el repertorio de madrugada', () => {
    const madrugada = new Set(GREETING_POOLS.late_night.map((f) => f.replace('{name}', 'Sara')))
    for (let i = 0; i < 40; i++) {
      expect(madrugada).toContain(getTimedGreeting('Sara', aLas(3)))
    }
  })

  it('a las 8 de la noche saluda desde el repertorio de noche', () => {
    const noche = new Set(GREETING_POOLS.evening.map((f) => f.replace('{name}', 'Sara')))
    for (let i = 0; i < 40; i++) {
      expect(noche).toContain(getTimedGreeting('Sara', aLas(20)))
    }
  })
})
