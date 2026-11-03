import { describe, it, expect } from 'vitest'
import ts from 'typescript'

/**
 * El estudiante tiene conversaciones, no sesiones (P05 del lote de D1, aprobada
 * por el PO el 2026-10-17).
 *
 * El estudiante veía «Nueva sesión», «Buscar sesiones», «Sesión 07:44 p. m.» y,
 * a la vez, «Conversaciones», «Conversación finalizada» o «Eliminar
 * conversación»: la misma cosa con dos nombres, y uno de ellos suena a consulta
 * clínica, que Mabel dice no ser. Ningún texto que lea el estudiante llama
 * «sesión» a una conversación.
 *
 * «Sesión» sigue siendo correcta para la sesión de la cuenta: «Iniciar
 * sesión», «Cerrar sesión», «Sesión expirada», «se cerrarán todas tus
 * sesiones». Esas se quitan del texto antes de buscar. El panel no se mira: lo
 * lee el personal, y su vocabulario es otro asunto (D1-panel). Tampoco el
 * código: `session` sigue siendo el nombre del dato.
 *
 * Qué mira: el texto de JSX, los literales y las plantillas del código del
 * estudiante, leídos con el compilador de TypeScript (como
 * `ortografia-de-los-textos.test.ts`): un comentario no es un texto. Un trozo
 * sin espacios ni tildes («titulo-fin-sesion») es un identificador, no un texto.
 */

/** La sesión de la cuenta, que sí se llama así. */
const DE_LA_CUENTA = [
  /iniciar sesión/gi,
  /inicia sesión/gi,
  /inicio de sesión/gi,
  /cerrar sesión/gi,
  /sesión expirada/gi,
  /tu sesión ha expirado/gi,
  /tu sesión sigue abierta/gi,
  /se cerrarán todas tus sesiones/gi,
]

/**
 * (archivo relativo a `src/`, comienzo del texto, motivo). Lo que el estudiante
 * no lee, o lee con otro sentido. La prueba falla si una deja de hacer falta.
 */
const EXCEPCIONES: ReadonlyArray<readonly [string, string, string]> = [
  [
    'components/chat/LlmStatusChip.tsx',
    'Sesión activa.',
    'el nombre accesible del chip en el Resumen del panel (`pages/admin/Dashboard.tsx`), que lo lee el personal; el estudiante recibe la variante sin «sesión» (`paraElEstudiante`)',
  ],
]

const FUENTES = import.meta.glob(
  [
    '../**/*.{ts,tsx}',
    '!../**/__pruebas__/**',
    '!../**/*.{test,spec}.{ts,tsx}',
    '!../**/*.d.ts',
    '!../test/**',
    '!../pages/admin/**',
    '!../components/admin/**',
    '!../api/admin/**',
    '!../stores/adminStore.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

const SESION = /\bsesi[oó]n(es)?\b/i
const IDENTIFICADOR = /^[\w-]+$/

interface Texto {
  linea: number
  texto: string
}

function textosDe(nombre: string, fuente: string): Texto[] {
  const tipo = nombre.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const archivo = ts.createSourceFile(nombre, fuente, ts.ScriptTarget.Latest, true, tipo)
  const salida: Texto[] = []
  const linea = (n: ts.Node) => archivo.getLineAndCharacterOfPosition(n.getStart(archivo)).line + 1
  const visitar = (nodo: ts.Node): void => {
    if (ts.isImportDeclaration(nodo) || ts.isExportDeclaration(nodo) || ts.isLiteralTypeNode(nodo))
      return
    if (ts.isJsxText(nodo)) {
      const texto = nodo.text.replace(/\s+/g, ' ').trim()
      if (texto) salida.push({ linea: linea(nodo), texto })
      return
    }
    if (ts.isTemplateExpression(nodo)) {
      salida.push({
        linea: linea(nodo),
        texto: [nodo.head.text, ...nodo.templateSpans.map((s) => '◊' + s.literal.text)].join(''),
      })
      nodo.templateSpans.forEach((s) => visitar(s.expression))
      return
    }
    if (ts.isStringLiteral(nodo) || ts.isNoSubstitutionTemplateLiteral(nodo)) {
      salida.push({ linea: linea(nodo), texto: nodo.text })
      return
    }
    ts.forEachChild(nodo, visitar)
  }
  visitar(archivo)
  return salida
}

/** Lo que queda de «sesión» en un texto, quitada la sesión de la cuenta. */
function llamaSesionAUnaConversacion(texto: string): boolean {
  if (IDENTIFICADOR.test(texto)) return false
  const resto = DE_LA_CUENTA.reduce((t, re) => t.replace(re, ''), texto)
  return SESION.test(resto)
}

describe('El detector funciona', () => {
  it.each([
    'Nueva sesión',
    'Buscar sesiones',
    'Sesión ◊',
    '¿Finalizar sesión?',
    'Resumen de la sesión',
    'Esta sesión se cerró sin mensajes intercambiados.',
    'Cerrar sesión y borrar la sesión de hoy',
  ])('marca «%s»', (texto) => {
    expect(llamaSesionAUnaConversacion(texto)).toBe(true)
  })

  it.each([
    'Iniciar sesión',
    '¿Cerrar sesión?',
    'Volver al inicio de sesión',
    'Tu sesión ha expirado. Por favor, inicia sesión nuevamente.',
    'Sesión expirada',
    'titulo-fin-sesion',
    'Nueva conversación',
  ])('deja pasar «%s»', (texto) => {
    expect(llamaSesionAUnaConversacion(texto)).toBe(false)
  })
})

describe('P05 · Lo que lee el estudiante dice «conversación»', () => {
  it('lee cientos de archivos del estudiante, y ninguno del panel', () => {
    const rutas = Object.keys(FUENTES)
    expect(rutas.length).toBeGreaterThan(100)
    expect(rutas.some((r) => r.includes('/admin/'))).toBe(false)
    expect(rutas).toContain('../components/layout/StudentSidebarV3.tsx')
  })

  it('ningún texto llama «sesión» a una conversación', () => {
    const usadas = new Set<string>()
    const faltas: string[] = []
    for (const [ruta, fuente] of Object.entries(FUENTES)) {
      const archivo = ruta.replace(/^\.\.\//, '')
      for (const { linea, texto } of textosDe(archivo, fuente)) {
        if (!llamaSesionAUnaConversacion(texto)) continue
        const excepcion = EXCEPCIONES.find(
          ([a, comienzo]) => a === archivo && texto.startsWith(comienzo),
        )
        if (excepcion) {
          usadas.add(`${excepcion[0]}|${excepcion[1]}`)
          continue
        }
        faltas.push(`${archivo}:${linea}  «${texto.slice(0, 90)}»`)
      }
    }
    expect(faltas, `\n${faltas.join('\n')}\n`).toEqual([])
    const sobran = EXCEPCIONES.filter(([a, c]) => !usadas.has(`${a}|${c}`)).map(
      ([a, c]) => `${a}: ${c}`,
    )
    expect(sobran, 'excepciones que ya no hacen falta').toEqual([])
  })
})
