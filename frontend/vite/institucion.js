/**
 * La institución en el build: `index.html` y el manifiesto de la PWA salen del
 * archivo de la institución del cliente (cambio `institucion-en-un-sitio`).
 *
 * `index.html` no puede importar nada, y el servidor de Vite solo sustituye en él
 * los marcadores `%VAR%` de las variables de entorno `VITE_*`. El valor que hace
 * falta no es una variable: es un archivo del código (`src/constants/institucion.ts`).
 * Este complemento, con `transformIndexHtml` en `order: 'pre'` (antes de que
 * Vite mire sus propios marcadores), sustituye tres:
 *
 *   %INSTITUCION_ESCUDO%       la ruta del escudo (el favicon)
 *   %INSTITUCION_COLOR%        el tono de marca (`theme-color`)
 *   %INSTITUCION_DESCRIPCION%  la descripción de la app, sin el «Mabel IA — » que
 *                              escribe `index.html`
 *
 * Un marcador `%INSTITUCION_…%` que no esté en la lista hace fallar el build y se
 * nombra: uno mal escrito no se queda en la página sin que nadie lo vea.
 *
 * `vite.config.js` importa este archivo, que importa un `.ts`: el cargador de
 * configuración de Vite lo empaqueta con esbuild y lo resuelve. Lo ejecuta tal
 * cual la prueba `src/constants/__pruebas__/institucion-en-el-build.test.ts`.
 */
import { INSTITUCION, descripcionDeLaApp, nombreDeLaApp } from '../src/constants/institucion.ts'

const MARCADOR = /%INSTITUCION_([A-Za-z0-9_]*)%/g

function paraUnAtributo(texto) {
  return String(texto)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/** Lo que vale cada marcador, ya listo para ir en un atributo HTML. */
export function valoresDelHtml(institucion = INSTITUCION) {
  return {
    ESCUDO: paraUnAtributo(institucion.escudo.color),
    COLOR: paraUnAtributo(institucion.colorDeMarca),
    DESCRIPCION: paraUnAtributo(descripcionDeLaApp(institucion)),
  }
}

/** Sustituye los marcadores de la institución; uno desconocido lanza un error que lo nombra. */
export function sustituirMarcadores(html, institucion = INSTITUCION) {
  const valores = valoresDelHtml(institucion)
  return html.replace(MARCADOR, (marcador, nombre) => {
    if (!Object.hasOwn(valores, nombre)) {
      throw new Error(
        `index.html: el marcador ${marcador} no existe. Los que conoce el complemento de la institución ` +
          `(vite/institucion.js) son ${Object.keys(valores)
            .map((n) => `%INSTITUCION_${n}%`)
            .join(', ')}.`,
      )
    }
    return valores[nombre]
  })
}

export function institucionPlugin(institucion = INSTITUCION) {
  return {
    name: 'mabel-institucion',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => sustituirMarcadores(html, institucion),
    },
  }
}

/** Los campos del manifiesto de la PWA que dependen de la institución. */
export function manifiestoDeLaMarca(institucion = INSTITUCION) {
  return {
    name: nombreDeLaApp(institucion),
    description: descripcionDeLaApp(institucion),
    theme_color: institucion.colorDeMarca,
    background_color: institucion.colorDeMarca,
  }
}

/** Los escudos que el service worker precachea, como los quiere `includeAssets` (sin barra inicial). */
export function activosDelEscudo(institucion = INSTITUCION) {
  return [institucion.escudo.color, institucion.escudo.blanco].map((ruta) =>
    ruta.replace(/^\//, ''),
  )
}
