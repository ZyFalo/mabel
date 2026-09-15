import type { ReactElement } from 'react'
import { render, type RenderOptions } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import axe from 'axe-core'

/**
 * Ayudas compartidas por las pruebas de vista.
 *
 * `renderEnRuta` monta un componente dentro de un router en memoria, que
 * es lo que necesitan las páginas: casi todas llaman a `useNavigate`,
 * `useLocation` o pintan un `<Link>`, y sin router eso revienta antes de
 * poder comprobar nada.
 */
export function renderEnRuta(
  ui: ReactElement,
  {
    ruta = '/',
    patron,
    ...opciones
  }: { ruta?: string; patron?: string } & RenderOptions = {},
) {
  // `patron` monta una `<Route>` de verdad, y hace falta siempre que el
  // componente lea `useParams`. Sin ella, `useParams()` devuelve un
  // objeto vacío y la vista se queda en su rama de «sin parámetro»: la
  // prueba mide una pantalla que el estudiante no ve nunca. Pasó con
  // «Restablecer contraseña», que sin `:token` no llegaba a pedir nada y
  // se quedaba para siempre en su pantalla de carga.
  return render(ui, {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={[ruta]}>
        {patron ? (
          <Routes>
            <Route path={patron} element={children} />
          </Routes>
        ) : (
          children
        )}
      </MemoryRouter>
    ),
    ...opciones,
  })
}

/**
 * Pasa axe-core y devuelve las violaciones ya legibles.
 *
 * Se usa `axe-core` directamente, sin `jest-axe`: el matcher que aporta
 * esa librería falla con un «expected no violations» que no dice cuál,
 * y aquí interesa que el mensaje nombre la regla y el elemento para que
 * quien rompa algo dentro de seis meses sepa qué rompió.
 *
 * El conjunto de reglas es el mismo con el que se midió la aplicación en
 * el navegador el 2026-09-15, para que un fallo aquí signifique lo mismo
 * que un fallo allí.
 *
 * Dos reglas quedan fuera, y conviene saber por qué:
 *
 * - `color-contrast` — jsdom no resuelve variables CSS ni cascada, así
 *   que axe nunca podría medirlo: daría «incompleto», jamás un fallo.
 *   El contraste se comprueba en su propia prueba, sobre los tokens.
 * - `region` — aquí se monta UNA página suelta, sin el armazón que en la
 *   aplicación real aporta el `<main>`. Marcaría contenido fuera de
 *   región por un artefacto del montaje, no por un defecto real.
 */
export async function violacionesDeAccesibilidad(contenedor: Element): Promise<string[]> {
  const r = await axe.run(contenedor, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
    },
    rules: {
      'color-contrast': { enabled: false },
      region: { enabled: false },
    },
  })
  return r.violations.map(
    (v) =>
      `${v.id} [${v.impact}] ${v.help} → ${v.nodes.length} nodo/s: ` +
      v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(' | '),
  )
}
