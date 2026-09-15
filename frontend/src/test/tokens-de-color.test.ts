import { describe, it, expect } from 'vitest'
// `?raw` trae el archivo como texto. Se usa en vez de `node:fs` para no
// tener que meter los tipos de Node en el `tsconfig` de la aplicación:
// hacerlo pondría `process`, `Buffer` y compañía al alcance del código
// de navegador, donde no existen, y el compilador dejaría de avisar si
// alguien los usa por error.
import cssFuente from '../index.css?raw'

/**
 * El contraste del sistema de diseño, comprobado sobre los tokens.
 *
 * Se lee `index.css` en lugar de medir en el navegador porque jsdom no
 * resuelve variables CSS ni cascada: `axe-core` nunca puede evaluar
 * contraste en una prueba, siempre devuelve «incompleto». Aquí se
 * calcula la relación directamente sobre los valores declarados, que es
 * la fuente de la que sale todo lo demás.
 *
 * Nació de un defecto real: las horas de los mensajes usaban `--ink-400`
 * sobre papel y daban 3,65:1 donde WCAG AA pide 4,5:1. Lo curioso es que
 * el propio sistema ya lo decía —«--ink-400: solo placeholders», «texto
 * legible ≥ --ink-500»— y aun así el código lo usaba para información.
 * Una regla escrita en un documento no impide nada; una prueba sí.
 */

function leerTokens(): Record<string, string> {
  const css = cssFuente
  const tokens: Record<string, string> = {}
  for (const m of css.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    if (!(m[1] in tokens)) tokens[m[1]] = m[2].toLowerCase()
  }
  return tokens
}

function aRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}

/** Luminancia relativa, según la fórmula de WCAG 2.1. */
function luminancia(hex: string): number {
  const [r, g, b] = aRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const T = leerTokens()
/** Los dos fondos sobre los que se pinta texto en la aplicación. */
const FONDOS = [
  ['blanco', T['--white'] ?? '#ffffff'],
  ['papel (--ink-50)', T['--ink-50']],
] as const

describe('Contraste de los tokens', () => {
  it('la fórmula es correcta (casos conocidos)', () => {
    expect(contraste('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contraste('#ffffff', '#ffffff')).toBeCloseTo(1, 2)
  })

  describe.each(FONDOS)('sobre %s', (_n, fondo) => {
    it.each(['--ink-900', '--ink-800', '--ink-700', '--ink-600', '--ink-500'])(
      '%s sirve para texto normal (≥ 4.5:1)',
      (token) => {
        const c = contraste(T[token], fondo)
        expect(c, `${token} (${T[token]}) sobre ${fondo} da ${c.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
      },
    )
  })

  it('--ink-400 NO alcanza para texto, y por eso está reservado', () => {
    // No es un fallo: es la razón de que el sistema lo limite a
    // marcadores de posición y adorno. La prueba fija esa frontera para
    // que nadie lo use otra vez para una fecha, una hora o una etiqueta.
    const c = contraste(T['--ink-400'], T['--ink-50'])
    expect(c, `--ink-400 da ${c.toFixed(2)}:1 sobre papel`).toBeLessThan(4.5)
  })

  it('el rojo de marca sirve para texto sobre papel', () => {
    const c = contraste(T['--mabel-600'], T['--ink-50'])
    expect(c, `--mabel-600 da ${c.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
  })

  it('el blanco sobre el rojo de marca se lee (burbujas del estudiante)', () => {
    const c = contraste(T['--white'] ?? '#ffffff', T['--mabel-600'])
    expect(c, `blanco sobre --mabel-600 da ${c.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
  })

  it('el rojo de peligro se lee sobre su propio fondo claro (avisos de crisis)', () => {
    const c = contraste(T['--danger-700'], T['--danger-50'])
    expect(c, `--danger-700 sobre --danger-50 da ${c.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
  })
})
