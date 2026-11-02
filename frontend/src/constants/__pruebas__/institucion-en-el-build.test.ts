import { describe, it, expect, vi } from 'vitest'

import indexHtml from '../../../index.html?raw'
// @ts-expect-error — el complemento es JavaScript sin declaraciones de tipos.
import * as complemento from '../../../vite/institucion.js'
import { INSTITUCION, descripcionDeLaApp, nombreDeLaApp, type Institucion } from '../institucion'

/**
 * `index.html` y el manifiesto de la PWA salen del archivo de la institución
 * (cambio `institucion-en-un-sitio`, D5).
 *
 * Qué protege. `index.html` no puede importar, así que no puede escribir el
 * escudo, el color ni la descripción sin copiar los valores de
 * `constants/institucion.ts`: llevaría la universidad escrita a mano, justo lo que
 * el cambio quita. Un complemento de Vite sustituye tres marcadores, y el
 * manifiesto se construye con las mismas funciones. Aquí se ejecuta lo mismo que
 * ejecuta el build.
 */

const capturado = vi.hoisted(() => ({
  opciones: null as null | {
    includeAssets?: string[]
    manifest?: Record<string, unknown>
  },
}))
vi.mock('vite-plugin-pwa', () => ({
  VitePWA: (opciones: { includeAssets?: string[]; manifest?: Record<string, unknown> }) => {
    capturado.opciones = opciones
    return []
  },
}))
// `vite` carga esbuild, que no arranca en jsdom: la configuración se lee, no se ejecuta.
vi.mock('vite', () => ({ defineConfig: (configuracion: unknown) => configuracion }))
vi.mock('@vitejs/plugin-react', () => ({ default: () => [] }))
vi.mock('@tailwindcss/vite', () => ({ default: () => [] }))

const { sustituirMarcadores, institucionPlugin, manifiestoDeLaMarca, activosDelEscudo } =
  complemento as {
    sustituirMarcadores: (html: string, institucion?: Institucion) => string
    institucionPlugin: (institucion?: Institucion) => {
      name: string
      transformIndexHtml: { order: string; handler: (html: string) => string }
    }
    manifiestoDeLaMarca: (institucion?: Institucion) => Record<string, string>
    activosDelEscudo: (institucion?: Institucion) => string[]
  }

const OTRA: Institucion = {
  ...INSTITUCION,
  nombreCorto: 'UNAL',
  nombreLargo: 'Universidad Nacional de Colombia',
  oficinaDeBienestar: 'Bienestar UNAL',
  colorDeMarca: '#123456',
  escudo: { color: '/brand/escudo.png', blanco: '/brand/escudo-blanco.png' },
}

describe('index.html', () => {
  it('lleva los tres marcadores y no escribe la universidad', () => {
    for (const marcador of [
      '%INSTITUCION_ESCUDO%',
      '%INSTITUCION_COLOR%',
      '%INSTITUCION_DESCRIPCION%',
    ]) {
      expect(indexHtml, marcador).toContain(marcador)
    }
  })

  it('con la institución de hoy, el HTML que sale no tiene marcadores y lleva sus valores', () => {
    const salida = sustituirMarcadores(indexHtml)

    expect(salida).not.toMatch(/%INSTITUCION_/)
    expect(salida).toContain(
      `<link rel="icon" type="image/png" href="${INSTITUCION.escudo.color}" />`,
    )
    expect(salida).toContain(`<meta name="theme-color" content="${INSTITUCION.colorDeMarca}" />`)
    expect(salida).toContain(`content="Mabel IA — ${descripcionDeLaApp()}"`)
    // El texto que se ve en la pestaña y en los buscadores es el de siempre.
    expect(salida).toContain(
      'content="Mabel IA — Asistente conversacional de psicoeducación en salud mental para estudiantes de la Universidad Manuela Beltrán."',
    )
  })

  it('con otra institución, el HTML nombra a la otra', () => {
    const salida = sustituirMarcadores(indexHtml, OTRA)

    expect(salida).toContain('href="/brand/escudo.png"')
    expect(salida).toContain('content="#123456"')
    expect(salida).toContain('para estudiantes de la Universidad Nacional de Colombia.')
    expect(salida.toLowerCase()).not.toContain('umb')
    expect(salida).not.toContain('Manuela')
  })

  it('un marcador desconocido hace fallar el build y se nombra', () => {
    expect(() => sustituirMarcadores('<meta content="%INSTITUCION_COLRO%" />')).toThrow(
      /%INSTITUCION_COLRO%/,
    )
    expect(() => sustituirMarcadores('<meta content="%INSTITUCION_%" />')).toThrow(/%INSTITUCION_%/)
  })

  it('el valor se escapa para ir en un atributo', () => {
    const rara: Institucion = { ...OTRA, nombreLargo: 'Universidad "del Valle" & Cía' }
    const salida = sustituirMarcadores('<meta content="%INSTITUCION_DESCRIPCION%" />', rara)

    expect(salida).toContain('de la Universidad &quot;del Valle&quot; &amp; Cía.')
    expect(salida.match(/"/g)).toHaveLength(2) // las del atributo: ninguna comilla del valor se cuela
  })

  it('el complemento corre antes que los marcadores propios de Vite', () => {
    const plugin = institucionPlugin()

    expect(plugin.transformIndexHtml.order).toBe('pre')
    expect(plugin.transformIndexHtml.handler('<p>%INSTITUCION_COLOR%</p>')).toBe(
      `<p>${INSTITUCION.colorDeMarca}</p>`,
    )
  })
})

describe('El manifiesto de la PWA', () => {
  it('se construye con la institución: nombre, descripción y los dos colores', () => {
    expect(manifiestoDeLaMarca()).toEqual({
      name: 'Mabel IA — Bienestar UMB',
      description: descripcionDeLaApp(),
      theme_color: INSTITUCION.colorDeMarca,
      background_color: INSTITUCION.colorDeMarca,
    })
    expect(manifiestoDeLaMarca().name).toBe(nombreDeLaApp())
  })

  it('los escudos que precachea son los del archivo, sin barra inicial', () => {
    expect(activosDelEscudo()).toEqual(['brand/umb-shield.png', 'brand/umb-shield-white.png'])
    expect(activosDelEscudo(OTRA)).toEqual(['brand/escudo.png', 'brand/escudo-blanco.png'])
  })

  it('vite.config.js lo usa: el manifiesto que entrega Vite es el de la institución', async () => {
    // @ts-expect-error — `vite.config.js` es JavaScript sin declaraciones de tipos.
    await import('../../../vite.config.js')
    const opciones = capturado.opciones

    expect(opciones, 'vite.config.js no llamó a VitePWA').not.toBeNull()
    expect(opciones!.manifest).toMatchObject({
      name: nombreDeLaApp(),
      description: descripcionDeLaApp(),
      theme_color: INSTITUCION.colorDeMarca,
      background_color: INSTITUCION.colorDeMarca,
      short_name: 'Mabel',
    })
    expect(opciones!.includeAssets).toEqual(
      expect.arrayContaining(
        [INSTITUCION.escudo.color, INSTITUCION.escudo.blanco].map((r) => r.slice(1)),
      ),
    )
  })

  it('vite.config.js registra el complemento de la institución', async () => {
    // @ts-expect-error — ver arriba.
    const modulo = (await import('../../../vite.config.js')) as {
      default: { plugins: Array<{ name?: string }> }
    }

    expect(modulo.default.plugins.some((p) => p && p.name === 'mabel-institucion')).toBe(true)
  })
})
