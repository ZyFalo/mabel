import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import LayeredMabelAvatar from '../LayeredMabelAvatar'

/**
 * Lo que pesa el avatar que pide Home, y que el dibujo siga siendo el mismo (E-3b).
 *
 * El estudiante que entra por primera vez descarga sobre todo dibujo: las 22 capas
 * de `public/avatar/capasAvatar/` eran exportaciones en crudo (coordenadas con
 * hasta 8 decimales) y sumaban 871 KiB con gzip. Lo que pedía Home, 810,5 KiB: las
 * 11 capas que pinta y, además, 9 bocas más que precargaba y que Home no pinta
 * nunca. Con SVGO a 2 decimales y la precarga solo donde Mabel habla, 232,9 KiB.
 *
 * Qué mide cada prueba:
 *
 * - el peso de lo que pide Home, sumando con gzip los archivos de `public/` que el
 *   componente solicita de verdad (los `<img>` que pinta y los `new Image()` de la
 *   precarga). No copia la lista de capas del componente: si cambian, la prueba
 *   las sigue;
 * - que Home pide exactamente lo que pinta, y que donde Mabel habla (Chat y Voz
 *   pasan `wordTick`) se precargan las nueve bocas;
 * - que las capas viajan optimizadas (ningún número con más de dos decimales) y
 *   conservan su lienzo: `viewBox`, `width` y `height`, que es lo único que el CSS
 *   necesita de ellas (`aspect-ratio: 912/1173` y `object-fit: fill`). Los dos
 *   lienzos desiguales, 922×1174 en `bata.svg` y 912×1174 en `pelo.svg`, se
 *   estiran así desde que existen: arreglarlos movería el dibujo.
 *
 * Que el dibujo compuesto no cambie lo mide `scripts/comparar-capas-del-avatar.mjs`
 * en un navegador de verdad.
 */

const KIB = 1024
const PREFIJO = '/avatar/capasAvatar/'

// El texto de las 21 capas (eran 22: `Sorpresa.svg` se retiró el 2026-10-18 con el
// estado «sorprendida», por decisión del PO), leído con Vite (`?raw`) y no con `node:fs`: meter los
// tipos de Node en el `tsconfig` de la aplicación pondría `process` y `Buffer` al
// alcance del código de navegador (ver `test/tokens-de-color.test.ts`). La clave es
// la ruta de la capa relativa a la carpeta, como `Boca/boca.svg`.
const TEXTO_DE_LAS_CAPAS: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('/public/avatar/capasAvatar/**/*.svg', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([ruta, texto]) => [ruta.slice(`/public${PREFIJO}`.length), texto]),
)

/** Los lienzos de las 21 capas, copiados de las exportaciones originales. */
const LIENZOS: Record<string, { viewBox: string; width: string; height: string }> = {
  'Bata/bata.svg': { viewBox: '0 0 922 1174', width: '922', height: '1174' },
  'Pelo/pelo.svg': { viewBox: '0 0 912 1174', width: '912', height: '1174' },
  'Boca/BocaA.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/BocaE.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/BocaI.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/BocaO.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/BocaU.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/SonrisaBase.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/boca.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/sonrisa.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Boca/triste.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Cara/cara.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Cejas/cejaDer.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Cejas/cejaIzq.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Nariz/nariz.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Ojos/irisDer.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Ojos/irisIzq.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Ojos/ojoDer.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Ojos/ojoDerSinIris.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Ojos/ojoIzq.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
  'Ojos/ojoIzqSinIris.svg': { viewBox: '0 0 912 1173', width: '912', height: '1173' },
}

/** Las capas que pinta el componente siempre, y la boca de reposo. */
const FIJAS = [
  'Bata/bata.svg',
  'Cara/cara.svg',
  'Ojos/ojoIzqSinIris.svg',
  'Ojos/ojoDerSinIris.svg',
  'Ojos/irisIzq.svg',
  'Ojos/irisDer.svg',
  'Cejas/cejaIzq.svg',
  'Cejas/cejaDer.svg',
  'Pelo/pelo.svg',
  'Nariz/nariz.svg',
]
const BOCA_EN_REPOSO = 'Boca/boca.svg'
/** Las nueve bocas que Chat y Voz precargan para el lip-sync y las expresiones. */
const BOCAS = [
  'Boca/BocaA.svg',
  'Boca/BocaE.svg',
  'Boca/BocaI.svg',
  'Boca/BocaO.svg',
  'Boca/BocaU.svg',
  'Boca/boca.svg',
  'Boca/sonrisa.svg',
  'Boca/triste.svg',
  'Boca/SonrisaBase.svg',
]

/** Todas las capas que hay en `public/`, con su ruta relativa a la carpeta de capas. */
function capasEnDisco(): string[] {
  return Object.keys(TEXTO_DE_LAS_CAPAS).sort()
}

