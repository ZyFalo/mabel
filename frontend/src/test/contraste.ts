/**
 * El contraste de WCAG calculado sobre los tokens de `index.css`, para las
 * pruebas que lo necesitan.
 *
 * jsdom no resuelve variables CSS ni la cascada, así que axe nunca puede medir
 * contraste en una prueba de vitest. Aquí se calcula sobre los valores
 * declarados, que es de donde sale todo. Es el mismo método de
 * `tokens-de-color.test.ts`, sacado a un ayudante para las pruebas del panel.
 */
import cssFuente from '../index.css?raw'

/** Los tokens `--nombre: #hex;` de `index.css`, por su nombre. */
export function tokensDeColor(): Record<string, string> {
  const tokens: Record<string, string> = {}
  for (const m of cssFuente.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    if (!(m[1] in tokens)) tokens[m[1]] = m[2].toLowerCase()
  }
  return tokens
}

function aRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '')
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('')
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

/** La relación de contraste entre dos colores hexadecimales. */
export function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/**
 * El valor hexadecimal de `var(--token)`, o el propio valor si ya es un hex.
 * Lanza si no se puede resolver: una prueba de contraste que no sabe qué
 * color mide no debe pasar en verde.
 */
export function resolverColor(valor: string, tokens = tokensDeColor()): string {
  const v = valor.trim()
  if (v.startsWith('#')) return v.toLowerCase()
  const m = /^var\((--[\w-]+)\)$/.exec(v)
  if (m && tokens[m[1]]) return tokens[m[1]]
  if (v === 'white' || v === '#fff') return '#ffffff'
  throw new Error(`No sé resolver el color «${valor}» a partir de index.css`)
}
