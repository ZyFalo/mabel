import { describe, it, expect } from 'vitest'

/**
 * `pages/` solo contiene rutas (A-10, cambio `archivos-grandes`).
 *
 * Qué protege. `Settings` vivía en `pages/` sin ser una ruta —es el diálogo que
 * abre `StudentLayout`, y `/settings` redirige a `/home`—, y cuatro módulos de
 * fuera de `pages/` importaban de él (el componente y, por el tipo `TabId`,
 * la barra lateral, el menú del usuario y el contexto del `Outlet`). Una carpeta
 * que dice «aquí están las pantallas» y guarda otra cosa deja de decir la
 * verdad, y un componente que importa de una página invierte la dependencia:
 * lo reutilizable acaba colgando de una pantalla.
 *
 * Dos invariantes, leídos del código:
 *  1. Todo `.tsx` de `pages/` es el componente de una ruta: `App.tsx` lo importa
 *     (directo o con `lazy`) y lo usa en un `<Route>`.
 *  2. Nada fuera de `pages/` importa de `pages/`, salvo `App.tsx` y las pruebas.
 *
 * Se lee el código con `import.meta.glob` y `?raw`, como
 * `escala-tipografica.test.ts`: sin `node:fs`.
 */

const PAGINAS = import.meta.glob(['../pages/**/*.tsx', '!../pages/**/__pruebas__/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const RESTO = import.meta.glob(
  [
    '../**/*.{ts,tsx}',
    '!../pages/**',
    '!../App.tsx',
    '!../**/__pruebas__/**',
    '!../**/*.{test,spec}.{ts,tsx}',
    '!../test/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

const APP = import.meta.glob('../App.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** El código sin comentarios de bloque, de línea ni de JSX. */
function sinComentarios(codigo: string): string {
  return codigo
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
}

function nombre(ruta: string): string {
  return ruta.replace('../', 'src/')
}

const APP_SIN_COMENTARIOS = sinComentarios(Object.values(APP)[0] ?? '')

/** Lo que cuelga de `<Routes>`: ahí todo componente es el elemento de una ruta. */
const RUTAS = APP_SIN_COMENTARIOS.slice(APP_SIN_COMENTARIOS.indexOf('<Routes>'))

/** `pages/admin/Config.tsx` -> `./pages/admin/Config`. */
function especificadorEnApp(ruta: string): string {
  return ruta.replace('../', './').replace(/\.tsx$/, '')
}

/** El identificador con que `App.tsx` trae esa página, directo o con `lazy`. */
function identificadorEnApp(ruta: string): string | null {
  const especificador = especificadorEnApp(ruta)
  const escapado = especificador.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  const directo = new RegExp(`import\\s+(\\w+)\\s+from\\s+['"]${escapado}['"]`).exec(
    APP_SIN_COMENTARIOS,
  )
  if (directo) return directo[1]
  const diferido = new RegExp(
    `const\\s+(\\w+)\\s*=\\s*lazy\\([\\s\\S]*?import\\(\\s*['"]${escapado}['"]\\s*\\)`,
  ).exec(APP_SIN_COMENTARIOS)
  return diferido ? diferido[1] : null
}

/**
 * Los `.tsx` de `pages/` que no son pantallas de una ruta pero se quedan: ninguno.
 * Una lista vacía y una prueba que la exige vacía, para que nadie la use de
 * escondite.
 */
const NO_SON_RUTAS: string[] = []

describe('pages/ solo contiene rutas', () => {
  it('la lectura del código funciona', () => {
    // Si el glob se rompiera en silencio, «todas son rutas» sería una mentira.
    expect(Object.keys(PAGINAS).length).toBeGreaterThanOrEqual(20)
    expect(APP_SIN_COMENTARIOS).toContain('<Routes>')
    expect(Object.keys(RESTO).length).toBeGreaterThan(100)
  })

  it('cada archivo de pages/ es una ruta de App.tsx', () => {
    const sinRuta: string[] = []
    for (const ruta of Object.keys(PAGINAS)) {
      if (NO_SON_RUTAS.includes(nombre(ruta))) continue
      const id = identificadorEnApp(ruta)
      const enUnaRuta = id !== null && new RegExp(`<${id}[\\s/>]`).test(RUTAS)
      if (!enUnaRuta) sinRuta.push(nombre(ruta))
    }
    expect(
      sinRuta,
      `${sinRuta.join(', ')}: hay un .tsx en pages/ que App.tsx no usa en ningún <Route>. ` +
        'Si es un diálogo o una pieza, va a components/; pages/ solo guarda pantallas con su ruta.',
    ).toEqual([])
  })

  it('la lista de excepciones está vacía', () => {
    expect(NO_SON_RUTAS).toEqual([])
  })

  it('nada fuera de pages/ y App.tsx importa de pages/', () => {
    const IMPORTA_DE_PAGES = /(?:from\s+|import\(\s*|import\s+)['"][^'"]*\/pages\/[^'"]*['"]/
    const culpables = Object.entries(RESTO)
      .filter(([, codigo]) => IMPORTA_DE_PAGES.test(sinComentarios(codigo)))
      .map(([ruta]) => nombre(ruta))
    expect(
      culpables,
      `${culpables.join(', ')}: importan de pages/. Lo que dos pantallas o un componente ` +
        'necesitan va a components/, hooks/, utils/ o types/; ni siquiera un tipo se importa de una página.',
    ).toEqual([])
  })
})
