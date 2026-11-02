import { describe, it, expect } from 'vitest'

// `?raw` trae el archivo como texto, como en `roles.test.ts`: sin meter los
// tipos de Node en el `tsconfig` de la aplicación.
import institucionDelServidor from '../../../../backend/app/core/institucion.py?raw'
import indexCss from '../../index.css?raw'
import { FALLBACK_NUMBERS } from '../../components/sos/lineasDeRespaldo'
import {
  INSTITUCION,
  conArticulo,
  de,
  descripcionDeLaApp,
  en,
  nombreDeLaApp,
  type Institucion,
} from '../institucion'

/**
 * Los dos archivos de la institución declaran lo mismo (cambio
 * `institucion-en-un-sitio`, 2026-10-18).
 *
 * Qué protege. Todo lo propio de la universidad vive en un archivo por lado:
 * `backend/app/core/institucion.py` y `src/constants/institucion.ts`. Si
 * divergen, el servidor llama a la oficina de una manera y la pantalla de otra, o
 * el cliente cree válido un correo que el servidor rechaza. Esta prueba lee el
 * archivo del servidor como texto (no hay Python aquí) y compara los campos que
 * los dos comparten. Y ata el CSS al tono de marca: la escala `--mabel-*` es del
 * producto y no se genera, así que alguien tiene que decir cuándo dejó de
 * coincidir con el rojo de la institución.
 *
 * Los dominios del cliente son un valor de arranque (la API manda,
 * `stores/institucionStore.ts`): aquí se comprueba que coinciden con el VALOR POR
 * DEFECTO del servidor, que es lo único que el repositorio puede saber.
 */

