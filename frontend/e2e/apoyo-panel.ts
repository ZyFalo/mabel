import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page } from '@playwright/test'
import type * as Axe from 'axe-core'
import { CUENTA, inyectarAxe } from './apoyo'

/**
 * Lo que comparten las pruebas del panel de administración.
 *
 * Hasta el 2026-09-22 el panel no tenía NINGUNA prueba end-to-end: todo lo
 * que se había validado de él, se validó con guiones de un solo uso que se
 * borraban al terminar. Esto es lo que hace falta para que esas mediciones se
 * queden.
 */

// `E2E_API` deja medir contra otro backend local mientras se escribe una
// prueba, sin tomar el cerrojo de las e2e; la prueba de verdad corre contra
// el 8000.
const API = process.env.E2E_API ?? 'http://localhost:8000/api/v1'
const RAIZ = fileURLToPath(new URL('../..', import.meta.url))
const BACKEND = path.join(RAIZ, 'backend')
const PYTHON = process.env.E2E_PYTHON ?? path.join(BACKEND, '.venv', 'bin', 'python')

export type RolDePersonal = 'admin' | 'clinical_reviewer'

/** Las páginas del panel, con el nombre que debe decir su pestaña. */
export const PAGINAS: { ruta: string; nombre: string; rol: RolDePersonal }[] = [
  { ruta: '/admin', nombre: 'Resumen', rol: 'admin' },
  { ruta: '/admin/users', nombre: 'Usuarios', rol: 'admin' },
  { ruta: '/admin/reports', nombre: 'Reportes', rol: 'admin' },
  { ruta: '/admin/safety-events', nombre: 'Eventos de seguridad', rol: 'admin' },
  { ruta: '/admin/metrics', nombre: 'Métricas', rol: 'admin' },
  { ruta: '/admin/config', nombre: 'Configuración', rol: 'admin' },
  { ruta: '/admin/logs', nombre: 'Bitácora', rol: 'admin' },
  // La única página que ve el revisor clínico, y con datos que el
  // administrador no ve: se mide aparte.
  { ruta: '/admin/safety-events', nombre: 'Eventos de seguridad', rol: 'clinical_reviewer' },
]

const sesiones = new Map<RolDePersonal, { token: string; user: unknown }>()

/**
 * Entra con una cuenta de personal sembrando el token, sin formulario.
 *
 * El token lo firma `backend/scripts/token_de_prueba.py` con el secreto del
 * entorno local, para la primera cuenta activa del rol. No hay contraseña de
 * administrador en el repositorio: las pruebas del estudiante sí guardan la
 * suya, pero la de un administrador no se escribe en el código. El script se
 * niega a trabajar contra una base que no sea local.
 *
 * Se llama una vez por rol y proceso; el resto de pruebas reutiliza la sesión.
 */
