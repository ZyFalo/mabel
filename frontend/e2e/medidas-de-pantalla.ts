import type { Page } from '@playwright/test'

/**
 * Lo que la matriz de tamaños del panel mide en cada pantalla (decisión 51 del
 * PO; cambio `repaso-del-panel`, 2026-10-18).
 *
 * Hasta aquí el panel se medía con axe a 1440 y a 768 px y, en el resto de
 * anchos, a ojo. Estas mediciones dicen lo que axe no mira: si la página se
 * desplaza de lado, si dos controles se pisan, si un texto se corta, si a un
 * control no se puede llegar y si se puede pulsar con el dedo.
 *
 * Cada medición corre dentro de la página y devuelve una frase por defecto,
 * con el elemento que lo tiene; una lista vacía es una pantalla sana. Cada
 * una tiene su metaprueba en `panel-responsive.spec.ts`, que mete el defecto
 * en una pantalla de verdad y exige que se vea (mutaciones D1P-M34).
 *
 * Cómo lee la página, porque de eso dependen los falsos positivos:
 *
 * - **Lo que recorta a un elemento** no son todos sus antepasados, sino los
 *   de su cadena de bloques contenedores: un `position: absolute` se escapa
 *   de los antepasados sin posicionar que haya hasta el suyo, y un `fixed`,
 *   de todos salvo los que llevan `transform` o `filter`. Sin esto, el menú
 *   desplegable de la ficha (absoluto) se daba por recortado por un contenedor
 *   que no lo recorta.
 * - **Un contenedor que desplaza no corta**: lo que queda fuera se alcanza
 *   desplazándolo. Solo corta `overflow: hidden` o `clip`. Lo que sí es
 *   inalcanzable es lo que queda ANTES del principio de un contenedor que
 *   desplaza, como el lado izquierdo de un contenido centrado más ancho que
 *   su caja: ningún desplazamiento llega ahí.
 * - **Dos controles se comparan donde conviven.** Si comparten el contenedor
 *   que los desplaza, se comparan enteros, también lo que está más abajo del
 *   borde de la ventana: lo que se pisa en `<main>` se pisa al bajar. Si no,
 *   solo lo que se ve ahora, porque su posición relativa cambia al desplazar:
 *   la cabecera fija y una fila de la tabla que pasa por debajo no son un
 *   defecto.
 * - **Las capas.** Con un diálogo abierto, solo cuenta lo que vive dentro de
 *   él (la misma regla que `buscarSolapamientos`, en `apoyo.ts`). Lo que tapa
 *   un velo (`aria-hidden` y fijo, como el del menú del móvil) no se pulsa,
 *   así que no se compara.
 * - **Lo guardado**: un elemento posicionado y entero fuera de la ventana
 *   está guardado, no perdido: el enlace «Saltar al contenido principal»,
 *   que aparece al recibir el foco, o el menú del móvil cerrado (además
 *   inerte).
 */

export interface Tamano {
  ancho: number
  alto: number
}

/**
 * Los 17 tamaños de la decisión 51: seis teléfonos de pie, dos tumbados,
 * cuatro tabletas y cinco escritorios. 2560 px es donde se comprueba que el
 * contenido no se pierde en una pantalla enorme.
 */
export const TAMANOS_DEL_PANEL: readonly Tamano[] = [
  { ancho: 320, alto: 568 },
  { ancho: 360, alto: 640 },
  { ancho: 375, alto: 667 },
  { ancho: 390, alto: 844 },
  { ancho: 412, alto: 915 },
  { ancho: 430, alto: 932 },
  { ancho: 667, alto: 375 },
  { ancho: 844, alto: 390 },
  { ancho: 768, alto: 1024 },
  { ancho: 820, alto: 1180 },
  { ancho: 1024, alto: 1366 },
  { ancho: 1180, alto: 820 },
  { ancho: 1280, alto: 800 },
  { ancho: 1366, alto: 768 },
  { ancho: 1440, alto: 900 },
  { ancho: 1920, alto: 1080 },
  { ancho: 2560, alto: 1440 },
]

export interface Medidas {
  lateral: string[]
  solapes: string[]
  cortado: string[]
  inalcanzable: string[]
  tactil: string[]
  ancho: string[]
}

