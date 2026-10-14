import { describe, it, expect } from 'vitest'
import ts from 'typescript'
import datos from './ortografia-palabras.json'

/**
 * Trinquete de ortografía: ningún texto que lea una persona sale sin tilde, sin eñe o sin «¿» y «¡».
 *
 * Es el gemelo de `backend/tests/test_ortografia_de_los_textos.py` y lee el mismo diccionario
 * (`ortografia-palabras.json`), para que el servidor y la pantalla digan lo mismo. Nació del hallazgo C-2 /
 * CON3-01 de las auditorías: «Sesion no encontrada», «Credenciales invalidas», el botón «Guardar lineas» del
 * editor de líneas SOS… textos que el estudiante o el personal leían tal cual, y que cada cambio nuevo repetía
 * —se escribía el texto propio con tildes y se dejaba sin tocar el de al lado—. Una regla en un documento no lo
 * impide; una prueba sí.
 *
 * Qué mira: el texto de JSX, los literales de cadena y las plantillas de todo `src/` (con un hueco por cada
 * `${…}`), leídos con el compilador de TypeScript, no con expresiones regulares: un comentario no es un texto, y
 * un nombre de clase tampoco. Las FRASES —dos palabras o más—, no los identificadores: `session`, `version` o
 * `decision` son también inglés y aparecen como claves, ids y nombres. Una palabra suelta solo se mira cuando se
 * sabe que la lee alguien: el texto de JSX, o el valor de `label`, `title`, `placeholder`, `aria-label`,
 * `message`… Un trozo con `_`, `/`, `-` o `.` por dentro («tarjeta-metrica», «/admin/users», «re-aceptar») no
 * es una palabra.
 *
 * Qué cuenta como falta:
 *   1. una palabra de `siempre_mal`: ninguna lectura válida sin tilde («contrasena», «sesion», «mas»);
 *   2. una de `solo_en_espanol` en un texto en español: la forma sin tilde existe en inglés («menu»);
 *   3. una palabra en singular que acabe en «-cion» o «-xion» (lleva tilde siempre), o en «-sion» dentro de un
 *      texto en español (en inglés «version» o «decision» son correctas). El plural no lleva tilde
 *      («sesiones») y por eso no acaba en «-sion»;
 *   4. una de `contextuales` junto a las palabras que la delatan: «ya esta», «el limite», «limite del». La
 *      misma forma es una palabra válida en otro sitio («esta cuenta», «que se limite»), y ahí no se marca;
 *   5. un interrogativo sin tilde tras «¿» o «¡» («¿Como estas?», «¡Que bueno!»);
 *   6. una frase que acaba en «?» sin «¿», o en «!» sin «¡». Solo si empieza por mayúscula o cifra: lo que
 *      empieza en minúscula es el resto de una frase partida por una expresión.
 *
 * Un «texto en español» es el que lleva alguna de las `palabras_espanolas` (artículos, preposiciones…) o alguna
 * letra que solo existe en español (á é í ó ú ñ ¿ ¡).
 *
 * Qué NO mira: las pruebas y `src/test/`, y las `EXCEPCIONES` de abajo, cada una con su motivo. La prueba falla
 * si una excepción deja de hacer falta, para que la lista no engorde sola.
 *
 * El límite, dicho claro: el diccionario es una lista cerrada. Atrapa los errores que ya se vieron y los de las
 * palabras más corrientes, más todo «-ción» y «-sión»; no atrapa una palabra que no esté en él (una «-ía» rara, un
 * verbo en futuro, un «tu» por «tú»). Y al revés, «ya esta» y «no esta» se marcan siempre, aunque alguna vez sea el
 * demostrativo: ahí se añade una excepción. Cuando aparezca una palabra que falta, se añade al JSON y los dos
 * lados la aprenden a la vez.
 */

interface ReglaContextual {
  palabra: string
  correcta: string
  anterior?: string[] | 'determinantes'
  siguiente?: string[]
}

const SIEMPRE_MAL: Record<string, string> = datos.siempre_mal
const SOLO_EN_ESPANOL: Record<string, string> = datos.solo_en_espanol
const CONTEXTUALES = datos.contextuales as ReglaContextual[]
const INTERROGATIVOS: Record<string, string> = datos.interrogativos
const PREPOSICIONES = new Set<string>(datos.preposiciones)
const DETERMINANTES = new Set<string>(datos.determinantes)
const PALABRAS_ESPANOLAS = new Set<string>(datos.palabras_espanolas)

