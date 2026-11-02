import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { request } from '@playwright/test'
import { API_DE_LAS_E2E, CUENTA } from './apoyo'

/**
 * Lo primero que corre en cada `npx playwright test` (`globalSetup`): deja la base
 * en un estado conocido y comprueba que el backend que va a atender las pruebas
 * es el que está conectado a ella.
 *
 * 1. **Siembra** con `backend/scripts/sembrar_e2e.py` (migra la base, borra lo que
 *    dejó la corrida anterior y crea la cuenta de pruebas, el segundo estudiante,
 *    el personal y los datos mínimos). Se niega ante una base que no sea local y
 *    desechable, y entonces esta corrida se detiene sin haber tocado nada.
 *    `E2E_RELLENO=N` añade N estudiantes, conversaciones, eventos y reportes.
 * 2. **Comprueba** que el backend del 8000 acepta la cuenta recién sembrada. Si
 *    no la acepta, no usa la base que se acaba de sembrar. Playwright ya no
 *    reutiliza un backend levantado (`playwright.config.ts`: lo arranca él, con el
 *    entorno de las pruebas, o se detiene), así que esto es la segunda red: lo que
 *    atiende el 8000 no es lo que Playwright arrancó, o la base cambió entre la
 *    siembra y aquí.
 *
 *    Entra con la cuenta SEMBRADA (`CUENTA`, de `cuenta-de-pruebas.json`), no con
 *    `CORREO`/`CLAVE`, que `E2E_EMAIL` y `E2E_PASSWORD` sustituyen: un backend de
 *    desarrollo con esa otra cuenta pasaba la comprobación sin usar la base sembrada
 *    (revisión de `ci-completo`, H4). Y contra la URL que usan las pruebas
 *    (`API_DE_LAS_E2E`), sin `E2E_API`.
 *
 * Playwright arranca los `webServer` antes que esto, y el backend arranca bien con
 * una base aún vacía: su `lifespan` no la toca.
 */

const RAIZ = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const BACKEND = path.join(RAIZ, 'backend')
const PYTHON = process.env.E2E_PYTHON ?? path.join(BACKEND, '.venv', 'bin', 'python')

function sembrar() {
  const relleno = process.env.E2E_RELLENO
  const argumentos = ['-m', 'scripts.sembrar_e2e', ...(relleno ? ['--relleno', relleno] : [])]
  try {
    const salida = execFileSync(PYTHON, argumentos, {
      cwd: BACKEND,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
    })
    console.log(`Base de las e2e sembrada: ${salida.trim().split('\n').pop()}`)
  } catch (e) {
    const fallo = e as { stderr?: string; stdout?: string; message: string }
    throw new Error(
      'No se pudo sembrar la base de las pruebas de extremo a extremo.\n' +
        `${(fallo.stderr || fallo.stdout || fallo.message).trim()}\n\n` +
        'Hace falta una base desechable (con «prueba» o «test» en el nombre) y su URL en ' +
        'E2E_DATABASE_URL: docs/TESTING_STRATEGY.md §4.4.',
    )
  }
}

async function comprobarQueElBackendUsaLaBaseSembrada() {
  const cliente = await request.newContext()
  try {
    let respuesta
    try {
      respuesta = await cliente.post(`${API_DE_LAS_E2E}/auth/login`, {
        data: { email: CUENTA.email, password: CUENTA.password },
        timeout: 20_000,
      })
    } catch (e) {
      throw new Error(`El backend de ${API_DE_LAS_E2E} no responde: ${String(e)}`)
    }
    if (!respuesta.ok()) {
      throw new Error(
        `El backend de ${API_DE_LAS_E2E} no acepta la cuenta sembrada (${CUENTA.email}): el inicio de ` +
          `sesión respondió ${respuesta.status()}.\n` +
          'Eso quiere decir que NO usa la base que se acaba de sembrar. Lo más probable es que haya un ' +
          'backend ajeno atendiendo el 8000 (el de desarrollo, conectado a otra base). Páralo y deja que ' +
          'Playwright arranque el suyo, o arráncalo con la misma E2E_DATABASE_URL con la que se ha sembrado.',
      )
    }
  } finally {
    await cliente.dispose()
  }
}

export default async function prepararLaBase() {
  sembrar()
  await comprobarQueElBackendUsaLaBaseSembrada()
}
