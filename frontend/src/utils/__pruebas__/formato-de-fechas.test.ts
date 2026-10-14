import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  diaSinHora,
  fechaConLoQueHaya,
  fechaYHora,
  fechaYHoraConSegundos,
  fechaCorta,
  soloFecha,
  fechaDelEstudiante,
  SIN_FECHA,
} from '../formatoDeFechas'

/**
 * El formateador de fechas del panel.
 *
 * Qué protege. Esto sustituye a once copias que ya habían divergido: el
 * Resumen se había dejado el año y la Bitácora se había añadido los
 * segundos, sin que nada dijera si eran decisiones o descuidos. Ahora son
 * decisiones, y estas pruebas son lo que impide que alguien las «unifique»
 * por parecerle inconsistentes.
 *
 * Nada de comparar cadenas exactas. `toLocaleString` depende de los datos
 * ICU de quien ejecute las pruebas, y entre versiones de Node cambian el
 * separador, el espacio antes de «a. m.» y hasta el orden. Una prueba que
 * fije la cadena entera es una prueba que se rompe sola en la máquina de al
 * lado. Se comprueban PROPIEDADES: que el año esté o no esté, que haya
 * segundos o no los haya.
 */

// Un instante con todos los campos distintos entre sí, para que ninguna
// coincidencia sea casual: día 07, mes 03, hora 14, minuto 05, segundo 09.
const INSTANTE = '2026-03-07T19:05:09.000Z'

describe('formato de fechas del panel', () => {
  describe('cuando no hay fecha', () => {
    const vacios = [null, undefined, '', 'no soy una fecha', '2026-13-45']

    it.each(vacios)('%j se pinta como el guion', (valor) => {
      expect(fechaYHora(valor as string | null | undefined)).toBe(SIN_FECHA)
      expect(fechaYHoraConSegundos(valor as string | null | undefined)).toBe(SIN_FECHA)
      expect(fechaCorta(valor as string | null | undefined)).toBe(SIN_FECHA)
      expect(soloFecha(valor as string | null | undefined)).toBe(SIN_FECHA)
      expect(fechaDelEstudiante(valor as string | null | undefined)).toBe(SIN_FECHA)
    })
  })

  describe('fechaDelEstudiante — la ficha de una conversación terminada', () => {
    it('lleva el mes en letras, no en cifras: es el formato que ya conocía el estudiante', () => {
      // Distinto de `fechaYHora` a propósito (C-3a): usar aquel habría
      // cambiado «7 mar 2026» por «07/03/2026» en su pantalla.
      expect(fechaDelEstudiante(INSTANTE)).toMatch(/mar/i)
      expect(fechaDelEstudiante(INSTANTE)).not.toMatch(/\b07\D03\b/)
    })

    it('lleva el año y la hora', () => {
      expect(fechaDelEstudiante(INSTANTE)).toContain('2026')
      expect(fechaDelEstudiante(INSTANTE)).toMatch(/\d{1,2}:\d{2}/)
    })
  })

  describe('fechaYHora — el formato por defecto', () => {
    it('lleva el año', () => {
      expect(fechaYHora(INSTANTE)).toContain('2026')
    })

    it('lleva hora, y por tanto los dos puntos', () => {
      expect(fechaYHora(INSTANTE)).toMatch(/\d{1,2}:\d{2}/)
    })

    it('NO lleva segundos: dos grupos de dos puntos serían tres números', () => {
      expect(fechaYHora(INSTANTE)).not.toMatch(/\d{1,2}:\d{2}:\d{2}/)
    })
  })

  describe('fechaYHoraConSegundos — solo la bitácora', () => {
    it('lleva segundos, que es toda su razón de existir', () => {
      // En la bitácora hay seis inicios de sesión en el mismo minuto: sin
      // esto no se pueden ordenar de un vistazo.
      expect(fechaYHoraConSegundos(INSTANTE)).toMatch(/\d{1,2}:\d{2}:\d{2}/)
    })

    it('sigue llevando el año', () => {
      expect(fechaYHoraConSegundos(INSTANTE)).toContain('2026')
    })
  })

  describe('fechaCorta — tarjetas que ya dicen «últimos 30 días»', () => {
    it('NO lleva el año, a propósito', () => {
      // Si alguien «arregla» esta omisión creyéndola un descuido, esto cae.
      expect(fechaCorta(INSTANTE)).not.toContain('2026')
    })

    it('sí lleva hora', () => {
      expect(fechaCorta(INSTANTE)).toMatch(/\d{1,2}:\d{2}/)
    })
  })

  describe('soloFecha — registro, consentimiento, alta', () => {
    it('lleva el año', () => {
      expect(soloFecha(INSTANTE)).toContain('2026')
    })

    it('NO lleva hora', () => {
      expect(soloFecha(INSTANTE)).not.toMatch(/\d{1,2}:\d{2}/)
    })
  })

  it('todas hablan en español de Colombia, no en inglés', () => {
    // El panel entero está en español y las fechas no pueden ser la
    // excepción. Un `toLocaleString()` sin locale —el fallo fácil al
    // refactorizar— daría formato del sistema, que en estas máquinas es
    // estadounidense: mes primero y «AM».
    const todas = [
      fechaYHora(INSTANTE),
      fechaYHoraConSegundos(INSTANTE),
      fechaCorta(INSTANTE),
      soloFecha(INSTANTE),
      fechaDelEstudiante(INSTANTE),
    ]
    for (const texto of todas) {
      expect(texto, `«${texto}» trae AM/PM en inglés`).not.toMatch(/\b[AP]M\b/)
    }
    // En es-CO el día va delante del mes: 07/03, nunca 03/07.
    expect(soloFecha(INSTANTE)).toMatch(/^07\D03\D2026$/)
  })
})