export const NOMBRE_DE_LA_MEDIDA: Record<keyof Medidas, string> = {
  lateral: 'desplazamiento lateral',
  solapes: 'controles que se pisan',
  cortado: 'texto cortado',
  inalcanzable: 'contenido inalcanzable',
  tactil: 'zonas táctiles de menos de 24 px',
  ancho: 'el contenedor en una pantalla grande',
}

/** Pone la ventana en ese tamaño y espera a que el panel termine de responder. */
export async function ponerTamano(page: Page, t: Tamano) {
  await page.setViewportSize({ width: t.ancho, height: t.alto })
  await esperarQueSeAsiente(page)
}

/**
 * Espera a que la pantalla deje de cambiar.
 *
 * El panel responde al tamaño con `useMediaQuery` y `ResizeObserver` (las
 * tablas pasan a tarjetas según el ancho de su contenedor), que avisan un
 * fotograma después del cambio, y React pinta en el siguiente. Se espera a
 * que terminen las animaciones que tienen fin y a tres fotogramas seguidos
 * sin cambios en el árbol ni en lo que mide el contenido.
 */
export async function esperarQueSeAsiente(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => {
      const vueltas = a.effect?.getTiming().iterations
      return a.playState !== 'running' || vueltas === Infinity
    }),
  )
  await page.evaluate(async () => {
    const firma = () => {
      const main = document.querySelector('main')
      return [
        document.querySelectorAll('*').length,
        main?.scrollHeight,
        main?.scrollWidth,
        document.documentElement.scrollWidth,
      ].join()
    }
    let anterior = firma()
    let quietos = 0
    for (let i = 0; i < 60 && quietos < 3; i++) {
      await new Promise((r) => requestAnimationFrame(() => r(null)))
      const ahora = firma()
      quietos = ahora === anterior ? quietos + 1 : 0
      anterior = ahora
    }
  })
}

/** Las seis mediciones de la pantalla tal como está. */
export async function medirPantalla(page: Page, t: Tamano): Promise<Medidas> {
  return page.evaluate(medicionesEnLaPagina, { pantallaGrande: t.ancho >= 1920 })
}

/** Junta lo que falló en frases para el mensaje de la prueba; vacío si nada. */
export function defectos(m: Medidas): string[] {
  return (Object.keys(m) as (keyof Medidas)[]).flatMap((k) =>
    m[k].map((d) => `${NOMBRE_DE_LA_MEDIDA[k]}: ${d}`),
  )
}

/**
 * Corre dentro de la página: todo lo que usa tiene que estar aquí dentro,
 * porque Playwright la envía como texto.
 */
