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
 * Un tamaño fraccionario en línea, en cualquier parte de la expresión de
 * `fontSize` (`fontSize: 12.5`, `fontSize: '12.5px'`, `fontSize: mono ? 11.5 :
 * 12.5`), en una clase de Tailwind (`text-[12.5px]`) o en CSS (`font-size:
 * 12.5px`). La primera versión solo miraba justo detrás de `fontSize:` y se le
 * escapaban los de un ternario, como los dos de la ficha de usuario. Un factor
 * (`size * 0.42`) no es un tamaño, y `em`/`rem` tampoco cuentan.
 */
const EXPRESION_DE_FONTSIZE = /fontSize:([^,\n}]*)/g
const NUMERO_FRACCIONARIO = /(?<![*/]\s*)\b(\d+\.\d+)(?!\d)(?!\s*r?em)/g
const FRACCIONARIO_EN_CLASE_O_CSS = /text-\[(\d+\.\d+)px\]|font-size:\s*(\d+\.\d+)px/g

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
    const anotar = (valor: number, posicion: number) =>
      hallazgos.push({
        archivo: archivo.replace('../', 'src/'),
        linea: texto.slice(0, posicion).split('\n').length,
        valor,
      })
    for (const m of texto.matchAll(EXPRESION_DE_FONTSIZE)) {
      for (const n of m[1].matchAll(NUMERO_FRACCIONARIO)) {
        anotar(Number(n[1]), (m.index ?? 0) + (n.index ?? 0))
      }
    }
    for (const m of texto.matchAll(FRACCIONARIO_EN_CLASE_O_CSS)) {
      anotar(Number(m[1] ?? m[2]), m.index ?? 0)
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

  it('el detector ve un fraccionario en cualquier parte de la expresión, y no un factor', () => {
    const valores = (codigo: string) => buscar({ '../x.tsx': codigo }).map((h) => h.valor)
    expect(valores('fontSize: 12.5,')).toEqual([12.5])
    expect(valores("fontSize: '13.5px',")).toEqual([13.5])
    expect(valores('fontSize: mono ? 11.5 : 12.5,')).toEqual([11.5, 12.5])
    expect(valores('className="text-[10.5px]"')).toEqual([10.5])
    expect(valores('font-size: 12.5px;')).toEqual([12.5])
    expect(valores('fontSize: size * 0.42,')).toEqual([])
    expect(valores("fontSize: '0.875rem',")).toEqual([])
    expect(valores("fontSize: 'var(--text-xs)',")).toEqual([])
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
