#!/usr/bin/env node
/**
 * Compara el dibujo del avatar antes y después de optimizar sus capas (E-3b).
 *
 * Qué mide. SVGO a 2 decimales cambia las coordenadas de cada capa en una fracción
 * de píxel. Que el dibujo compuesto «siga igual» no se puede afirmar leyendo los
 * números: se pinta en un Chromium de verdad, las capas de antes (sacadas de git) y
 * las de después (las de la copia de trabajo), apiladas como las apila el componente
 * (`position: absolute`, `object-fit: fill`, `aspect-ratio: 912/1173`), y se cuentan
 * los píxeles que difieren.
 *
 * - Estados: los ocho de `AvatarState` (`idle`, `listening`, `thinking`, `speaking`,
 *   `error`, `surprised`, `calm`, `worried`) y, en `speaking`, cada una de sus cinco
 *   bocas abiertas (A, E, I, O, U). Cada uno compone las diez capas fijas y la boca
 *   que le toca.
 * - Tamaños: 190 px con densidad 2 y 327 px con densidad 3, que son los de Home en
 *   móvil y en pantalla grande.
 * - Métrica: porcentaje de píxeles cuya diferencia en algún canal (rojo, verde o azul)
 *   pasa de 16 sobre 255, sobre todos los píxeles de la figura compuesta sobre el
 *   papel de la aplicación. El umbral por composición es 0,01 %. Se informan además
 *   las 22 capas por separado.
 *
 * No incluye las animaciones (respiración, parpadeo, mirada): son CSS sobre las
 * mismas capas, y lo que se compara es el dibujo. Tampoco prueba Safari.
 *
 * Uso, desde `frontend/`:
 *
 *     node scripts/comparar-capas-del-avatar.mjs [--antes REF] [--umbral 0.01] [--salida DIR]
 *
 * `--antes` es la revisión de git de la que salen las capas originales (por defecto
 * `HEAD`, que sirve mientras las capas optimizadas no estén confirmadas; después,
 * el commit anterior al de la optimización). Con `--salida` guarda, de cada
 * estado, la captura de antes, la de después y la de las diferencias, más un
 * `index.html` para verlas juntas: es lo que ve quien aprueba el cambio a ojo.
 * Sale con 1 si alguna composición pasa del umbral. Necesita Chromium de Playwright
 * (`npx playwright install chromium`).
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

// ── Argumentos ────────────────────────────────────────────────────────────
function opcion(nombre, porDefecto) {
  const i = process.argv.indexOf(`--${nombre}`)
  return i === -1 ? porDefecto : process.argv[i + 1]
}
const ANTES = opcion('antes', 'HEAD')
const UMBRAL = Number(opcion('umbral', '0.01'))
const SALIDA = opcion('salida', null)

// ── Las capas, de git y del disco ─────────────────────────────────────────
const RAIZ = execFileSync('git', ['rev-parse', '--show-toplevel']).toString().trim()
const CARPETA = 'frontend/public/avatar/capasAvatar'

const CAPAS = execFileSync('git', ['ls-tree', '-r', '--name-only', ANTES, '--', CARPETA], {
  cwd: RAIZ,
})
  .toString()
  .split('\n')
  .filter((ruta) => ruta.endsWith('.svg'))
  .map((ruta) => ruta.slice(CARPETA.length + 1))
  .sort()

if (CAPAS.length === 0) {
  console.error(`No hay capas en ${ANTES}:${CARPETA}`)
  process.exit(2)
}

const deGit = (capa) =>
  execFileSync('git', ['show', `${ANTES}:${CARPETA}/${capa}`], {
    cwd: RAIZ,
    maxBuffer: 64 * 1024 * 1024,
  })
const delDisco = (capa) => readFileSync(path.join(RAIZ, CARPETA, capa))
const comoUri = (buffer) => `data:image/svg+xml;base64,${buffer.toString('base64')}`

const ORIGINALES = Object.fromEntries(CAPAS.map((c) => [c, comoUri(deGit(c))]))
const OPTIMIZADAS = Object.fromEntries(CAPAS.map((c) => [c, comoUri(delDisco(c))]))

// ── Lo que compone cada estado ────────────────────────────────────────────
/** Las capas que el componente pinta siempre, en su orden de apilado. */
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
const COMPOSICIONES = {
  idle: 'Boca/boca.svg',
  listening: 'Boca/sonrisa.svg',
  thinking: 'Boca/boca.svg',
  error: 'Boca/triste.svg',
  surprised: 'Boca/Sorpresa.svg',
  calm: 'Boca/SonrisaBase.svg',
  worried: 'Boca/triste.svg',
  'speaking-A': 'Boca/BocaA.svg',
  'speaking-E': 'Boca/BocaE.svg',
  'speaking-I': 'Boca/BocaI.svg',
  'speaking-O': 'Boca/BocaO.svg',
  'speaking-U': 'Boca/BocaU.svg',
}
const TAMANOS = [
  { ancho: 190, densidad: 2 },
  { ancho: 327, densidad: 3 },
]

