import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  diaEnBogota,
  diaSinHora,
  fechaConLoQueHaya,
  fechaYHora,
  fechaYHoraConSegundos,
  horaConSegundos,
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

/**
 * Las copias retiradas decían lo mismo (⑬, C-3b, cambio `repaso-del-panel`).
 *
 * Configuración, la ficha de usuario y la ficha del estudiante tenían su propio
 * `formatDateTime` y su `formatDate`. Pasaron a ser alias de `fechaYHora` y de
 * `soloFecha`. Aquí se conservan las opciones con que las escribieron, para
 * comprobar que la función común da exactamente lo mismo, carácter a carácter,
 * con las mismas fechas y una inválida.
 */
describe('las copias retiradas decían lo mismo', () => {
  // Las copias usaban la zona del navegador, y las comunes fijan la de Bogotá
  // desde el 2026-10-18: se comparan donde las copias se usaban, en Bogotá.
  beforeEach(() => {
    vi.stubEnv('TZ', 'America/Bogota')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function copia(opciones: Intl.DateTimeFormatOptions, deFecha: boolean) {
    return (iso: string | null | undefined): string => {
      if (!iso) return '—'
      try {
        const d = new Date(iso)
        if (Number.isNaN(d.getTime())) return '—'
        return deFecha
          ? d.toLocaleDateString('es-CO', opciones)
          : d.toLocaleString('es-CO', opciones)
      } catch {
        return '—'
      }
    }
  }
  const CON_HORA = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  } as const
  const SOLO_DIA = { year: 'numeric', month: '2-digit', day: '2-digit' } as const
  const ENTRADAS = [
    INSTANTE,
    '2026-10-13T02:00:00Z',
    '2026-12-31T23:59:59Z',
    '2026-01-01T00:00:00-05:00',
    null,
    'no soy una fecha',
  ]

  it.each([
    ['Config.tsx · formatDateTime', copia(CON_HORA, false), fechaYHora],
    ['UserDetailDrawer.tsx · formatDateTime', copia(CON_HORA, false), fechaYHora],
    ['UserDetailDrawer.tsx · formatDate', copia(SOLO_DIA, true), soloFecha],
    ['StudentFilePanel.tsx · formatDateTime', copia(CON_HORA, false), fechaYHora],
    ['StudentFilePanel.tsx · formatDate', copia(SOLO_DIA, true), soloFecha],
  ] as const)('%s', (_nombre, retirada, comun) => {
    for (const entrada of ENTRADAS) {
      expect(comun(entrada), `con ${String(entrada)}`).toBe(retirada(entrada))
    }
  })
})

/**
 * Las fechas del panel, en la hora de Bogotá, esté donde esté el navegador
 * (revisión de código de la rama `repaso-del-panel`, hallazgo 4).
 *
 * Qué protege. Los filtros del servidor cortan el día en Bogotá (`core/fechas.py`),
 * y el panel pintaba las fechas con la zona del navegador: en una máquina en
 * UTC, un evento de las 21:30 del 12 se leía del 13, y pedir el día 12 lo traía.
 * La ficha del estudiante no cambia: sigue la zona de su navegador.
 */
describe('las fechas del panel, en la hora de Bogotá', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  // Las 02:30:15 UTC del 13 son las 21:30:15 del 12 en Bogotá.
  const DE_NOCHE = '2026-10-13T02:30:15Z'

  it.each(['UTC', 'Asia/Tokyo'])('con el navegador en %s', (zona) => {
    vi.stubEnv('TZ', zona)
    // La premisa: en esa zona ya es el 13. Si no, la prueba no mide nada.
    expect(new Date(DE_NOCHE).getDate(), 'cambiar TZ no surtió efecto').toBe(13)

    expect(soloFecha(DE_NOCHE)).toContain('12/10/2026')
    expect(fechaYHora(DE_NOCHE)).toContain('12/10/2026')
    expect(fechaYHora(DE_NOCHE)).toMatch(/09:30/)
    expect(fechaYHoraConSegundos(DE_NOCHE)).toMatch(/09:30:15/)
    expect(fechaConLoQueHaya(DE_NOCHE)).toContain('12/10/2026')
    expect(horaConSegundos(new Date(DE_NOCHE))).toMatch(/09:30:15/)
  })

  it('el día de Bogotá de un instante, para comparar días', () => {
    vi.stubEnv('TZ', 'UTC')
    expect(diaEnBogota(DE_NOCHE)).toBe('2026-10-12')
    expect(diaEnBogota(new Date('2026-10-13T05:00:00Z'))).toBe('2026-10-13')
    expect(diaEnBogota('no soy una fecha')).toBeNull()
  })

  it('la ficha del estudiante sigue la zona de su navegador', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo')
    // En Tokio, las 11:30 del 13.
    expect(fechaDelEstudiante(DE_NOCHE)).toMatch(/13/)
    expect(fechaDelEstudiante(DE_NOCHE)).toMatch(/11:30/)
  })
})