/** (archivo relativo a `src/`, comienzo del texto, motivo). Solo lo que NO es un texto de pantalla. */
const EXCEPCIONES: ReadonlyArray<readonly [string, string, string]> = []

/** Las claves y los atributos cuyo valor lee alguien aunque sea una sola palabra. */
const CLAVES_DE_TEXTO = new Set([
  'label',
  'title',
  'titulo',
  'text',
  'texto',
  'message',
  'mensaje',
  'description',
  'descripcion',
  'hint',
  'desc',
  'placeholder',
  'alt',
  'ariaLabel',
  'aria-label',
  'heading',
  'subtitle',
  'tooltip',
  'detail',
  'aviso',
  'caption',
])

const PURA = /^[A-Za-zÁÉÍÓÚÜáéíóúüÑñ]+$/
// Lo que rodea a una palabra sin ser parte de ella. Por la izquierda NO se quitan «.», «-», «#» ni «/»: con
// ellos es un selector de CSS o una ruta, no una palabra.
const BORDE_IZQUIERDO = '"\'«»“”‘’([{*~`|¿¡'
const BORDE_DERECHO = '"\'«»“”‘’)]}?!.,;:…*~`|'
const SOLO_EN_ESPANOL_RE = /[áéíóúñÁÉÍÓÚÑ¿¡]/
const HUECO = '◊'

function recortar(trozo: string, izquierda: string, derecha: string): string {
  let a = 0
  let b = trozo.length
  while (a < b && izquierda.includes(trozo[a])) a++
  while (b > a && derecha.includes(trozo[b - 1])) b--
  return trozo.slice(a, b)
}

/** Cada trozo entre espacios: la palabra, si es solo letras, o `null` si es otra cosa (id, ruta, HTML). */
function trozosDe(texto: string): Array<string | null> {
  return texto
    .split(/\s+/)
    .filter(Boolean)
    .map((trozo) => {
      const limpio = recortar(trozo, BORDE_IZQUIERDO, BORDE_DERECHO)
      return limpio && PURA.test(limpio) ? limpio : null
    })
}