// ── El navegador ──────────────────────────────────────────────────────────
/**
 * El papel de la aplicación (`--ink-50`), sobre el que se pinta la figura. Se compara
 * ya compuesto sobre un fondo opaco, que es lo que ve el estudiante: contra un fondo
 * transparente, los bordes casi transparentes de una capa cambian de color sin que
 * se note (el color de un píxel con 1/255 de opacidad no se ve), y la métrica los
 * contaría como diferencias de 255.
 */
const PAPEL = '#faf8f7'

/** Pinta `capas` apiladas en un lienzo de `ancho` px y devuelve una captura PNG en base64. */
async function pintar(page, uris, ancho) {
  await page.evaluate(
    async ({ uris, ancho, papel }) => {
      document.body.innerHTML = ''
      const figura = document.createElement('div')
      figura.id = 'figura'
      figura.style.cssText = `position:relative;width:${ancho}px;aspect-ratio:912/1173;background:${papel}`
      for (const uri of uris) {
        const img = document.createElement('img')
        img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:fill;'
        img.src = uri
        figura.append(img)
      }
      document.body.append(figura)
      await Promise.all([...figura.children].map((img) => img.decode()))
    },
    { uris, ancho, papel: PAPEL },
  )
  const png = await page.locator('#figura').screenshot()
  return png.toString('base64')
}

/** Compara dos capturas PNG: píxeles distintos, diferencia máxima y una imagen de las diferencias. */
async function comparar(page, a, b) {
  return page.evaluate(
    async ({ a, b }) => {
      const leer = async (base64) => {
        const img = new Image()
        img.src = `data:image/png;base64,${base64}`
        await img.decode()
        const lienzo = document.createElement('canvas')
        lienzo.width = img.naturalWidth
        lienzo.height = img.naturalHeight
        const ctx = lienzo.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0)
        return ctx.getImageData(0, 0, lienzo.width, lienzo.height)
      }
      const [x, y] = await Promise.all([leer(a), leer(b)])
      if (x.width !== y.width || x.height !== y.height) return { tamanoDistinto: true }
      const dif = document.createElement('canvas')
      dif.width = x.width
      dif.height = x.height
      const salida = dif.getContext('2d').createImageData(x.width, x.height)
      let distintos = 0
      let maxima = 0
      for (let i = 0; i < x.data.length; i += 4) {
        let d = 0
        for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(x.data[i + c] - y.data[i + c]))
        maxima = Math.max(maxima, d)
        if (d > 16) {
          distintos++
          salida.data.set([220, 38, 38, 255], i) // rojo: el que difiere
        } else {
          salida.data.set([255, 255, 255, d > 0 ? 40 : 0], i)
        }
      }
      dif.getContext('2d').putImageData(salida, 0, 0)
      return {
        distintos,
        total: x.width * x.height,
        maxima,
        imagen: dif.toDataURL('image/png').split(',')[1],
      }
    },
    { a, b },
  )
}

const pct = (r) => (100 * r.distintos) / r.total

// ── Recorrido ─────────────────────────────────────────────────────────────
const navegador = await chromium.launch()
const resultados = [] // { nombre, ancho, pct, maxima }
const capturas = [] // para el index.html
let fallo = false

