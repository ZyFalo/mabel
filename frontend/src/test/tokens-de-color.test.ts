import { describe, it, expect } from 'vitest'
// `?raw` trae el archivo como texto. Se usa en vez de `node:fs` para no
// tener que meter los tipos de Node en el `tsconfig` de la aplicación:
// hacerlo pondría `process`, `Buffer` y compañía al alcance del código
// de navegador, donde no existen, y el compilador dejaría de avisar si
// alguien los usa por error.
import cssFuente from '../index.css?raw'
import { ESTILOS_DE_AVISO } from '../components/ui/estilosDeAviso'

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
        expect(
          c,
          `${token} (${T[token]}) sobre ${fondo} da ${c.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(4.5)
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

/**
 * Los USOS de los tokens en el código del estudiante (Q-5, 2026-09-26).
 *
 * Lo de arriba mide los valores: que `--ink-500` llega a 4,5:1 y `--ink-400`
 * no. Pero eso no impedía nada. La auditoría del 2026-09-24 encontró las
 * opciones del check-in, la fuerza de la contraseña y el contacto tras
 * rechazar el consentimiento pintados con tokens por debajo del umbral, y la
 * búsqueda encontró muchos más en Ajustes, en el contexto del check-in, en la
 * despedida… Aquí se recorre el código del estudiante —sin el panel ni las
 * pruebas— y se falla ante cualquier `color` con un token por debajo de
 * 4,5:1 sobre blanco o sobre papel que no esté en la lista de abajo.
 *
 * Qué cuenta como uso: una propiedad o atributo `color` (`color: 'var(--x)'`
 * en un objeto de estilo o de datos, `color="var(--x)"` en un icono,
 * `style.color = …`, `color: var(--x);` en CSS). No cuentan `background-color`,
 * `borderColor` ni las claves de otro nombre (`dot`, `fg`).
 *
 * Qué queda fuera, a propósito: `--white`. Es el único token por debajo del
 * umbral que se usa como texto, y siempre sobre un relleno oscuro —el rojo de
 * marca, el del SOS—, así que medirlo sobre papel no tendría sentido. Su par
 * se mide arriba («el blanco sobre el rojo de marca se lee»).
 *
 * La lista de excepciones solo admite lo que WCAG no exige a 4,5:1 (decisión
 * del PO del 2026-09-26): iconos, que se piden a 3:1 y aquí se comprueba;
 * controles deshabilitados, y marcadores de posición. Cada una dice por qué,
 * cuántas veces aparece —para que una línea idéntica nueva no se cuele bajo la
 * misma excepción— y deja de valer si el uso desaparece.
 */

// El código del estudiante, como texto. `?raw` por lo mismo que arriba.
const FUENTES = import.meta.glob(
  [
    '../**/*.{ts,tsx,js,jsx,css}',
    '!../pages/admin/**',
    '!../components/admin/**',
    '!../api/admin/**',
    '!../**/__pruebas__/**',
    '!../**/*.test.{ts,tsx}',
    '!../test/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** Los tokens que no llegan a 4,5:1 sobre blanco o sobre papel, sin `--white`. */
const BAJO_EL_UMBRAL = new Set(
  Object.keys(T).filter(
    (token) =>
      token !== '--white' &&
      Math.min(...FONDOS.map(([, fondo]) => contraste(T[token], fondo))) < 4.5,
  ),
)

interface Uso {
  archivo: string
  linea: number
  texto: string
  token: string
}

/**
 * Una clave que pinta texto: `color` como propiedad o atributo, y `text`, la
 * clave de los tonos de `utils/mabelStatus.ts` que `MabelStatus.tsx` pinta con
 * `color: colors.text`. No `background-color` ni `borderColor`. Tras un punto
 * solo cuenta la asignación (`style.color = …`): `x.color : …` es el `:` de un
 * ternario, no una propiedad. Y nunca una comparación (`==`).
 */
const COMO_COLOR = /(?<![\w.-])(?:color|text)\s*(?::|=(?!=))|(?<=\.)color\s*=(?!=)/g

/**
 * Dónde acaba el valor de la clave que acaba en `desde`.
 *
 * Hasta el 2026-09-26 se miraba línea a línea, y un color partido en varias
 * —como prettier parte un ternario largo— no se veía: `color: esActual` en una
 * línea y `? 'var(--ink-400)'` en la siguiente pasaban (validación, D2). Ahora
 * se lee la expresión: un atributo JSX (`color="…"`, `color={…}`) acaba con su
 * cadena o su llave; lo demás, en la coma, el punto y coma o el cierre del
 * objeto, fuera de paréntesis, cadenas y comentarios. Un salto de línea también
 * lo acaba, salvo que la expresión siga: porque la línea siguiente empieza por
 * un operador (`?`, `:`, `||`, `&&`, `??`), que es como prettier parte un
 * ternario; porque la que acaba termina en uno (`&&`, `||`, `??`, `?`, `:`,
 * `+`, `(`, `=>`), que es como parte una condición larga o un color de
 * respaldo (`a ||` / `b ||` / `'var(--x)'`; segunda validación, C2/P2); o
 * porque el valor aún no ha empezado (`color:` al final de la línea).
 */
const SIGUE_EN_LA_SIGUIENTE = /^\s*(\?\?|\|\||&&|\?|:)/
const SIGUE_TRAS_ESTA = /(&&|\|\||\?\?|\?|:|\+|\(|=>)\s*$/

function finDelValor(fuente: string, desde: number, esAtributo: boolean): number {
  let i = desde
  while (i < fuente.length && /\s/.test(fuente[i])) i++
  const apertura = fuente[i]
  if (esAtributo && (apertura === '"' || apertura === "'")) {
    const cierre = fuente.indexOf(apertura, i + 1)
    return cierre === -1 ? fuente.length : cierre + 1
  }
  let profundidad = 0
  let comilla: string | null = null
  for (; i < fuente.length; i++) {
    const c = fuente[i]
    if (comilla) {
      if (c === '\\') i++
      else if (c === comilla) comilla = null
      continue
    }
    if (c === '/' && fuente[i + 1] === '/') {
      // Un comentario de línea: su apóstrofo no abre ninguna cadena.
      const salto = fuente.indexOf('\n', i)
      i = (salto === -1 ? fuente.length : salto) - 1
    } else if (c === '/' && fuente[i + 1] === '*') {
      const cierre = fuente.indexOf('*/', i + 2)
      i = cierre === -1 ? fuente.length : cierre + 1
    } else if (c === "'" || c === '"' || c === '`') {
      comilla = c
    } else if (c === '(' || c === '[' || c === '{') {
      profundidad++
    } else if (c === ')' || c === ']' || c === '}') {
      if (profundidad === 0) return i
      profundidad--
      if (profundidad === 0 && esAtributo && apertura === '{') return i + 1
    } else if (profundidad === 0 && (c === ',' || c === ';')) {
      return i
    } else if (profundidad === 0 && c === '\n') {
      // Sin su comentario. Una línea que solo era comentario no corta nada:
      // a ella solo se llega si la expresión ya seguía.
      const estaLinea = fuente
        .slice(fuente.lastIndexOf('\n', i - 1) + 1, i)
        .replace(/\/\/.*$/, '')
        .trim()
      const sigue =
        estaLinea === '' ||
        SIGUE_EN_LA_SIGUIENTE.test(fuente.slice(i + 1, i + 200)) ||
        SIGUE_TRAS_ESTA.test(estaLinea)
      if (!sigue) return i
    }
  }
  return fuente.length
}