/** Lo que declara `INSTITUCION = Institucion(...)` en el archivo del servidor. */
function delServidor() {
  const inicio = institucionDelServidor.indexOf('INSTITUCION = Institucion(')
  expect(inicio, 'no se encontró `INSTITUCION = Institucion(` en institucion.py').toBeGreaterThan(
    -1,
  )
  const bloque = institucionDelServidor.slice(inicio)

  const texto = (campo: string): string => {
    const m = bloque.match(new RegExp(`\\b${campo}="([^"]*)"`))
    expect(m, `no se encontró el campo ${campo} en institucion.py`).not.toBeNull()
    return m![1]
  }
  const dominios = bloque.match(/\bdominios_de_correo=\(([^)]*)\)/)
  expect(dominios, 'no se encontró `dominios_de_correo` en institucion.py').not.toBeNull()

  return {
    nombreCorto: texto('nombre_corto'),
    nombreLargo: texto('nombre_largo'),
    articulo: texto('articulo'),
    oficinaDeBienestar: texto('oficina_de_bienestar'),
    colorDeMarca: texto('color_de_marca'),
    dominiosDeCorreo: [...dominios![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    lineasDeRespaldo: [...bloque.matchAll(/LineaDeCrisis\("([^"]*)", "([^"]*)"\)/g)].map((m) => ({
      nombre: m[1],
      numero: m[2],
    })),
  }
}

describe('La institución del cliente', () => {
  it('coincide con el archivo del servidor', () => {
    const servidor = delServidor()

    expect(INSTITUCION.nombreCorto).toBe(servidor.nombreCorto)
    expect(INSTITUCION.nombreLargo).toBe(servidor.nombreLargo)
    expect(INSTITUCION.articulo).toBe(servidor.articulo)
    expect(INSTITUCION.oficinaDeBienestar).toBe(servidor.oficinaDeBienestar)
    expect([...INSTITUCION.dominiosDeCorreo]).toEqual(servidor.dominiosDeCorreo)
    expect(INSTITUCION.colorDeMarca).toBe(servidor.colorDeMarca)
    expect(INSTITUCION.lineasDeRespaldo.length).toBeGreaterThan(0)
    expect([...INSTITUCION.lineasDeRespaldo]).toEqual(servidor.lineasDeRespaldo)
  })

  it('las líneas de respaldo son las que enseña el panel SOS cuando la configuración está vacía', () => {
    // `FALLBACK_NUMBERS` lee estas mismas líneas (cambio `institucion-en-un-sitio`, segunda fase); que las
    // lea de verdad, y no que casualmente coincidan, lo prueba `institucion-en-las-pantallas.test.tsx`.
    expect(INSTITUCION.lineasDeRespaldo.map((l) => ({ name: l.nombre, number: l.numero }))).toEqual(
      FALLBACK_NUMBERS,
    )
  })

  it('el CSS lleva el tono de marca en --mabel-600, --color-primary y --color-accent', () => {
    for (const variable of ['--mabel-600', '--color-primary', '--color-accent']) {
      const m = indexCss.match(new RegExp(`${variable}:\\s*(#[0-9a-fA-F]{6})`))
      expect(m, `no se encontró ${variable} en index.css`).not.toBeNull()
      expect(
        m![1].toLowerCase(),
        `${variable} en index.css no es el tono de marca de la institución (${INSTITUCION.colorDeMarca}). ` +
          'La escala --mabel-50 … --mabel-900 es del producto y no se genera: si cambias el tono, rehaz la escala ' +
          '(docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md).',
      ).toBe(INSTITUCION.colorDeMarca)
    }
  })

  it('está bien declarada, con las mismas reglas con las que el servidor se niega a arrancar', () => {
    expect(['la', 'el']).toContain(INSTITUCION.articulo)
    expect(INSTITUCION.colorDeMarca).toMatch(/^#[0-9a-f]{6}$/)
    for (const campo of [
      'nombreCorto',
      'nombreLargo',
      'oficinaDeBienestar',
      'pieDeLaPortada',
    ] as const) {
      expect(INSTITUCION[campo].trim(), campo).toBe(INSTITUCION[campo])
      expect(INSTITUCION[campo], campo).not.toBe('')
    }
    expect(INSTITUCION.dominiosDeCorreo.length).toBeGreaterThan(0)
    expect(new Set(INSTITUCION.dominiosDeCorreo).size).toBe(INSTITUCION.dominiosDeCorreo.length)
    for (const dominio of INSTITUCION.dominiosDeCorreo) {
      // Minúsculas, sin arroba ni espacios y con un punto al menos.
      expect(dominio).toMatch(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/)
    }
    for (const linea of INSTITUCION.lineasDeRespaldo) {
      // Tres dígitos (las líneas cortas nacionales), o de siete a doce (un fijo o un celular).
      expect(linea.numero, linea.nombre).toMatch(/^(\d{3}|\d{7,12})$/)
      expect(linea.nombre.trim(), linea.numero).not.toBe('')
    }
  })

  it('las dos imágenes del escudo existen en public/', () => {
    const imagenes = Object.keys(import.meta.glob('/public/brand/*.png'))
    expect(imagenes.length, 'no se encontró public/brand/').toBeGreaterThan(0)
    expect(imagenes).toContain(`/public${INSTITUCION.escudo.color}`)
    expect(imagenes).toContain(`/public${INSTITUCION.escudo.blanco}`)
  })
})

describe('Las formas con artículo', () => {
  const conEl: Institucion = {
    ...INSTITUCION,
    articulo: 'el',
    nombreCorto: 'ITM',
    nombreLargo: 'Instituto Tecnológico Metropolitano',
  }

  it('las formas con artículo: «de» + «el» es «del», nunca «de el»', () => {
    expect(conArticulo(INSTITUCION.nombreCorto)).toBe('la UMB')
    expect(de(INSTITUCION.nombreCorto)).toBe('de la UMB')
    expect(de(INSTITUCION.nombreLargo)).toBe('de la Universidad Manuela Beltrán')
    expect(en(INSTITUCION.nombreCorto)).toBe('en la UMB')

    expect(conArticulo(conEl.nombreCorto, conEl)).toBe('el ITM')
    expect(de(conEl.nombreCorto, conEl)).toBe('del ITM')
    expect(de(conEl.nombreLargo, conEl)).toBe('del Instituto Tecnológico Metropolitano')
    expect(en(conEl.nombreCorto, conEl)).toBe('en el ITM')
  })

  it('el nombre y la descripción de la app se componen con ellas', () => {
    expect(nombreDeLaApp()).toBe('Mabel IA — Bienestar UMB')
    expect(descripcionDeLaApp()).toBe(
      'Asistente conversacional de psicoeducación en salud mental para estudiantes de la Universidad Manuela Beltrán.',
    )
    expect(descripcionDeLaApp(conEl)).toBe(
      'Asistente conversacional de psicoeducación en salud mental para estudiantes del Instituto Tecnológico Metropolitano.',
    )
  })
})