try {
  for (const { ancho, densidad } of TAMANOS) {
    const contexto = await navegador.newContext({
      deviceScaleFactor: densidad,
      viewport: { width: 500, height: 700 },
    })
    const page = await contexto.newPage()
    await page.setContent(
      '<!doctype html><html><body style="margin:0;background:transparent"></body></html>',
    )

    // Las composiciones, estado por estado.
    for (const [estado, boca] of Object.entries(COMPOSICIONES)) {
      const capas = [...FIJAS, boca]
      const antes = await pintar(
        page,
        capas.map((c) => ORIGINALES[c]),
        ancho,
      )
      const despues = await pintar(
        page,
        capas.map((c) => OPTIMIZADAS[c]),
        ancho,
      )
      const r = await comparar(page, antes, despues)
      if (r.tamanoDistinto)
        throw new Error(
          `${estado} a ${ancho} px: las capturas no miden lo mismo (¿cambió un lienzo?)`,
        )
      const porcentaje = pct(r)
      if (porcentaje > UMBRAL) fallo = true
      resultados.push({
        nombre: estado,
        ancho,
        densidad,
        porcentaje,
        maxima: r.maxima,
        distintos: r.distintos,
      })
      capturas.push({ estado, ancho, antes, despues, diferencias: r.imagen, porcentaje })
    }

    // Cada capa por separado: dónde, si acaso, se nota.
    for (const capa of CAPAS) {
      const antes = await pintar(page, [ORIGINALES[capa]], ancho)
      const despues = await pintar(page, [OPTIMIZADAS[capa]], ancho)
      const r = await comparar(page, antes, despues)
      if (r.tamanoDistinto) throw new Error(`${capa} a ${ancho} px: las capturas no miden lo mismo`)
      resultados.push({
        nombre: capa,
        ancho,
        densidad,
        porcentaje: pct(r),
        maxima: r.maxima,
        distintos: r.distintos,
        capa: true,
      })
    }
    await contexto.close()
  }
} finally {
  await navegador.close()
}

// ── Informe ───────────────────────────────────────────────────────────────
const fmt = (n) => n.toFixed(4).replace('.', ',')
for (const { ancho, densidad } of TAMANOS) {
  console.log(
    `\n${ancho} px ×${densidad}   (píxeles con diferencia > 16/255; umbral ${fmt(UMBRAL)} % por composición)`,
  )
  for (const r of resultados.filter((x) => x.ancho === ancho)) {
    const marca = !r.capa && r.porcentaje > UMBRAL ? '  ✗ PASA DEL UMBRAL' : ''
    console.log(
      `  ${r.capa ? 'capa  ' : 'estado'} ${r.nombre.padEnd(24)} ${fmt(r.porcentaje).padStart(8)} %   máx. ${String(r.maxima).padStart(3)}${marca}`,
    )
  }
}
const composiciones = resultados.filter((r) => !r.capa)
const peor = composiciones.reduce((a, b) => (b.porcentaje > a.porcentaje ? b : a))
console.log(
  `\nPeor composición: ${peor.nombre} a ${peor.ancho} px, ${fmt(peor.porcentaje)} % (umbral ${fmt(UMBRAL)} %)`,
)

if (SALIDA) {
  mkdirSync(SALIDA, { recursive: true })
  const filas = []
  for (const c of capturas) {
    const base = `${c.estado}-${c.ancho}`
    for (const [tipo, dato] of [
      ['antes', c.antes],
      ['despues', c.despues],
      ['diferencias', c.diferencias],
    ]) {
      writeFileSync(path.join(SALIDA, `${base}-${tipo}.png`), Buffer.from(dato, 'base64'))
    }
    filas.push(
      `<tr><th>${c.estado}<br>${c.ancho} px<br>${fmt(c.porcentaje)} %</th>` +
        ['antes', 'despues', 'diferencias']
          .map((t) => `<td><img src="${base}-${t}.png" width="${c.ancho}" alt="${t}"></td>`)
          .join('') +
        '</tr>',
    )
  }
  writeFileSync(
    path.join(SALIDA, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Avatar: antes y después</title>
<style>body{font:14px system-ui;margin:16px}table{border-collapse:collapse}td,th{padding:4px 8px;border:1px solid #ddd;vertical-align:top;background:#faf8f7}th{text-align:left;font-weight:600}h1{font-size:16px}</style>
<h1>Avatar: capas originales (${ANTES}) contra optimizadas. A la derecha, en rojo, lo que difiere en más de 16/255</h1>
<table><tr><th></th><th>antes</th><th>después</th><th>diferencias</th></tr>${filas.join('')}</table>`,
  )
  console.log(`Capturas en ${path.resolve(SALIDA)}/index.html`)
}

process.exit(fallo ? 1 : 0)