function usosBajoElUmbral(fuentes: Record<string, string>): Uso[] {
  const usos: Uso[] = []
  for (const [ruta, fuente] of Object.entries(fuentes)) {
    const archivo = ruta.replace(/^\.\.\//, '')
    // Lo ya leído como valor de otra clave no se vuelve a leer: el `text :`
    // de un ternario dentro de un `color:` contaría el mismo token dos veces.
    let leidoHasta = 0
    for (const m of fuente.matchAll(COMO_COLOR)) {
      const inicio = m.index ?? 0
      if (inicio < leidoHasta) continue
      const desde = inicio + m[0].length
      const fin = finDelValor(fuente, desde, m[0].trimEnd().endsWith('='))
      leidoHasta = fin
      const valor = fuente.slice(desde, fin)
      const inicioDeLinea = fuente.lastIndexOf('\n', inicio) + 1
      const finDeLinea = fuente.indexOf('\n', fin)
      const texto = fuente
        .slice(inicioDeLinea, finDeLinea === -1 ? fuente.length : finDeLinea)
        .split('\n')
        .map((l) => l.trim())
        .join(' ')
      const linea = fuente.slice(0, inicio).split('\n').length
      for (const t of valor.matchAll(/var\(\s*(--[\w-]+)/g)) {
        if (BAJO_EL_UMBRAL.has(t[1])) usos.push({ archivo, linea, texto, token: t[1] })
      }
    }
  }
  return usos
}

interface Excepcion {
  archivo: string
  /** Un trozo de la línea que la identifica. */
  fragmento: string
  tipo: 'icono' | 'deshabilitado' | 'marcador de posición'
  motivo: string
  /** Cuántas líneas de ese archivo la cumplen. Por defecto, una. */
  veces?: number
}

const CIERRE = 'la X del botón de cerrar; el botón tiene su nombre accesible'

const EXCEPCIONES: Excepcion[] = [
  // Iconos: WCAG 1.4.11 les pide 3:1, y se comprueba abajo.
  {
    archivo: 'components/auth/PasswordRules.tsx',
    fragmento: '<Check size={13} strokeWidth={3} color=',
    tipo: 'icono',
    motivo: 'la marca de regla cumplida; la regla se lee en su texto',
  },
  {
    archivo: 'components/chat/CheckinContextPopover.tsx',
    fragmento: "color: 'var(--ink-400)',",
    tipo: 'icono',
    motivo: CIERRE,
  },
  {
    archivo: 'components/chat/CheckinContextPopover.tsx',
    fragmento: '<Target size={16} color=',
    tipo: 'icono',
    motivo: 'el icono de «Otro foco»; la fila lleva su texto',
  },
  {
    archivo: 'components/chat/ConfirmDeleteSessionModal.tsx',
    fragmento: "color: 'var(--ink-400)',",
    tipo: 'icono',
    motivo: CIERRE,
  },
  {
    archivo: 'components/layout/barraLateral/PieDeLaBarra.tsx',
    fragmento: '<ChevronUp size={14}',
    tipo: 'icono',
    motivo: 'la flecha del menú de la cuenta; decorativa',
  },
  {
    archivo: 'components/settings/ChangePasswordModal.tsx',
    fragmento: "verticalAlign: '-2px', color:",
    tipo: 'icono',
    motivo: 'el sobre junto a «Revisa tu correo», con aria-hidden',
  },
  {
    archivo: 'components/settings/ConfirmHideHistoryModal.tsx',
    fragmento: "color: 'var(--ink-400)',",
    tipo: 'icono',
    motivo: CIERRE,
  },
  {
    archivo: 'components/settings/primitives/Input.tsx',
    fragmento: "color: 'var(--ink-400)',",
    tipo: 'icono',
    motivo:
      'el icono del prefijo (quien usa `Input` solo pasa iconos) y el ojo de mostrar la contraseña',
    veces: 2,
  },
  {
    archivo: 'components/ui/SessionExpiredModal.tsx',
    fragmento: "color: 'var(--warn-600)',",
    tipo: 'icono',
    motivo: 'la señal de aviso dentro del círculo; el título dice lo que pasa',
  },
  {
    archivo: 'pages/AccessDenied.tsx',
    fragmento: "color: 'var(--warn-600)',",
    tipo: 'icono',
    motivo: 'la señal de aviso dentro del círculo; el título dice lo que pasa',
  },
  {
    archivo: 'pages/Consent.tsx',
    fragmento: "color: 'var(--warn-600)',",
    tipo: 'icono',
    motivo: 'la señal de aviso dentro del círculo; el título dice lo que pasa',
  },
  {
    archivo: 'pages/ConsentRequired.tsx',
    fragmento: "color: 'var(--warn-600)',",
    tipo: 'icono',
    motivo: 'la señal de aviso dentro del círculo; el título dice lo que pasa',
  },
  {
    archivo: 'pages/ResetPassword.tsx',
    fragmento: "color: 'var(--warn-600)',",
    tipo: 'icono',
    motivo: 'la señal de aviso dentro del círculo; el título dice lo que pasa',
  },
  {
    archivo: 'index.css',
    fragmento: 'color: var(--ink-400);',
    tipo: 'icono',
    motivo: 'la «i» de `InfoHint` (`.pista-info__circulo`); la ayuda se lee al abrirla',
  },
  {
    archivo: 'components/chat/HiloDelChat.tsx',
    fragmento: '<Check size={13} style=',
    tipo: 'icono',
    motivo: 'la marca de «copiado» en el botón, que cambia también su nombre accesible',
  },
  {
    archivo: 'pages/Home.tsx',
    fragmento: "style={{ color: 'var(--ink-400)', flexShrink: 0 }}",
    tipo: 'icono',
    motivo: 'la flecha de la tarjeta del check-in, con aria-hidden',
  },
  {
    archivo: 'pages/SessionDetail.tsx',
    fragmento: '}}>›</span>',
    tipo: 'icono',
    motivo: 'el separador de la miga de pan: un glifo decorativo entre dos enlaces',
  },
  {
    archivo: 'components/settings/Settings.tsx',
    fragmento: '}}>/</span>',
    tipo: 'icono',
    motivo: 'el separador de la miga de pan: un glifo decorativo entre dos textos',
  },
  // Controles deshabilitados: WCAG 1.4.3 no les exige contraste.
  {
    archivo: 'components/chat/ConfirmDeleteSessionModal.tsx',
    fragmento: "color: canSubmit ? '#fff' : 'var(--ink-400)',",
    tipo: 'deshabilitado',
    motivo: 'el texto del botón de borrar mientras no se ha confirmado',
  },
  {
    archivo: 'components/settings/ConfirmHideHistoryModal.tsx',
    fragmento: "color: canSubmit ? '#fff' : 'var(--ink-400)',",
    tipo: 'deshabilitado',
    motivo: 'el texto del botón de ocultar mientras no se ha confirmado',
  },
  {
    archivo: 'components/layout/UserMenu.tsx',
    fragmento: "color: entry.disabled ? 'var(--ink-400)'",
    tipo: 'deshabilitado',
    motivo: 'una entrada del menú deshabilitada',
  },
  {
    archivo: 'components/chat/SessionHeader.css',
    fragmento: 'color: var(--ink-400);',
    tipo: 'deshabilitado',
    motivo: '`.session-header-menu-item:disabled`, una entrada del menú deshabilitada',
  },
]

function excepcionDe(uso: Uso): Excepcion | undefined {
  return EXCEPCIONES.find((e) => e.archivo === uso.archivo && uso.texto.includes(e.fragmento))
}

const describir = (u: Uso) => `${u.archivo}:${u.linea} ${u.token} «${u.texto}»`

describe('Contraste de los usos en el código del estudiante', () => {
  const usos = usosBajoElUmbral(FUENTES)

  it('el inventario mide: recorre el código del estudiante, sin el panel', () => {
    const archivos = Object.keys(FUENTES)
    expect(archivos.length, 'el patrón no encontró el código del estudiante').toBeGreaterThan(80)
    expect(archivos.some((a) => a.includes('/admin/'))).toBe(false)
    expect(archivos).toContain('../pages/CheckIn.tsx')
    expect(archivos).toContain('../index.css')
    // Y el detector detecta: una línea con un token bajo el umbral, sí; con
    // un token legible, o en otra propiedad, no.
    const prueba = {
      '../x.tsx': [
        "color: selected ? 'var(--mabel-600)' : 'var(--ink-400)',",
        "color: 'var(--ink-500)',",
        "background: 'var(--ink-400)',",
        "borderColor: 'var(--ink-400)',",
        'background-color: var(--warn-600);',
        "e.currentTarget.style.color = 'var(--warn-600)'",
        "background: i < score ? strength.color : 'var(--ink-100)',",
        "if (tema.color === 'var(--ink-400)') return",
        '<Check color="var(--success-600)" />',
      ].join('\n'),
    }
    expect(usosBajoElUmbral(prueba).map((u) => u.linea)).toEqual([1, 6, 9])

    // Lo que el detector línea a línea no veía (validación, D2): un color
    // partido en varias líneas —como prettier parte un ternario largo— o con
    // el valor en la línea siguiente, y la clave `text` de los tonos que se
    // pintan como color. Sin contar dos veces el `text :` de un ternario, ni
    // tomar por color el atributo que va detrás en la misma línea.
    const partido = {
      '../y.tsx': [
        'color: esActual',
        "  ? 'var(--ink-900)'",
        '  : yaLeida',
        "    ? 'var(--ink-400)'",
        "    : 'var(--ink-700)',",
        'color:',
        "  activo ? 'var(--mabel-600)' : 'var(--warn-600)',",
        "text: 'var(--ink-400)',",
        "color: activo ? text : 'var(--success-600)',",
        '<Icono color="var(--ink-500)" fill="var(--ink-400)" />',
        "color: 'var(--ink-500)',",
      ].join('\n'),
    }
    expect(
      usosBajoElUmbral(partido).map((u) => [u.linea, u.token]),
      'el detector no lee un color partido en varias líneas, o uno guardado bajo `text`',
    ).toEqual([
      [1, '--ink-400'],
      [6, '--warn-600'],
      [8, '--ink-400'],
      [9, '--success-600'],
    ])

    // Tal cual lo deja el prettier del repo (printWidth 100): una condición
    // larga se parte con `&&` al FINAL de cada línea, y un color de respaldo,
    // con `||` o `??` al final. El detector que solo miraba el principio de
    // la línea siguiente leía «highlightIndex >= 0 &&» y nada más (segunda
    // validación, C2/P2). Y un apóstrofo en un comentario no abre cadena.
    const formateado = {
      '../z.tsx': [
        'const a = {',
        '  color:',
        '    highlightIndex >= 0 &&',
        '    i <= highlightIndex &&',
        "    role === 'assistant' &&",
        '    !fading &&',
        '    i > 0 &&',
        '    highlightIndex < 1000',
        "      ? 'var(--ink-400)'",
        "      : 'var(--ink-900)',",
        "  background: 'var(--white)',",
        '}',
        'const b = {',
        '  color:',
        '    preferenciasDelEstudiante?.colorDelTexto ||',
        '    temaDeLaConversacionActual?.tonoSecundario ||',
        "    'var(--warn-600)',",
        '  padding: 4,',
        '}',
        'const c = {',
        '  color:',
        '    preferenciasDelEstudianteQueNoCaben?.colorDelTexto ??',
        "    // el tono de la conversación, si lo hay: it's optional",
        '    temaDeLaConversacionActualLargo?.tono ??',
        "    'var(--success-600)',",
        '}',
      ].join('\n'),
    }
    expect(
      usosBajoElUmbral(formateado).map((u) => [u.linea, u.token]),
      'el detector no lee una condición o un respaldo partidos por prettier con el operador al final',
    ).toEqual([
      [2, '--ink-400'],
      [14, '--warn-600'],
      [21, '--success-600'],
    ])
  })

  it('ningún texto del estudiante usa un token bajo 4,5:1', () => {
    const fuera = usos.filter((u) => !excepcionDe(u))
    expect(
      fuera.map(describir),
      'texto por debajo de 4,5:1: usa --ink-500, --warn-700 o --success-700, o, si es un icono o un ' +
        'control deshabilitado, añádelo a EXCEPCIONES con su motivo',
    ).toEqual([])
  })

  it.each(EXCEPCIONES.map((e) => [`${e.archivo} · ${e.fragmento}`, e] as const))(
    'la excepción %s corresponde a usos vivos y dice por qué',
    (_nombre, excepcion) => {
      const suyos = usos.filter((u) => excepcionDe(u) === excepcion)
      expect(
        suyos.length,
        `la excepción de ${excepcion.archivo} esperaba ${excepcion.veces ?? 1} uso(s) y encontró ` +
          `${suyos.length}: ${suyos.map(describir).join(' | ') || 'ninguno'}`,
      ).toBe(excepcion.veces ?? 1)
      expect(excepcion.motivo.length).toBeGreaterThan(10)
    },
  )

  it('los iconos exceptuados llegan a 3:1', () => {
    const flojos = usos
      .filter((u) => excepcionDe(u)?.tipo === 'icono')
      .filter((u) => Math.min(...FONDOS.map(([, fondo]) => contraste(T[u.token], fondo))) < 3)
    expect(flojos.map(describir), 'un icono por debajo de 3:1 (WCAG 1.4.11)').toEqual([])
  })

  it('el aviso sin conexión se lee: blanco sobre su fondo', () => {
    // La única superficie del estudiante con texto blanco sobre un tono medio:
    // el aviso de que se perdió la conexión, que lo ve cualquiera.
    const fuente = FUENTES['../components/layout/OfflineBanner.tsx']
    const fondo = /background:\s*'var\((--[\w-]+)/.exec(fuente ?? '')?.[1]
    expect(fondo, 'no se encontró el fondo del aviso sin conexión').toBeTruthy()
    const c = contraste(T['--white'] ?? '#ffffff', T[fondo as string])
    expect(c, `blanco sobre ${fondo} da ${c.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
  })

  it('el turno anterior del modo voz se lee aunque se atenúe', () => {
    // En móvil el modo voz atenúa el turno anterior. Con `opacity: 0.55` el
    // blanco sobre el rojo del estudiante quedaba en 3:1; ahora se atenúa con
    // colores (`ATENUADO` en `components/voice/VoiceBubble.tsx`), y aquí se miden sus dos pares.
    // El detector de usos no los ve: no van en una línea con `color`.
    const fuente = FUENTES['../components/voice/VoiceBubble.tsx'] ?? ''
    const token = (clave: string) =>
      new RegExp(`${clave}:\\s*'var\\((--[\\w-]+)\\)'`).exec(fuente)?.[1] ?? ''
    const fondoDelEstudiante = token('fondoDelEstudiante')
    const tintaDeMabel = token('tintaDeMabel')
    expect(
      [fondoDelEstudiante, tintaDeMabel].every((t) => t in T),
      'no se encontró cómo se atenúa el turno anterior del modo voz',
    ).toBe(true)
    const blanco = T['--white'] ?? '#ffffff'
    const pares = [
      [`la del estudiante, blanco sobre ${fondoDelEstudiante}`, blanco, T[fondoDelEstudiante]],
      [`la de Mabel, ${tintaDeMabel} sobre blanco`, T[tintaDeMabel], blanco],
    ] as const
    for (const [cual, texto, fondo] of pares) {
      const c = contraste(texto, fondo)
      expect(c, `el turno anterior no se lee: ${cual} da ${c.toFixed(2)}:1`).toBeGreaterThanOrEqual(
        4.5,
      )
    }
  })
})

describe('Los avisos (toasts) se leen', () => {
  // Hasta el 2026-10-17 el ámbar de aviso llevaba texto blanco (2,2:1) y el
  // verde de éxito también (3,3:1). Ningún detector los veía: eran clases de
  // Tailwind, no una línea con `color`. Ahora son tokens en
  // `components/ui/estilosDeAviso.ts`, y aquí se mide cada par.
  const resolver = (valor: string) => T[/var\((--[\w-]+)\)/.exec(valor)?.[1] ?? ''] ?? ''

  for (const [tipo, { fondo, texto }] of Object.entries(ESTILOS_DE_AVISO)) {
    it(`el aviso de tipo ${tipo}`, () => {
      const [f, t] = [resolver(fondo), resolver(texto)]
      expect(
        f && t,
        `no se encontraron los tokens de ${fondo} o ${texto} en index.css`,
      ).toBeTruthy()
      const c = contraste(t, f)
      expect(c, `${texto} sobre ${fondo} da ${c.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    })
  }
})
