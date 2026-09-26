#!/usr/bin/env node
/**
 * El estudiante no descarga el panel de administración (E-3a).
 *
 * Hasta el 2026-09-26 `App.tsx` importaba de forma estática `AdminLayout` y
 * las ocho páginas del panel, y con ellas `recharts`: todo iba en un único
 * trozo de 1,3 MB (365 kB comprimido) que cada estudiante descargaba al
 * entrar, desde su móvil y muchas veces con datos. Y aunque el panel se
 * cargara con `React.lazy`, el service worker precacheaba por defecto TODOS los
 * trozos del build: el móvil los habría descargado igual, en segundo plano.
 *
 * Qué comprueba, sobre el build (`dist/`):
 *
 *   1. Cada módulo del panel es un trozo propio que se carga con `import()`
 *      dinámico, y ninguno está en la carga inicial.
 *   2. Ningún fichero de la carga inicial —el trozo de entrada y lo que importa
 *      de forma estática— lleva `recharts` ni es un trozo `panel-`: si una
 *      dependencia compartida acabara en uno, el estudiante lo descargaría
 *      igual, y fuera del precache.
 *   3. El precache de `sw.js` no lleva JavaScript que la carga inicial no use.
 *
 * Lee el manifiesto de Vite (`build.manifest`), los ficheros y `sw.js`; no
 * necesita dependencias. Uso, tras `vite build` (el script `build` ya lo
 * encadena): `node scripts/comprobar-carga-inicial.mjs [dist]`. Sale con 1 si
 * algo falla.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

const DIST = path.resolve(process.argv[2] ?? 'dist')

/** Lo que no puede viajar en la carga inicial: el marco del panel y sus páginas. */
const PANEL = [
  'src/components/admin/AdminLayout.tsx',
  'src/pages/admin/Dashboard.tsx',
  'src/pages/admin/Users.tsx',
  'src/pages/admin/Reports.tsx',
  'src/pages/admin/SafetyEvents.tsx',
  'src/pages/admin/Metrics.tsx',
  'src/pages/admin/StudyImports.tsx',
  'src/pages/admin/Config.tsx',
  'src/pages/admin/AuditLogs.tsx',
]

/**
 * Una clase CSS que `recharts` escribe en su código y la minificación conserva
 * (`RechartsWrapper`). Buscarla en los ficheros no depende de cómo se llamen
 * los trozos.
 */
const MARCA_DE_RECHARTS = 'recharts-wrapper'

const fallos = []

const rutaDelManifiesto = path.join(DIST, '.vite', 'manifest.json')
if (!existsSync(rutaDelManifiesto)) {
  console.error(
    `✗ No hay manifiesto de Vite en ${rutaDelManifiesto}: activa \`build.manifest\` en vite.config.js y vuelve a construir.`,
  )
  process.exit(1)
}
const manifiesto = JSON.parse(readFileSync(rutaDelManifiesto, 'utf8'))

const [claveDeEntrada, entrada] =
  Object.entries(manifiesto).find(([, trozo]) => trozo.isEntry) ?? []
if (!entrada) {
  console.error('✗ El manifiesto no tiene trozo de entrada.')
  process.exit(1)
}

// La carga inicial: la entrada y todo lo que importa de forma estática.
const iniciales = new Set([claveDeEntrada])
const pendientes = [claveDeEntrada]
while (pendientes.length > 0) {
  for (const importado of manifiesto[pendientes.pop()].imports ?? []) {
    if (!iniciales.has(importado)) {
      iniciales.add(importado)
      pendientes.push(importado)
    }
  }
}
const ficherosIniciales = [...iniciales].map((clave) => manifiesto[clave].file)

// 1. El panel, en trozos propios y dinámicos.
for (const modulo of PANEL) {
  const trozo = manifiesto[modulo]
  if (!trozo) {
    fallos.push(`${modulo} no es un trozo propio: App.tsx lo importa de forma estática`)
    continue
  }
  if (!trozo.isDynamicEntry) fallos.push(`${modulo} no se carga con import() dinámico`)
  if (iniciales.has(modulo)) fallos.push(`${modulo} está en la carga inicial`)
}

// `vite.config.js` llama `panel-` a todo trozo que no es la entrada, porque el
// panel es la única importación dinámica del proyecto. Si aparece otra, su
// trozo se llamaría `panel-…` y quedaría fuera del precache sin ser del panel.
for (const [clave, trozo] of Object.entries(manifiesto)) {
  if (trozo.isDynamicEntry && !PANEL.includes(clave)) {
    fallos.push(
      `${clave} se carga con import() dinámico y no es del panel: su trozo se llamaría panel-… y ` +
        'quedaría fuera del precache. Afina chunkFileNames en vite.config.js',
    )
  }
}

// 2. Nada del panel en la carga inicial.
for (const fichero of ficherosIniciales) {
  const codigo = readFileSync(path.join(DIST, fichero), 'utf8')
  if (codigo.includes(MARCA_DE_RECHARTS)) {
    fallos.push(`${fichero}, de la carga inicial, contiene recharts`)
  }
  if (path.basename(fichero).startsWith('panel-')) {
    fallos.push(
      `${fichero} es un trozo del panel y la carga inicial lo importa de forma estática: ` +
        'una dependencia compartida acabó en él',
    )
  }
}

// 3. El precache, sin JavaScript que la carga inicial no use.
const rutaDelServiceWorker = path.join(DIST, 'sw.js')
const precache = existsSync(rutaDelServiceWorker)
  ? [...readFileSync(rutaDelServiceWorker, 'utf8').matchAll(/url:"([^"]+)"/g)].map((m) => m[1])
  : []
if (!precache.includes(entrada.file)) {
  fallos.push(
    `El trozo de entrada (${entrada.file}) no está en el precache de sw.js: o no se generó el ` +
      'service worker, o esta comprobación ya no sabe leerlo',
  )
}
const deLaCargaInicial = new Set(ficherosIniciales)
for (const url of precache) {
  if (!url.endsWith('.js') || !url.startsWith('assets/')) continue
  if (!deLaCargaInicial.has(url)) {
    fallos.push(
      `El precache de sw.js incluye ${url}, que la carga inicial no usa: el móvil del estudiante ` +
        'lo descargaría en segundo plano',
    )
  }
}

// La medida, para anotarla.
const bytes = ficherosIniciales.map((f) => readFileSync(path.join(DIST, f)))
const crudo = bytes.reduce((n, b) => n + b.length, 0)
const comprimido = bytes.reduce((n, b) => n + gzipSync(b).length, 0)
console.log(
  `Carga inicial: ${ficherosIniciales.length} fichero(s) JS, ${(crudo / 1024).toFixed(1)} KiB ` +
    `(${(comprimido / 1024).toFixed(1)} KiB con gzip). Precache: ${precache.length} entradas.`,
)

if (fallos.length > 0) {
  for (const fallo of fallos) console.error(`✗ ${fallo}`)
  process.exit(1)
}
console.log('✓ El panel de administración queda fuera de la carga inicial y del precache.')