export async function entrarComoPersonal(page: Page, rol: RolDePersonal) {
  let sesion = sesiones.get(rol)
  if (!sesion) {
    let salida: string
    try {
      salida = execFileSync(PYTHON, ['-m', 'scripts.token_de_prueba', rol], {
        cwd: BACKEND,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      throw new Error(
        `No se pudo firmar un token de «${rol}» con ${PYTHON}. Hace falta el ` +
          `entorno virtual del backend y una cuenta activa de ese rol en la base local.\n${String(e)}`,
      )
    }
    const { token } = JSON.parse(salida.trim().split('\n').pop()!) as { token: string }
    const yo = await page.request.get(`${API}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!yo.ok()) throw new Error(`/users/me con el token de «${rol}»: ${yo.status()}`)
    sesion = { token, user: await yo.json() }
    sesiones.set(rol, sesion)
  }
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
    },
    [sesion.token, JSON.stringify(sesion.user)],
  )
}

/**
 * El botón que abre la ficha del segundo estudiante de la siembra, buscado por su correo.
 *
 * Hasta el 2026-11-02 las pruebas abrían «la primera fila» del listado de Usuarios, y
 * lo que eso abría dependía de los datos: el listado va por fecha de alta, la más
 * nueva primero, así que cualquier cuenta que se registrara después (o el relleno de
 * la siembra) cambiaba qué ficha se medía, y una cuenta de personal no tiene las
 * mismas acciones que un estudiante. El correo lo fija la siembra
 * (`cuenta-de-pruebas.json`), y es el único dato que el listado deja buscar entero.
 */
export async function botonDeLaFichaDelSegundoEstudiante(page: Page): Promise<Locator> {
  const { email } = CUENTA.segundo_estudiante
  await page.getByPlaceholder(/Email o nombre/).fill(email)
  const boton = page.getByRole('button', { name: /abrir la ficha/ })
  await expect(
    boton,
    `el listado de Usuarios no tiene a ${email}, el segundo estudiante que deja la siembra ` +
      '(backend/scripts/sembrar_e2e.py): la base no está sembrada',
  ).toHaveCount(1)
  return boton
}

/**
 * Espera a que la página deje de moverse.
 *
 * Imprescindible antes de medir contraste. Un diálogo que aún se desvanece
 * mezcla sus colores con el velo de detrás, y axe mide un contraste que nadie
 * llega a ver: la primera auditoría dio dos falsos «serios» exactamente así,
 * uno en la ficha de usuario y otro en el diálogo de acción masiva.
 */
export async function esperarQuietud(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
}

/**
 * Los resultados de axe que «necesitan revisión» y en este panel son fallos.
 *
 * `aria-prohibited-attr`: un `aria-label` en un elemento que no admite nombre
 * (un `<span>` sin rol) con texto dentro. axe no lo da por violación porque
 * el texto se sigue leyendo, pero el nombre se pierde: el contador del menú
 * se oía «99+» a secas, sin decir de qué (⑬-N2). Con `violations` solo, el
 * arnés no lo veía.
 */
export const INCOMPLETOS_QUE_FALLAN = ['aria-prohibited-attr']

/**
 * Las violaciones de accesibilidad de la página entera, en texto legible.
 *
 * WCAG 2.2 AA más las buenas prácticas de axe, y con el contraste ENCENDIDO:
 * a diferencia de `violacionesDeAccesibilidad` (src/test/render.tsx), que
 * corre en jsdom y no puede calcular colores, esto corre en un navegador de
 * verdad. Además de las violaciones, los incompletos de
 * `INCOMPLETOS_QUE_FALLAN`; los demás incompletos (un contraste sobre una
 * imagen de fondo, que axe no sabe medir) no cuentan.
 */
export async function violacionesAxe(page: Page): Promise<string[]> {
  await esperarQuietud(page)
  await inyectarAxe(page)
  return page.evaluate(async (incompletosQueFallan) => {
    const axe = (window as unknown as { axe: typeof Axe }).axe
    const r = await axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      },
      resultTypes: ['violations', 'incomplete'],
    })
    const describir = (v: Axe.Result, tipo: string) =>
      `${v.id}${tipo} [${v.impact}] ${v.help} → ${v.nodes.length} nodo/s: ` +
      v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(' | ')
    return [
      ...r.violations.map((v) => describir(v, '')),
      ...r.incomplete
        .filter((v) => incompletosQueFallan.includes(v.id))
        .map((v) => describir(v, ' (incompleto)')),
    ]
  }, INCOMPLETOS_QUE_FALLAN)
}

/** Los encabezados visibles, en orden de documento. */
export async function encabezados(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')]
      .filter((h) => h.checkVisibility())
      .map((h) => ({
        nivel: Number(h.tagName[1]),
        texto: (h.textContent ?? '').replace(/\s+/g, ' ').trim(),
      })),
  )
}

/**
 * Los saltos de nivel: un h3 sin h2 delante, o una página que no empieza en
 * h1. Un lector de pantalla navega por encabezados, y un salto le hace creer
 * que se ha perdido una sección.
 */
export function saltosDeNivel(hs: { nivel: number; texto: string }[]): string[] {
  const saltos: string[] = []
  if (hs.length > 0 && hs[0].nivel !== 1) saltos.push(`empieza en h${hs[0].nivel}`)
  for (let i = 1; i < hs.length; i++) {
    if (hs[i].nivel > hs[i - 1].nivel + 1) {
      saltos.push(`h${hs[i - 1].nivel} → h${hs[i].nivel} en «${hs[i].texto}»`)
    }
  }
  return saltos
}
