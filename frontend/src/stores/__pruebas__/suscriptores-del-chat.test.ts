import { describe, it, expect } from 'vitest'

/**
 * Ningún componente se suscribe al almacén del chat entero (E-5, cambio
 * `rendimiento`).
 *
 * Qué protege. Cada token de la respuesta escribe `streamingText` en
 * `chatStore`. Un componente que llama a `useChatStore()` sin selector se
 * repinta con cualquier cambio del almacén, aunque no pinte nada de la
 * respuesta: la barra lateral, montada durante toda la conversación, se
 * repintaba 300 veces por cada 300 tokens. Quien necesita varios campos usa
 * `useShallow`, y quien necesita uno, un selector.
 *
 * Se lee el código con `import.meta.glob` y `?raw`, sin comentarios (varias
 * cabeceras cuentan la historia de lo que se retiró, con sus nombres), y se
 * nombra el archivo y la línea de cada suscripción entera. El almacén de
 * autenticación, el de preferencias y el de avisos no se vigilan: no cambian
 * con cada token (decisión 6 del cambio).
 */

const CODIGO = import.meta.glob(
  [
    '../../**/*.{ts,tsx}',
    '!../../**/__pruebas__/**',
    '!../../**/*.test.{ts,tsx}',
    '!../../test/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** El código sin comentarios de bloque, de línea ni de JSX, conservando las líneas. */
function sinComentarios(codigo: string): string {
  const vaciar = (m: string) => m.replace(/[^\n]/g, ' ')
  return codigo
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, vaciar)
    .replace(/\/\*[\s\S]*?\*\//g, vaciar)
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, antes) => antes + vaciar(m.slice(antes.length)))
}

/**
 * Una suscripción al almacén entero: la llamada sin argumentos, con un selector
 * que devuelve el estado tal cual (`(s) => s`), con ese mismo selector o una copia
 * (`({ ...s })`) dentro de `useShallow`, o con un selector en una variable, que no
 * se puede leer aquí.
 */
const SUSCRIPCION_ENTERA = new RegExp(
  String.raw`\buseChatStore\s*(?:<[^>()]*>)?\(\s*(?:` +
    String.raw`\)` +
    String.raw`|\(?\s*(\w+)\s*\)?\s*=>\s*\1\s*\)` +
    String.raw`|useShallow\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*(?:\2\s*\)|\(\s*\{\s*\.\.\.\2\b)` +
    String.raw`|(?!useShallow\b)[A-Za-z_$][\w$]*\s*\)` +
    String.raw`)`,
  'g',
)

function suscripcionesEnteras(codigo: string): number[] {
  const limpio = sinComentarios(codigo)
  const lineas: number[] = []
  for (const m of limpio.matchAll(SUSCRIPCION_ENTERA)) {
    lineas.push(limpio.slice(0, m.index).split('\n').length)
  }
  return lineas
}

describe('Los suscriptores del almacén del chat', () => {
  it('recorre de verdad el código de la aplicación', () => {
    // Una prueba que no lee ningún archivo pasa en verde sin mirar nada.
    expect(Object.keys(CODIGO).length).toBeGreaterThan(100)
    const usuarios = Object.entries(CODIGO).filter(([, c]) => /\buseChatStore\b/.test(c))
    expect(usuarios.length, 'el recorrido no encontró a los que usan el almacén').toBeGreaterThan(5)
  })

  it('reconoce una suscripción entera cuando la ve', () => {
    // El control del detector: un patrón que no encuentra nada también deja
    // la prueba siguiente en verde.
    expect(suscripcionesEnteras('const { a, b } = useChatStore()')).toEqual([1])
    expect(suscripcionesEnteras('const todo = useChatStore((s) => s)')).toEqual([1])
    expect(suscripcionesEnteras('const todo = useChatStore((estado) => estado)')).toEqual([1])
    expect(suscripcionesEnteras('const {\n  a,\n} = useChatStore<ChatState>(\n)')).toEqual([3])
    expect(suscripcionesEnteras('const t = useChatStore(useShallow((s) => s))')).toEqual([1])
    expect(suscripcionesEnteras('const t = useChatStore(useShallow((s) => ({ ...s })))')).toEqual([
      1,
    ])
    expect(suscripcionesEnteras('const t = useChatStore(seleccionarTodo)')).toEqual([1])
    // Y lo que no lo es.
    expect(suscripcionesEnteras('const a = useChatStore((s) => s.sessions)')).toEqual([])
    expect(suscripcionesEnteras('const t = useChatStore(useShallow((s) => ({ a: s.a })))')).toEqual(
      [],
    )
    expect(suscripcionesEnteras('const m = useChatStore.getState().messages')).toEqual([])
    expect(suscripcionesEnteras('// const { a } = useChatStore()')).toEqual([])
    expect(suscripcionesEnteras('/* useChatStore() */ const x = 1')).toEqual([])
  })

  it('ningún componente se suscribe al almacén entero', () => {
    const enteras: string[] = []
    for (const [ruta, codigo] of Object.entries(CODIGO)) {
      for (const linea of suscripcionesEnteras(codigo)) {
        enteras.push(`${ruta.replace('../../', 'src/')}:${linea}`)
      }
    }
    expect(
      enteras,
      'Estos archivos llaman a `useChatStore()` sin selector y se repintan con cada token de la ' +
        'respuesta. Usa un selector por campo, o `useShallow` si necesitas varios',
    ).toEqual([])
  })
})
