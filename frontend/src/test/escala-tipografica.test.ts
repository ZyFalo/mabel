import { describe, it, expect } from 'vitest'

/**
 * Ningún tamaño de letra fraccionario (CON2-04; ⑬ absorbido por
 * `repaso-del-panel`, 2026-10-17).
 *
 * `CLAUDE.md` lo pide desde hace semanas —«no ad-hoc fractional sizes (14.5,
 * 12.5…)»— y el 2026-10-17 había 203 en el frontend: 123 en el panel y 80 en
 * el resto. Una regla escrita en un documento no impide nada; una prueba sí.
 *
 * - El panel queda en cero: se convirtieron al token más cercano y, en
 *   empate, al mayor (10,5 y 11,5 → `--text-xs`; 12,5 → `--text-sm`; 13,5 →
 *   `--text-base`; 14,5 → `--text-md`). Cualquier fraccionario nuevo cae aquí
 *   con el archivo, la línea y el token que le toca.
 * - El resto del frontend es del lado del estudiante, que tiene su propio
 *   cambio: aquí solo se impide que crezca. El techo baja cuando alguien
 *   convierte los suyos; nunca sube.
 *
 * Se recorre el código con `import.meta.glob` y `?raw`, como
 * `tokens-de-color.test.ts`: sin `node:fs`, para no meter los tipos de Node en
 * el código de navegador.
 */

const DEL_PANEL = import.meta.glob(
  [
    '../pages/admin/**/*.{ts,tsx}',
    '../components/admin/**/*.{ts,tsx,css}',
    '!../**/__pruebas__/**',
    '!../**/*.test.{ts,tsx}',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

const DEL_RESTO = import.meta.glob(
  [
    '../**/*.{ts,tsx,js,jsx,css}',
    '!../pages/admin/**',
    '!../components/admin/**',
    '!../**/__pruebas__/**',
    '!../**/*.test.{ts,tsx}',
    '!../test/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** Los fraccionarios que había fuera del panel el 2026-10-17. Solo puede bajar. */
const TECHO_FUERA_DEL_PANEL = 80

/**
 * Un tamaño fraccionario en línea (`fontSize: 12.5`, `fontSize: '12.5px'`), en
 * una clase de Tailwind (`text-[12.5px]`) o en CSS (`font-size: 12.5px`).
 */
const FRACCIONARIO =
  /fontSize:\s*'?(\d+\.\d+)(?:px)?'?|text-\[(\d+\.\d+)px\]|font-size:\s*(\d+\.\d+)px/g

const TOKENS = [
  ['--text-xs', 11],
  ['--text-sm', 13],
  ['--text-base', 14],
  ['--text-md', 15],
  ['--text-lg', 16],
  ['--text-xl', 18],
] as const

/** El token más cercano y, en empate, el mayor. */
function tokenPropuesto(px: number): string {
  let mejor: (typeof TOKENS)[number] = TOKENS[0]
  for (const token of TOKENS) {
    const distancia = Math.abs(token[1] - px)
    const mejorDistancia = Math.abs(mejor[1] - px)
    if (distancia < mejorDistancia || (distancia === mejorDistancia && token[1] > mejor[1])) {
      mejor = token
    }
  }
  return mejor[0]
}

interface Hallazgo {
  archivo: string
  linea: number
  valor: number
}

function buscar(fuentes: Record<string, string>): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  for (const [archivo, texto] of Object.entries(fuentes)) {
    for (const m of texto.matchAll(FRACCIONARIO)) {
      const valor = Number(m[1] ?? m[2] ?? m[3])
      const linea = texto.slice(0, m.index).split('\n').length
      hallazgos.push({ archivo: archivo.replace('../', 'src/'), linea, valor })
    }
  }
  return hallazgos
}

describe('Escala tipográfica', () => {
  it('la propuesta sigue la regla: el token más cercano y, en empate, el mayor', () => {
    expect(tokenPropuesto(10.5)).toBe('--text-xs')
    expect(tokenPropuesto(11.5)).toBe('--text-xs')
    expect(tokenPropuesto(12.5)).toBe('--text-sm')
    expect(tokenPropuesto(13.5)).toBe('--text-base')
    expect(tokenPropuesto(14.5)).toBe('--text-md')
  })

  it('recorre de verdad el código del panel', () => {
    // Una prueba que no lee ningún archivo pasa en verde sin mirar nada.
    expect(Object.keys(DEL_PANEL).length).toBeGreaterThan(30)
    expect(Object.keys(DEL_PANEL).some((a) => a.endsWith('Dashboard.tsx'))).toBe(true)
    expect(Object.keys(DEL_PANEL).some((a) => a.endsWith('panel.css'))).toBe(true)
  })

  it('ningún tamaño de letra fraccionario en el panel', () => {
    const hallazgos = buscar(DEL_PANEL)
    expect(
      hallazgos.map(
        (h) => `${h.archivo}:${h.linea} — ${h.valor} px; usa var(${tokenPropuesto(h.valor)})`,
      ),
    ).toEqual([])
  })

  it('en el resto del frontend no aparecen nuevos', () => {
    const hallazgos = buscar(DEL_RESTO)
    expect(
      hallazgos.length,
      `hay ${hallazgos.length} tamaños fraccionarios fuera del panel y el techo es ` +
        `${TECHO_FUERA_DEL_PANEL}. Si convertiste alguno, baja el techo; si añadiste uno, ` +
        `usa el token más cercano: ${hallazgos
          .slice(-3)
          .map((h) => `${h.archivo}:${h.linea} → var(${tokenPropuesto(h.valor)})`)
          .join(', ')}`,
    ).toBeLessThanOrEqual(TECHO_FUERA_DEL_PANEL)
  })
})
