import { test as base, expect, type Page } from '@playwright/test'

// Todo lo demás de Playwright (`Page`, `Route`, `devices`…) pasa tal cual: las
// pruebas importan de aquí en vez de `@playwright/test`, y solo `test` cambia.
export * from '@playwright/test'

/**
 * Una violación de la política de contenido, vista desde la página.
 */
export interface ViolacionDeLaPolitica {
  /** La directiva que se incumplió, p. ej. `script-src-elem` o `connect-src`. */
  directiva: string
  /** Lo que se bloqueó: una URL, `inline`, `eval`… */
  bloqueado: string
  /** Dónde estaba la página. */
  pagina: string
}

/**
 * Lo que la vigilancia ha visto. La prueba que PROVOCA una violación a propósito
 * (para comprobar que el detector funciona) la lee y la `limpiar()`; todas las
 * demás ni la tocan, y si hay algo al terminar, fallan.
 */
export interface Vigilancia {
  violaciones: ViolacionDeLaPolitica[]
  /** Avisos de la consola de Chromium que nombran la política. */
  consola: Set<string>
  limpiar(): void
}

const GANCHO = '__informarViolacionDeLaPolitica'

/**
 * Cada prueba vigila la política de contenido, y falla si la página la incumple.
 *
 * Qué cubre (SEG-08b, D9 de `sesion-y-cabeceras`). En el proyecto `build`, la
 * aplicación llega con la `Content-Security-Policy` que pone FastAPI, y lo
 * peligroso de ponerla es lo que se rompe en silencio: una fuente que no carga,
 * un procesador de audio que cae a su plan B, un `<style>` que no se aplica.
 * Ninguna aserción de una prueba funcional lo ve. El navegador, en cambio,
 * lo cuenta: dispara `securitypolicyviolation` por cada bloqueo.
 *
 * Cómo. Un script de inicio, en cada documento de cada página del contexto, escucha
 * ese evento y se lo da a Node por una función expuesta, que sobrevive a las
 * navegaciones (un arreglo dentro de `window` se perdería en cada una). Como
 * segunda red, los avisos de consola de Chromium que nombran la política: dicen lo
 * mismo por otro camino, y cazan lo que ocurre antes de que el script de inicio
 * llegue a escuchar. Al terminar la prueba, ambas listas tienen que estar vacías.
 *
 * En el proyecto `chromium` (servidor de Vite) no hay política y la lista siempre
 * sale vacía: la vigilancia no cuesta nada ahí y no cambia nada.
 *
 * Lo que no ve: las violaciones dentro de un service worker o de un worker, que
 * ocurren en otro contexto. `politica-de-contenido.spec.ts` las comprueba aparte.
 */
export const test = base.extend<{ vigilanteDeLaPolitica: Vigilancia }>({
  vigilanteDeLaPolitica: [
    async ({ context }, use) => {
      const violaciones: ViolacionDeLaPolitica[] = []
      const consola = new Set<string>()

      await context.exposeFunction(GANCHO, (v: ViolacionDeLaPolitica) => {
        violaciones.push(v)
      })
      await context.addInitScript((gancho) => {
        document.addEventListener(
          'securitypolicyviolation',
          (e) => {
            const informar = (window as unknown as Record<string, (v: unknown) => void>)[gancho]
            informar?.({
              directiva: e.effectiveDirective,
              bloqueado: e.blockedURI,
              pagina: e.documentURI,
            })
          },
          true,
        )
      }, GANCHO)

      const vigilar = (page: Page) => {
        page.on('console', (mensaje) => {
          if (mensaje.type() === 'error' && /Content Security Policy/i.test(mensaje.text())) {
            consola.add(mensaje.text().slice(0, 300))
          }
        })
      }
      context.pages().forEach(vigilar)
      context.on('page', vigilar)

      await use({
        violaciones,
        consola,
        limpiar() {
          violaciones.length = 0
          consola.clear()
        },
      })

      expect(
        violaciones,
        `La página incumplió la política de contenido:\n${violaciones
          .map((v) => `  · ${v.directiva} bloqueó «${v.bloqueado}» en ${v.pagina}`)
          .join('\n')}`,
      ).toEqual([])
      expect(
        [...consola],
        `Chromium avisó de la política de contenido en la consola:\n${[...consola].join('\n')}`,
      ).toEqual([])
    },
    { auto: true },
  ],
})