/** `/avatar/capasAvatar/Boca/boca.svg` → `Boca/boca.svg`. Falla si no es una capa. */
function capaDe(src: string): string {
  expect(src.startsWith(PREFIJO), `«${src}» no es una capa del avatar`).toBe(true)
  return src.slice(PREFIJO.length)
}

/** Lo que pesa la capa con gzip (el nivel por defecto, el 6 de zlib: lo mismo que mide el diseño). */
async function gzipKiB(capa: string): Promise<number> {
  const comprimido = new Response(TEXTO_DE_LAS_CAPAS[capa]).body!.pipeThrough(
    new CompressionStream('gzip'),
  )
  return (await new Response(comprimido).arrayBuffer()).byteLength / KIB
}

describe('Lo que pide el avatar', () => {
  /** Lo que el navegador descargaría por `new Image()`. */
  let precargadas: string[] = []

  beforeEach(() => {
    precargadas = []
    vi.stubGlobal(
      'Image',
      class {
        set src(valor: string) {
          precargadas.push(valor)
        }
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  /** Los archivos distintos que pide un avatar montado: lo que pinta y lo que precarga. */
  function pedidas(container: HTMLElement): string[] {
    const pintadas = [...container.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '')
    return [...new Set([...pintadas, ...precargadas])].map(capaDe).sort()
  }

  it('en Home el avatar pide solo las capas que pinta', () => {
    // Home no pasa `wordTick`: Mabel no habla ahí.
    const { container } = render(<LayeredMabelAvatar state="idle" />)

    expect(pedidas(container)).toEqual([...FIJAS, BOCA_EN_REPOSO].sort())
  })

  it('lo que pide Home pesa como mucho 250 KiB con gzip', async () => {
    const { container } = render(<LayeredMabelAvatar state="idle" />)

    const archivos = pedidas(container)
    const pesos = await Promise.all(archivos.map(gzipKiB))
    const total = pesos.reduce((suma, peso) => suma + peso, 0)
    const detalle = archivos.map((c, i) => `${c} ${pesos[i].toFixed(1)}`).join(', ')
    expect(
      total,
      `Home pide ${archivos.length} archivos que suman ${total.toFixed(1)} KiB con gzip: ${detalle}`,
    ).toBeLessThanOrEqual(250)
  })

  it('donde Mabel habla precarga las nueve bocas', () => {
    // Chat y Voz pasan `wordTick`, que siempre es un número: ahí el lip-sync alterna
    // de boca, y sin precarga cada visema se descargaría a mitad de frase.
    const { container } = render(<LayeredMabelAvatar state="speaking" wordTick={0} />)

    const archivos = pedidas(container)
    for (const boca of BOCAS) {
      expect(archivos, `no se pide ${boca}`).toContain(boca)
    }
    expect(archivos).toHaveLength(FIJAS.length + BOCAS.length)
  })

  it('en Home la boca de escuchar se pide al usarla', () => {
    const { container, rerender } = render(<LayeredMabelAvatar state="idle" />)
    expect(pedidas(container)).not.toContain('Boca/sonrisa.svg')

    rerender(<LayeredMabelAvatar state="listening" />)

    const boca = container.querySelector('.layered-mabel__mouth')
    expect(boca?.getAttribute('src')).toBe('/avatar/capasAvatar/Boca/sonrisa.svg')
    expect(pedidas(container)).toContain('Boca/sonrisa.svg')
  })
})

describe('Las capas del avatar', () => {
  it('hay una entrada de la tabla de lienzos por cada capa, y ninguna de más', () => {
    // Una capa nueva obliga a decir cuál es su lienzo, y a optimizarla.
    expect(capasEnDisco()).toEqual(Object.keys(LIENZOS).sort())
  })

  it('ninguna capa lleva coordenadas con más de dos decimales', () => {
    const excedidas: string[] = []
    for (const capa of capasEnDisco()) {
      // Los mapas de bits incrustados (base64) no son coordenadas.
      const dibujo = TEXTO_DE_LAS_CAPAS[capa].replace(
        /data:[a-z/+-]+;base64,[A-Za-z0-9+/=\s]+/g,
        '',
      )
      const largo = dibujo.match(/\d\.\d{3,}/g)
      if (largo) excedidas.push(`${capa} (${largo.length}, p. ej. ${largo[0]})`)
    }
    expect(
      excedidas,
      'capas sin optimizar: corre `npm run optimizar-avatar` (frontend/svgo.config.mjs)',
    ).toEqual([])
  })

  it('cada capa conserva su lienzo', () => {
    for (const capa of capasEnDisco()) {
      const abre = TEXTO_DE_LAS_CAPAS[capa].match(/<svg\b[^>]*>/)?.[0] ?? ''
      const atributo = (nombre: string) => abre.match(new RegExp(`\\b${nombre}="([^"]*)"`))?.[1]
      expect(
        { viewBox: atributo('viewBox'), width: atributo('width'), height: atributo('height') },
        `el lienzo de ${capa}`,
      ).toEqual(LIENZOS[capa])
    }
  })
})