function medicionesEnLaPagina({ pantallaGrande }: { pantallaGrande: boolean }): Medidas {
  type Eje = 'visible' | 'corta' | 'desplaza'
  interface Caja {
    izq: number
    der: number
    arr: number
    aba: number
  }
  interface Recorte {
    el: HTMLElement
    caja: Caja
    x: Eje
    y: Eje
  }

  const TOLERANCIA = 1
  const MINIMO_TACTIL = 24
  const SELECTOR_DE_CONTROLES = [
    'button',
    'a[href]',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    'summary',
    '[role="button"]',
    '[role="link"]',
    '[role="tab"]',
    '[role="switch"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="menuitem"]',
    '[role="option"]',
  ].join(', ')

  // Se mide en reposo: arriba del todo y sin desplazar nada de lado.
  window.scrollTo(0, 0)
  for (const el of document.querySelectorAll<HTMLElement>('*')) {
    if (el.scrollTop !== 0) el.scrollTop = 0
    if (el.scrollLeft !== 0) el.scrollLeft = 0
  }

  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight

  const estilos = new Map<Element, CSSStyleDeclaration>()
  const estilo = (el: Element) => {
    let cs = estilos.get(el)
    if (!cs) {
      cs = getComputedStyle(el)
      estilos.set(el, cs)
    }
    return cs
  }

  const caja = (r: DOMRect): Caja => ({ izq: r.left, der: r.right, arr: r.top, aba: r.bottom })
  const vacia = (c: Caja) => c.der - c.izq < 1 || c.aba - c.arr < 1
  const redondo = (n: number) => Math.round(n)

  const describir = (el: Element) => {
    const h = el as HTMLElement
    const nombre = (h.getAttribute('aria-label') || h.getAttribute('title') || h.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40)
    const clase =
      typeof h.className === 'string' && h.className.trim()
        ? `.${h.className.trim().split(/\s+/)[0]}`
        : ''
    return `<${h.tagName.toLowerCase()}${clase}>${nombre ? ` «${nombre}»` : ''}`
  }

  /** Oculto a la vista a propósito: el patrón `sr-only` y sus parientes. */
  const ocultoALaVista = (el: Element) => {
    for (let p: Element | null = el; p; p = p.parentElement) {
      const cs = estilo(p)
      if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') return true
      if (cs.position === 'absolute') {
        const r = p.getBoundingClientRect()
        if (r.width <= 1 && r.height <= 1) return true
      }
    }
    return false
  }

  const esVisible = (el: Element) => {
    const h = el as HTMLElement
    if (estilo(h).display === 'contents') return false
    if (
      !h.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
        contentVisibilityAuto: true,
      })
    )
      return false
    const r = h.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    if (h.closest('[inert]')) return false
    for (let p: Element | null = h; p; p = p.parentElement) {
      if (Number(estilo(p).opacity) <= 0.05) return false
    }
    return !ocultoALaVista(h)
  }

  /** Posicionado y entero fuera de la ventana: guardado, no perdido. */
  const guardado = (el: Element) => {
    const r = el.getBoundingClientRect()
    if (!(r.right <= 0 || r.left >= vw || r.bottom <= 0)) return false
    for (let p: Element | null = el; p; p = p.parentElement) {
      const pos = estilo(p).position
      if (pos === 'absolute' || pos === 'fixed') return true
    }
    return false
  }

  const tipoDeEje = (v: string): Eje =>
    v === 'visible' ? 'visible' : v === 'hidden' || v === 'clip' ? 'corta' : 'desplaza'

  /** Lo que hace de bloque contenedor a un descendiente `fixed`. */
  const contieneAFijos = (cs: CSSStyleDeclaration) =>
    cs.transform !== 'none' ||
    cs.filter !== 'none' ||
    cs.perspective !== 'none' ||
    /\b(paint|layout|strict|content)\b/.test(cs.contain) ||
    /\b(transform|filter|perspective)\b/.test(cs.willChange)

  const cadenas = new Map<Element, { recortes: Recorte[]; fijo: boolean }>()
  /**
   * Los antepasados que recortan al elemento, del más cercano al más lejano,
   * siguiendo sus bloques contenedores. `fijo`: la cadena acaba en la ventana.
   */
  const cadenaDeRecortes = (el: Element) => {
    const guardada = cadenas.get(el)
    if (guardada) return guardada
    const recortes: Recorte[] = []
    let posicion = estilo(el).position
    let fijo = posicion === 'fixed'
    for (
      let p = el.parentElement;
      p && p !== document.body && p !== document.documentElement;
      p = p.parentElement
    ) {
      const cs = estilo(p)
      if (posicion === 'fixed') {
        if (!contieneAFijos(cs)) continue
        fijo = false
      } else if (posicion === 'absolute') {
        if (cs.position === 'static' && !contieneAFijos(cs)) continue
      }
      const x = tipoDeEje(cs.overflowX)
      const y = tipoDeEje(cs.overflowY)
      if ((x !== 'visible' || y !== 'visible') && cs.display !== 'contents') {
        const r = p.getBoundingClientRect()
        const izq = r.left + p.clientLeft
        const arr = r.top + p.clientTop
        recortes.push({
          el: p,
          caja: { izq, arr, der: izq + p.clientWidth, aba: arr + p.clientHeight },
          x,
          y,
        })
      }
      posicion = cs.position
      if (posicion === 'fixed') fijo = true
    }
    const cadena = { recortes, fijo }
    cadenas.set(el, cadena)
    return cadena
  }

  const recortar = (c: Caja, recortes: Recorte[], hasta: Element | null): Caja => {
    let { izq, der, arr, aba } = c
    for (const rc of recortes) {
      if (rc.el === hasta) break
      if (rc.x !== 'visible') {
        izq = Math.max(izq, rc.caja.izq)
        der = Math.min(der, rc.caja.der)
      }
      if (rc.y !== 'visible') {
        arr = Math.max(arr, rc.caja.arr)
        aba = Math.min(aba, rc.caja.aba)
      }
    }
    return { izq, der, arr, aba }
  }

  const enLaVentana = (c: Caja): Caja => ({
    izq: Math.max(c.izq, 0),
    der: Math.min(c.der, vw),
    arr: Math.max(c.arr, 0),
    aba: Math.min(c.aba, vh),
  })

  /**
   * Las cajas de dos elementos, comparables: recortadas hasta el contenedor
   * que desplaza a los dos, o, si no comparten ninguno, a lo que se ve ahora.
   */
  const comparables = (a: Element, ca: Caja, b: Element, cb: Caja): [Caja, Caja] | null => {
    const A = cadenaDeRecortes(a)
    const B = cadenaDeRecortes(b)
    const desplazanB = new Set(
      B.recortes.filter((r) => r.x === 'desplaza' || r.y === 'desplaza').map((r) => r.el),
    )
    const comun =
      A.recortes.find((r) => (r.x === 'desplaza' || r.y === 'desplaza') && desplazanB.has(r.el))
        ?.el ?? null
    let ra = recortar(ca, A.recortes, comun)
    let rb = recortar(cb, B.recortes, comun)
    if (!comun && (A.fijo || B.fijo)) {
      ra = enLaVentana(ra)
      rb = enLaVentana(rb)
    }
    return vacia(ra) || vacia(rb) ? null : [ra, rb]
  }

  // La capa abierta: el último diálogo visible y dentro de la ventana.
  const capas = [
    ...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'),
  ].filter((d) => {
    if (!esVisible(d) || d.closest('[aria-hidden="true"]')) return false
    const r = d.getBoundingClientRect()
    return r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh
  })
  const capa = capas.length > 0 ? capas[capas.length - 1] : null

  // Un velo abierto (fijo, `aria-hidden`, que tapa al menos media ventana,
  // como el del menú del móvil): solo cuenta lo que flota por encima de él.
  const zIndice = (el: Element) => parseInt(estilo(el).zIndex, 10) || 0
  const velo =
    [...document.querySelectorAll<HTMLElement>('[aria-hidden="true"]')].find((v) => {
      if (estilo(v).position !== 'fixed' || !esVisible(v)) return false
      const r = v.getBoundingClientRect()
      return r.width * r.height >= (vw * vh) / 2
    }) ?? null
  const sobreElVelo = velo
    ? [...document.querySelectorAll<HTMLElement>('*')].filter(
        (el) =>
          estilo(el).position === 'fixed' &&
          el !== velo &&
          !el.closest('[aria-hidden="true"]') &&
          esVisible(el) &&
          zIndice(el) > zIndice(velo),
      )
    : []
  const enJuego = (el: Element) =>
    capa ? capa.contains(el) : velo ? sobreElVelo.some((f) => f.contains(el)) : true

  // Un desplegable abierto (el botón con `aria-expanded` y `aria-controls`, y
  // su panel posicionado) tapa a propósito lo que tiene debajo mientras está
  // abierto: lo de dentro no se compara con lo de fuera.
  const flotantes = [
    ...document.querySelectorAll<HTMLElement>('[aria-expanded="true"][aria-controls]'),
  ]
    .map((b) => document.getElementById(b.getAttribute('aria-controls') ?? ''))
    .filter((f): f is HTMLElement => {
      if (!f || !esVisible(f)) return false
      const pos = estilo(f).position
      return pos === 'absolute' || pos === 'fixed'
    })
  const flotanteDe = (el: Element) => flotantes.find((f) => f.contains(el)) ?? null

  const controles = [...document.querySelectorAll<HTMLElement>(SELECTOR_DE_CONTROLES)].filter(
    (el) => esVisible(el) && !guardado(el) && !el.closest('[aria-hidden="true"]') && enJuego(el),
  )

  /** Desplazamiento lateral del documento, de `<main>` y de los diálogos abiertos. */
  function medirLateral(): string[] {
    const fuera: string[] = []
    const doc = document.documentElement
    if (doc.scrollWidth > doc.clientWidth + TOLERANCIA) {
      fuera.push(`el documento: ${doc.scrollWidth} px de contenido en ${doc.clientWidth}`)
    }
    const candidatos = [
      ...document.querySelectorAll<HTMLElement>('main'),
      ...(capa ? [capa, ...capa.querySelectorAll<HTMLElement>('*')] : []),
    ]
    for (const el of candidatos) {
      if (!esVisible(el)) continue
      const cs = estilo(el)
      // Los que desplazan de lado a propósito (la tabla ancha) no cuentan:
      // solo los que desplazan en vertical y, sin querer, también de lado.
      if (tipoDeEje(cs.overflowY) !== 'desplaza' && el.tagName !== 'MAIN') continue
      if (tipoDeEje(cs.overflowX) !== 'desplaza') continue
      if (el.scrollWidth > el.clientWidth + TOLERANCIA) {
        fuera.push(`${describir(el)}: ${el.scrollWidth} px de contenido en ${el.clientWidth}`)
      }
    }
    return fuera
  }

  /** Controles que se pisan: el solape tiene que medir al menos 2 px por cada lado. */
  function medirSolapes(): string[] {
    const fuera: string[] = []
    const cajas = controles.map((el) => caja(el.getBoundingClientRect()))
    for (let i = 0; i < controles.length; i++) {
      for (let j = i + 1; j < controles.length; j++) {
        const [x, y] = [controles[i], controles[j]]
        if (x.contains(y) || y.contains(x)) continue
        if (flotanteDe(x) !== flotanteDe(y)) continue
        const par = comparables(x, cajas[i], y, cajas[j])
        if (!par) continue
        const [a, b] = par
        const ancho = Math.min(a.der, b.der) - Math.max(a.izq, b.izq)
        const alto = Math.min(a.aba, b.aba) - Math.max(a.arr, b.arr)
        if (ancho >= 2 && alto >= 2) {
          fuera.push(
            `${describir(x)} y ${describir(y)} se pisan ${redondo(ancho)}×${redondo(alto)} px`,
          )
        }
      }
    }
    return fuera
  }

  /** La caja del texto propio del elemento, sin el de sus hijos. */
  const cajaDelTexto = (el: Element): Caja | null => {
    let c: Caja | null = null
    for (const n of el.childNodes) {
      if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue
      const rango = document.createRange()
      rango.selectNodeContents(n)
      for (const r of rango.getClientRects()) {
        if (r.width === 0 || r.height === 0) continue
        c = c
          ? {
              izq: Math.min(c.izq, r.left),
              der: Math.max(c.der, r.right),
              arr: Math.min(c.arr, r.top),
              aba: Math.max(c.aba, r.bottom),
            }
          : caja(r)
      }
    }
    return c
  }

  /**
   * Texto que se corta: recortado por su propia caja o por un antepasado que
   * corta (no por uno que desplaza). Se admite la elipsis, de una línea o de
   * varias, si el texto entero está en un `title`.
   */
  function medirCortado(): string[] {
    const fuera: string[] = []
    const SIN_TEXTO = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION', 'TEXTAREA'])
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      if (SIN_TEXTO.has(el.tagName) || el.closest('svg')) continue
      if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
        continue
      if (!esVisible(el) || guardado(el) || !enJuego(el)) continue
      const texto = cajaDelTexto(el)
      if (!texto) continue
      const cs = estilo(el)
      const tolY = Math.max(2, parseFloat(cs.fontSize) * 0.25)
      const propios: Recorte[] = []
      const x = tipoDeEje(cs.overflowX)
      const y = tipoDeEje(cs.overflowY)
      if (x !== 'visible' || y !== 'visible') {
        const r = el.getBoundingClientRect()
        const izq = r.left + el.clientLeft
        const arr = r.top + el.clientTop
        propios.push({
          el,
          caja: { izq, arr, der: izq + el.clientWidth, aba: arr + el.clientHeight },
          x,
          y,
        })
      }
      // Lo que queda fuera de un contenedor que desplaza se alcanza
      // desplazándolo: a partir de él, en ese eje, lo que tiene que verse
      // entero es su caja, no el texto.
      const t = { ...texto }
      for (const rc of [...propios, ...cadenaDeRecortes(el).recortes]) {
        const csr = estilo(rc.el)
        const conTitulo = !!el.closest('[title]')
        const cortaX =
          rc.x === 'corta' && (t.izq < rc.caja.izq - TOLERANCIA || t.der > rc.caja.der + TOLERANCIA)
        const cortaY =
          rc.y === 'corta' && (t.arr < rc.caja.arr - tolY || t.aba > rc.caja.aba + tolY)
        if (rc.x === 'desplaza') {
          t.izq = Math.max(t.izq, rc.caja.izq)
          t.der = Math.min(t.der, rc.caja.der)
        }
        if (rc.y === 'desplaza') {
          t.arr = Math.max(t.arr, rc.caja.arr)
          t.aba = Math.min(t.aba, rc.caja.aba)
        }
        const elipsisX = csr.textOverflow === 'ellipsis' && conTitulo
        const elipsisY = csr.getPropertyValue('-webkit-line-clamp') !== 'none' && conTitulo
        if ((cortaX && !elipsisX) || (cortaY && !elipsisY)) {
          const lado = cortaX && !elipsisX ? 'de lado' : 'por abajo o por arriba'
          fuera.push(
            rc.el === el
              ? `${describir(el)} no cabe en su caja y se corta ${lado}`
              : `${describir(el)} se corta ${lado} en ${describir(rc.el)}`,
          )
          break
        }
      }
    }
    return fuera
  }

  /**
   * Controles a los que no se llega: recortados por un antepasado que corta,
   * antes del principio de uno que desplaza, o fijos y fuera de la ventana.
   */
  function medirInalcanzable(): string[] {
    const fuera: string[] = []
    for (const el of controles) {
      const r = caja(el.getBoundingClientRect())
      const { recortes, fijo } = cadenaDeRecortes(el)
      let problema: string | null = null
      // Como con el texto: pasado un contenedor que desplaza, lo que tiene que
      // caber en ese eje es su caja.
      const extension = { x: [r.izq, r.der], y: [r.arr, r.aba] }
      const desplazado = { x: false, y: false }
      for (const rc of recortes) {
        for (const eje of ['x', 'y'] as const) {
          const tipo = rc[eje]
          if (tipo === 'visible') continue
          const [ini, fin] = extension[eje]
          const [cIni, cFin] = eje === 'x' ? [rc.caja.izq, rc.caja.der] : [rc.caja.arr, rc.caja.aba]
          if (tipo === 'corta') {
            if (ini < cIni - TOLERANCIA || fin > cFin + TOLERANCIA) {
              problema = `queda recortado por ${describir(rc.el)}`
            }
          } else {
            if (!desplazado[eje] && ini < cIni - TOLERANCIA) {
              problema = `empieza antes del principio de ${describir(rc.el)}, y no se puede desplazar hasta él`
            }
            extension[eje] = [cIni, cFin]
            desplazado[eje] = true
          }
          if (problema) break
        }
        if (problema) break
      }
      const [xIni, xFin] = extension.x
      const [yIni, yFin] = extension.y
      if (
        !problema &&
        fijo &&
        (xIni < -TOLERANCIA ||
          yIni < -TOLERANCIA ||
          xFin > vw + TOLERANCIA ||
          yFin > vh + TOLERANCIA)
      ) {
        problema = 'es fijo y se sale de la ventana, y nada lo desplaza hasta ella'
      }
      if (!problema && !fijo && xIni < -TOLERANCIA) problema = 'empieza a la izquierda de la página'
      if (problema) fuera.push(`${describir(el)} ${problema}`)
    }
    return fuera
  }

  /** La zona que responde al dedo: la caja, agrandada por una capa `::before` absoluta. */
  const zonaPulsable = (el: Element): Caja => {
    const objetivo =
      el instanceof HTMLInputElement &&
      (el.type === 'checkbox' || el.type === 'radio') &&
      el.closest('label')
        ? (el.closest('label') as HTMLElement)
        : el
    const c = caja(objetivo.getBoundingClientRect())
    const capaAntes = getComputedStyle(objetivo, '::before')
    if (capaAntes.content === 'none' || capaAntes.position !== 'absolute') return c
    const v = (s: string) => (s === 'auto' || s === '' ? 0 : parseFloat(s) || 0)
    return {
      izq: Math.min(c.izq, c.izq + v(capaAntes.left)),
      der: Math.max(c.der, c.der - v(capaAntes.right)),
      arr: Math.min(c.arr, c.arr + v(capaAntes.top)),
      aba: Math.max(c.aba, c.aba - v(capaAntes.bottom)),
    }
  }

  /** En una frase: un enlace en línea entre texto, como admite WCAG 2.5.8. */
  const enUnaFrase = (el: Element) =>
    estilo(el).display === 'inline' &&
    !!el.parentElement &&
    [...el.parentElement.childNodes].some(
      (n) => n !== el && n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim(),
    )

  /**
   * WCAG 2.5.8: cada control mide 24×24, o el círculo de 24 px centrado en él
   * no toca otro control ni el círculo de otro control pequeño.
   */
  function medirTactil(): string[] {
    const fuera: string[] = []
    const activos = controles.filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true',
    )
    const zonas = activos.map(zonaPulsable)
    const pequeno = zonas.map(
      (z, i) =>
        (z.der - z.izq < MINIMO_TACTIL - 0.5 || z.aba - z.arr < MINIMO_TACTIL - 0.5) &&
        !enUnaFrase(activos[i]),
    )
    for (let i = 0; i < activos.length; i++) {
      if (!pequeno[i]) continue
      let choca: Element | null = null
      for (let j = 0; j < activos.length && !choca; j++) {
        if (i === j || activos[i].contains(activos[j]) || activos[j].contains(activos[i])) continue
        if (flotanteDe(activos[i]) !== flotanteDe(activos[j])) continue
        const par = comparables(activos[i], zonas[i], activos[j], zonas[j])
        if (!par) continue
        const [a, b] = par
        const cx = (a.izq + a.der) / 2
        const cy = (a.arr + a.aba) / 2
        if (pequeno[j]) {
          const ox = (b.izq + b.der) / 2
          const oy = (b.arr + b.aba) / 2
          if (Math.hypot(cx - ox, cy - oy) < MINIMO_TACTIL) choca = activos[j]
        } else {
          const dx = Math.max(b.izq - cx, 0, cx - b.der)
          const dy = Math.max(b.arr - cy, 0, cy - b.aba)
          if (Math.hypot(dx, dy) < MINIMO_TACTIL / 2) choca = activos[j]
        }
      }
      if (choca) {
        const z = zonas[i]
        fuera.push(
          `${describir(activos[i])} mide ${redondo(z.der - z.izq)}×${redondo(z.aba - z.arr)} px y su círculo de 24 px toca ${describir(choca)}`,
        )
      }
    }
    return fuera
  }

  /** En una pantalla de 1920 o 2560: la página mide 1440 px como mucho, centrada, con su título a la vista. */
  function medirAncho(): string[] {
    if (!pantallaGrande) return []
    const fuera: string[] = []
    const main = document.querySelector<HTMLElement>('main')
    const paginas = [...document.querySelectorAll<HTMLElement>('.pagina-del-panel')].filter(
      esVisible,
    )
    if (!main || paginas.length === 0) return ['no hay ninguna .pagina-del-panel a la vista']
    const m = main.getBoundingClientRect()
    const mIzq = m.left + main.clientLeft
    const mDer = mIzq + main.clientWidth
    for (const p of paginas) {
      const r = p.getBoundingClientRect()
      if (r.width > 1440 + TOLERANCIA) fuera.push(`la página mide ${redondo(r.width)} px`)
      const izq = r.left - mIzq
      const der = mDer - r.right
      if (Math.abs(izq - der) > 2) {
        fuera.push(
          `la página no está centrada: ${redondo(izq)} px a la izquierda y ${redondo(der)} a la derecha`,
        )
      }
      const h1 = p.querySelector('h1')
      if (!h1 || !esVisible(h1) || h1.getBoundingClientRect().top >= vh) {
        fuera.push('el título de la página no está a la vista')
      }
    }
    return fuera
  }

  return {
    lateral: medirLateral(),
    solapes: medirSolapes(),
    cortado: medirCortado(),
    inalcanzable: medirInalcanzable(),
    tactil: medirTactil(),
    ancho: medirAncho(),
  }
}