/**
 * Un día que ya llega sin hora.
 *
 * Qué protege. Al administrador le llega el día de un evento de seguridad y no
 * su hora (cambio `eventos-sin-llaves`, 2026-10-13). Ese día lo decide el
 * servidor, en la hora de Colombia. Si el panel lo pasara por `Date`, lo
 * movería: `new Date('2026-10-13')` es la medianoche de UTC, y en Bogotá eso
 * todavía es el día 12. El administrador vería cada evento un día antes.
 *
 * Estas sí comparan la cadena entera: `diaSinHora` no usa `Intl`.
 */
describe('un día sin hora', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('se pinta tal cual, día/mes/año', () => {
    expect(diaSinHora('2026-10-13')).toBe('13/10/2026')
    expect(diaSinHora('2026-03-07')).toBe('07/03/2026')
  })

  it('no se mueve al día anterior en la hora de Bogotá', () => {
    vi.stubEnv('TZ', 'America/Bogota')
    // La premisa: con esta zona, `Date` sí lo mueve. Si esto falla, la prueba
    // no está midiendo nada en esta máquina.
    expect(new Date('2026-10-13').getDate(), 'cambiar TZ no surtió efecto').toBe(12)

    expect(diaSinHora('2026-10-13')).toBe('13/10/2026')
    expect(fechaConLoQueHaya('2026-10-13')).toBe('13/10/2026')
  })

  it.each([null, undefined, '', '13/10/2026', '2026-10-13T04:59:58Z', '2026-1-3'])(
    '%j no es un día suelto: se pinta como el guion',
    (valor) => {
      expect(diaSinHora(valor as string | null | undefined)).toBe(SIN_FECHA)
    },
  )

  it('con lo que haya: un instante lleva su hora y un día suelto no', () => {
    expect(fechaConLoQueHaya('2026-10-14T04:59:58Z')).toBe(fechaYHora('2026-10-14T04:59:58Z'))
    expect(fechaConLoQueHaya('2026-10-14T04:59:58Z')).toMatch(/\d{1,2}:\d{2}/)
    expect(fechaConLoQueHaya('2026-10-13')).not.toMatch(/:/)
    expect(fechaConLoQueHaya(null)).toBe(SIN_FECHA)
  })
})