function interrogativosSinTilde(texto: string): string[] {
  const crudos = texto.split(/\s+/).filter(Boolean)
  const faltas: string[] = []
  crudos.forEach((crudo, i) => {
    if (!/^["'«»“”‘’([{*~`|]*[¿¡]/.test(crudo)) return
    // La palabra que abre la pregunta o la exclamación, y la siguiente si la primera es una preposición.
    const siguientes = trozosDe(crudos.slice(i, i + 3).join(' '))
    for (let j = 0; j < siguientes.length; j++) {
      const palabra = siguientes[j]
      if (!palabra) break
      const minuscula = palabra.toLowerCase()
      if (minuscula in INTERROGATIVOS) {
        faltas.push(`«${palabra}» → «${INTERROGATIVOS[minuscula]}»`)
        break
      }
      if (j === 0 && PREPOSICIONES.has(minuscula)) continue
      break
    }
  })
  return faltas
}

function reglaContextual(
  regla: ReglaContextual,
  anterior: string | null,
  siguiente: string | null,
): boolean {
  const previas = regla.anterior === 'determinantes' ? DETERMINANTES : new Set(regla.anterior ?? [])
  const siguientes = new Set(regla.siguiente ?? [])
  return Boolean(
    (anterior && previas.has(anterior.toLowerCase())) ||
    (siguiente && siguientes.has(siguiente.toLowerCase())),
  )
}

/** Las faltas de ortografía de un texto, cada una como «palabra → correcta». Vacía si está bien. */
export function problemas(texto: string, visible = false): string[] {
  const trozos = trozosDe(texto)
  const palabras = trozos.filter((t): t is string => t !== null).map((t) => t.toLowerCase())
  if (!visible && palabras.length < 2) return []
  const enEspanol =
    palabras.some((p) => PALABRAS_ESPANOLAS.has(p)) || SOLO_EN_ESPANOL_RE.test(texto)
  const contextuales = new Map(CONTEXTUALES.map((r) => [r.palabra, r]))
  const faltas: string[] = []
  trozos.forEach((trozo, i) => {
    if (!trozo) return
    const minuscula = trozo.toLowerCase()
    const anterior = i > 0 ? trozos[i - 1] : null
    const siguiente = i + 1 < trozos.length ? trozos[i + 1] : null
    const regla = contextuales.get(minuscula)
    if (minuscula in SIEMPRE_MAL) {
      faltas.push(`«${trozo}» → «${SIEMPRE_MAL[minuscula]}»`)
    } else if (enEspanol && minuscula in SOLO_EN_ESPANOL) {
      faltas.push(`«${trozo}» → «${SOLO_EN_ESPANOL[minuscula]}»`)
    } else if (
      minuscula.length >= 5 &&
      (/(cion|xion)$/.test(minuscula) || (enEspanol && minuscula.endsWith('sion')))
    ) {
      faltas.push(`«${trozo}» → falta la tilde de «-ción», «-xión» o «-sión»`)
    } else if (regla && reglaContextual(regla, anterior, siguiente)) {
      faltas.push(`«${trozo}» → «${regla.correcta}» (por las palabras de al lado)`)
    }
  })
  faltas.push(...interrogativosSinTilde(texto))
  if (enEspanol && palabras.length >= 2) {
    const inicio = texto.trimStart().charAt(0)
    if (inicio !== inicio.toLowerCase() || /\d/.test(inicio)) {
      const cierre = texto.trimEnd().replace(/["'»”)\]*_`]+$/, '')
      if (cierre.endsWith('?') && !texto.includes('¿')) faltas.push('pregunta sin «¿» de apertura')
      if (cierre.endsWith('!') && !texto.includes('¡'))
        faltas.push('exclamación sin «¡» de apertura')
    }
  }
  return faltas
}

function sinTilde(palabra: string): string {
  return palabra.normalize('NFD').replace(/\p{M}/gu, '')
}

// ---------------------------------------------------------------------------------------------------------
// Qué texto hay en el código
// ---------------------------------------------------------------------------------------------------------

interface Texto {
  linea: number
  texto: string
  visible: boolean
}

/** El nombre de la clave o del atributo a cuyo valor pertenece este nodo, subiendo por ternarios y paréntesis. */
function claveDelValor(nodo: ts.Node): string | null {
  let actual: ts.Node = nodo
  let padre = actual.parent
  while (
    padre &&
    (ts.isParenthesizedExpression(padre) ||
      ts.isConditionalExpression(padre) ||
      ts.isAsExpression(padre) ||
      ts.isJsxExpression(padre) ||
      (ts.isBinaryExpression(padre) &&
        [
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken,
          ts.SyntaxKind.AmpersandAmpersandToken,
        ].includes(padre.operatorToken.kind)))
  ) {
    if (ts.isConditionalExpression(padre) && padre.condition === actual) return null
    actual = padre
    padre = actual.parent
  }
  if (!padre) return null
  if (ts.isJsxAttribute(padre)) return padre.name.getText()
  if (ts.isPropertyAssignment(padre) && padre.initializer === actual) {
    const nombre = padre.name
    return ts.isIdentifier(nombre) || ts.isStringLiteral(nombre) ? nombre.text : null
  }
  return null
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
      if (texto) salida.push({ linea: linea(nodo), texto, visible: true })
      return
    }
    if (ts.isTemplateExpression(nodo)) {
      const partes = [nodo.head.text, ...nodo.templateSpans.map((s) => HUECO + s.literal.text)]
      const clave = claveDelValor(nodo)
      salida.push({
        linea: linea(nodo),
        texto: partes.join(''),
        visible: clave !== null && CLAVES_DE_TEXTO.has(clave),
      })
      // Las expresiones de dentro pueden llevar más texto.
      nodo.templateSpans.forEach((s) => visitar(s.expression))
      return
    }
    if (ts.isStringLiteral(nodo) || ts.isNoSubstitutionTemplateLiteral(nodo)) {
      const padre = nodo.parent
      const esClave =
        (ts.isPropertyAssignment(padre) && padre.name === nodo) ||
        (ts.isElementAccessExpression(padre) && padre.argumentExpression === nodo) ||
        ts.isCaseClause(padre)
      if (!esClave) {
        const clave = claveDelValor(nodo)
        salida.push({
          linea: linea(nodo),
          texto: nodo.text,
          visible: clave !== null && CLAVES_DE_TEXTO.has(clave),
        })
      }
      return
    }
    ts.forEachChild(nodo, visitar)
  }
  visitar(archivo)
  return salida
}

// El código del estudiante y del panel, como texto. `?raw` por lo mismo que en `tokens-de-color.test.ts`: sin
// meter los tipos de Node en el `tsconfig` de la aplicación.
const FUENTES = import.meta.glob(
  [
    '../**/*.{ts,tsx}',
    '!../**/__pruebas__/**',
    '!../**/*.{test,spec}.{ts,tsx}',
    '!../**/*.d.ts',
    '!../test/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

function relativa(ruta: string): string {
  return ruta.replace(/^\.\.\//, '')
}

function esExcepcion(archivo: string, texto: string): boolean {
  return EXCEPCIONES.some(([a, comienzo]) => a === archivo && texto.startsWith(comienzo))
}

describe('El detector de ortografía funciona', () => {
  const MAL = [
    'Sesion no encontrada',
    'Token invalido',
    'Credenciales invalidas',
    'Guardar lineas',
    'La contrasena debe tener al menos 1 mayuscula',
    'Si el email esta registrado, recibiras instrucciones',
    'Mabel necesita una pausa breve (limite del proveedor alcanzado).',
    'Revisa tu conexion o avisa al administrador',
    'No hay version de consentimiento activa',
    'El bloqueo de estudio esta activo. ¿Confirmas override?',
    'Hay un error en el menu de la pagina',
    'Cual es tu numero de telefono',
    'Cambiar el tamano de la fuente',
    'Aun no tienes conversaciones',
    'La lista no puede estar vacia',
    'Quieres cambiar tu calificacion?',
    'Gracias por escribirnos!',
    '¿Como estas hoy?',
    'Hola. ¿De donde vienes?',
    '¡Que bueno verte!',
    'Error al leer la version del archivo', // «la» dice que es español; en inglés no se marcaría
  ]
  it.each(MAL)('marca lo que está mal: %s', (texto) => {
    expect(problemas(texto), `no vio la falta en: ${texto}`).not.toEqual([])
  })

  const BIEN = [
    'Sesión no encontrada',
    'Token inválido',
    'Guardar líneas',
    'La contraseña debe tener al menos 1 mayúscula',
    'Si el email está registrado, recibirás instrucciones',
    'Tienes 3 sesiones abiertas y 2 conversaciones guardadas', // el plural no lleva tilde
    '¿Cómo fue esta conversación?',
    '¡Gracias! ¿Quieres cambiar tu calificación?',
    'Hola, {name}. ¿Cómo estás?',
    '¿De dónde viene lo que sientes?',
    '¿Quieres que te cuente más?', // «que» no abre la pregunta: sigue a «Quieres»
    'Que se limite a lo que dijo el estudiante', // «limite» sin determinante delante es un verbo
    'Mabel valida lo que sientes y no lo juzga', // «valida» es un verbo
    'Esta cuenta ya no existe', // «esta» demostrativo
    'Cambio de contraseña', // «cambio» es un sustantivo válido
    'session_id version decision', // identificadores: no son frases
    'tarjeta-metrica text-left w-full',
    'GET /admin/users?user=abc&version=2 de la sesión',
    'Sin límite de caracteres',
    'Aún así sigue funcionando',
  ]
  it.each(BIEN)('deja pasar lo correcto: %s', (texto) => {
    expect(problemas(texto), `vio una falta que no hay en: ${texto}`).toEqual([])
  })

  it('el inglés no cuenta', () => {
    for (const texto of [
      'LLM health check failed for provider',
      'session version decision',
      'invalid session version for user',
      'Value error, field required',
    ]) {
      expect(problemas(texto), texto).toEqual([])
    }
  })

  it('una palabra suelta solo se mira si la lee alguien', () => {
    expect(problemas('Titulo')).toEqual([]) // podría ser un nombre, una clave
    expect(problemas('Titulo', true)).not.toEqual([]) // texto de JSX o `label`: lo lee la persona
  })

  it('lee el código de verdad: ve el JSX, los atributos, las plantillas y el valor de `label`, no los comentarios', () => {
    const fuente = [
      '// Sesion no encontrada, en un comentario',
      '/** Credenciales invalidas, en un docstring */',
      'const nombre = "session"',
      'const clave = { value: "Academico", label: "Pequena" }',
      'const aviso = `No se pudo guardar la linea ${n}`',
      'export function X() {',
      '  return <button aria-label="Menu de usuario" className="session-header-menu">Titulo</button>',
      '}',
    ].join('\n')
    const vistos = textosDe('x.tsx', fuente).flatMap((t) => problemas(t.texto, t.visible))
    expect(vistos.sort()).toEqual(
      [
        '«Menu» → «menú»',
        '«Pequena» → «pequeña»',
        '«Titulo» → «título»',
        '«linea» → «línea»',
      ].sort(),
    )
  })

  it('el diccionario es coherente: cada clave es la forma sin tilde de su valor', () => {
    for (const seccion of [SIEMPRE_MAL, SOLO_EN_ESPANOL, INTERROGATIVOS]) {
      for (const [clave, correcta] of Object.entries(seccion)) {
        expect(clave, clave).toBe(clave.toLowerCase())
        expect(sinTilde(clave), clave).toBe(clave)
        expect(sinTilde(correcta), `${clave} ↔ ${correcta}`).toBe(clave)
        expect(correcta, clave).not.toBe(clave)
      }
    }
    for (const regla of CONTEXTUALES) {
      expect(sinTilde(regla.correcta), regla.palabra).toBe(regla.palabra)
      expect(regla.correcta, regla.palabra).not.toBe(regla.palabra)
      expect(
        regla.anterior || regla.siguiente,
        `${regla.palabra}: sin vecina que la delate`,
      ).toBeTruthy()
    }
    // Una palabra que en el idioma es válida sin tilde no puede estar en «siempre mal».
    for (const valida of [
      'valida',
      'cambio',
      'esta',
      'uso',
      'inicio',
      'solo',
      'animo',
      'periodo',
      'limite',
      'publico',
      'aun',
    ]) {
      expect(SIEMPRE_MAL, `«${valida}» es una palabra válida sin tilde`).not.toHaveProperty(valida)
    }
  })
})

describe('Los textos de la aplicación', () => {
  it('ninguno sale sin tilde, sin eñe o sin «¿» y «¡»', () => {
    const encontradas: string[] = []
    for (const [ruta, fuente] of Object.entries(FUENTES)) {
      const archivo = relativa(ruta)
      for (const { linea, texto, visible } of textosDe(archivo, fuente)) {
        if (esExcepcion(archivo, texto)) continue
        for (const falta of problemas(texto, visible)) {
          encontradas.push(
            `  src/${archivo}:${linea}  ${falta}  en  ${JSON.stringify(texto.slice(0, 90))}`,
          )
        }
      }
    }
    expect(
      encontradas,
      'Hay textos de usuario con faltas de ortografía. Corrígelos (tildes, eñes, «¿» y «¡») sin cambiar ninguna ' +
        'palabra; si de verdad no es un texto de pantalla, añádelo a EXCEPCIONES con su motivo:\n' +
        encontradas.join('\n'),
    ).toEqual([])
  })

  it('lee código: el análisis ve cientos de archivos y miles de textos', () => {
    // Si la lectura se rompiera en silencio (otra forma del glob, otro `?raw`), «ninguna falta» sería una mentira.
    const archivos = Object.keys(FUENTES)
    expect(archivos.length).toBeGreaterThan(100)
    const textos = archivos.reduce(
      (n, ruta) => n + textosDe(relativa(ruta), FUENTES[ruta]).length,
      0,
    )
    expect(textos).toBeGreaterThan(3000)
  })

  it('cada excepción sigue haciendo falta', () => {
    for (const [archivo, comienzo, motivo] of EXCEPCIONES) {
      const fuente = FUENTES[`../${archivo}`]
      expect(fuente, `${archivo} ya no existe: quita la excepción (${motivo})`).toBeTruthy()
      const salta = textosDe(archivo, fuente).some(
        (t) => t.texto.startsWith(comienzo) && problemas(t.texto, t.visible).length > 0,
      )
      expect(salta, `la excepción (${archivo}, ${comienzo}) ya no hace falta: quítala`).toBe(true)
    }
  })
})
