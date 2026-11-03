import { describe, it, expect } from 'vitest'

/**
 * La capa compartida del panel no se vuelve a copiar (⑬, absorbido por el
 * cambio `repaso-del-panel`, 2026-10-17).
 *
 * Qué protege. Hasta el 2026-10-17 el panel pintaba de varias formas la misma
 * cosa: ocho bases de píldora, tres formas de la severidad, cuatro huecos sin
 * datos, cinco avisos de error, cinco copias del formato de fecha y ocho
 * contenedores de página, cada uno con su ancho. Ya divergían: el rol de
 * administración era gris en una pantalla y rojo en la de al lado, y el
 * título de cada página caía en un sitio distinto. Las piezas comunes
 * existen; esta prueba recorre el código y falla, nombrando el archivo, si
 * vuelve una copia.
 *
 * Se lee el código con `import.meta.glob` y `?raw`, como
 * `escala-tipografica.test.ts`, y sin los comentarios: varias cabeceras
 * cuentan la historia de lo que se retiró, con sus nombres.
 */

const PAGINAS = import.meta.glob(['../pages/admin/*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const COMPONENTES = import.meta.glob(
  ['../components/admin/**/*.{ts,tsx}', '!../**/__pruebas__/**', '!../**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** El código sin comentarios de bloque, de línea ni de JSX. */
function sinComentarios(codigo: string): string {
  return codigo
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
}

function nombre(ruta: string): string {
  return ruta.replace('../', 'src/')
}

/**
 * Las páginas del panel: las que tienen su propia ruta. Eran ocho hasta el
 * 2026-10-18, cuando «Cargar datos del estudio» se retiró (decisión 63).
 */
const LAS_PAGINAS = [
  'Dashboard',
  'SafetyEvents',
  'Reports',
  'Users',
  'Metrics',
  'Config',
  'AuditLogs',
]

function pagina(nombreDePagina: string): string {
  const entrada = Object.entries(PAGINAS).find(([ruta]) => ruta.endsWith(`/${nombreDePagina}.tsx`))
  if (!entrada) throw new Error(`no encontré la página ${nombreDePagina}`)
  return sinComentarios(entrada[1])
}

/**
 * El código de una página y el de las piezas que se sacaron de ella a su carpeta de `components/admin/`
 * (`archivos-grandes`, 2026-11-03): una lista que parte su filtro o su tabla en otro archivo sigue usando
 * las piezas comunes, y es el conjunto lo que esta prueba mira.
 */
const CARPETA_DE_LA_PAGINA: Record<string, string> = {
  SafetyEvents: '/components/admin/eventos/',
  Users: '/components/admin/usuarios/',
}

function paginaYSusPiezas(nombreDePagina: string): string {
  const carpeta = CARPETA_DE_LA_PAGINA[nombreDePagina]
  if (!carpeta) return pagina(nombreDePagina)
  const piezas = Object.entries(COMPONENTES)
    .filter(([ruta]) => ruta.includes(carpeta))
    .map(([, fuente]) => sinComentarios(fuente))
  return [pagina(nombreDePagina), ...piezas].join('\n')
}

describe('La capa compartida del panel', () => {
  it('recorre de verdad el código del panel', () => {
    // Una prueba que no lee ningún archivo pasa en verde sin mirar nada.
    expect(Object.keys(PAGINAS).length).toBeGreaterThanOrEqual(LAS_PAGINAS.length)
    expect(Object.keys(COMPONENTES).length).toBeGreaterThan(30)
  })

  it('las páginas usan el contenedor y la cabecera comunes', () => {
    const fallos: string[] = []
    for (const p of LAS_PAGINAS) {
      const codigo = pagina(p)
      if (!codigo.includes('<PaginaDelPanel>')) fallos.push(`${p}: sin <PaginaDelPanel>`)
      if (!codigo.includes('<CabeceraDePagina')) fallos.push(`${p}: sin <CabeceraDePagina>`)
      // Su propio ancho centrado (DEF-11): 1440, 1200 o 1180 px según la página.
      if (/maxWidth:\s*1[0-9]{3}[\s\S]{0,80}margin:\s*'0 auto'/.test(codigo)) {
        fallos.push(`${p}: centra su propio ancho`)
      }
      if (/<h1[\s>]/.test(codigo)) fallos.push(`${p}: pinta su propio <h1>`)
    }
    expect(fallos).toEqual([])
  })

  it('ninguna pantalla del panel conserva su propia píldora', () => {
    const fallos: string[] = []
    // Los nombres de las bases que había, y una base cualquiera: un `<span>`
    // con radio de píldora y borde propio. Los botones redondeados no cuentan.
    const NOMBRES = [
      'chipStyle',
      'chipBaseStyle',
      'function RoleChip',
      'ROLE_CHIP_STYLES',
      'ACTION_CHIP_STYLES',
      'REASON_CHIP_STYLES',
      'CONSENT_CHIP_STYLES',
      'SEVERITY_BADGE_STYLES',
      'ESTILO_DE_ESTADO',
      'function SeverityBadge',
    ]
    for (const [ruta, fuente] of Object.entries(PAGINAS)) {
      const codigo = sinComentarios(fuente)
      for (const n of NOMBRES) {
        if (codigo.includes(n)) fallos.push(`${nombre(ruta)}: ${n}`)
      }
      for (const m of codigo.matchAll(/<span\b[^>]*?style=\{\{([^}]*)\}\}/g)) {
        const estilo = m[1]
        if (/borderRadius:\s*(999|9999)\b/.test(estilo) && /border:\s*['`]1px solid/.test(estilo)) {
          const linea = codigo.slice(0, m.index).split('\n').length
          fallos.push(`${nombre(ruta)}:${linea}: una píldora propia; usa <Chip>`)
        }
      }
    }
    expect(fallos).toEqual([])
  })

  it('ninguna pantalla del panel dibuja su propio hueco de gráfica', () => {
    const fallos: string[] = []
    for (const [ruta, fuente] of Object.entries({ ...PAGINAS, ...COMPONENTES })) {
      if (ruta.endsWith('/PanelVacio.tsx')) continue
      const codigo = sinComentarios(fuente)
      if (codigo.includes('EmptyChart')) fallos.push(`${nombre(ruta)}: EmptyChart`)
      if (codigo.includes('Sin datos suficientes')) {
        fallos.push(`${nombre(ruta)}: «Sin datos suficientes»`)
      }
      if (/function TabState\b/.test(codigo)) fallos.push(`${nombre(ruta)}: TabState`)
    }
    expect(fallos).toEqual([])
    expect(pagina('Dashboard')).toContain('PanelVacio')
    // Métricas se partió por pestañas (`archivos-grandes`, 2026-11-03): sus huecos viven en `components/admin/metricas/`.
    const deMetricas = Object.entries(COMPONENTES)
      .filter(([ruta]) => ruta.includes('/components/admin/metricas/'))
      .map(([, fuente]) => sinComentarios(fuente))
      .join('\n')
    expect(deMetricas).toContain('PanelVacio')
  })

  it('un error de carga se avisa con el aviso común', () => {
    // El único `role="alert"` propio de una página es el de «Detección de
    // riesgo apagada», en Configuración: no es un error de carga sino un
    // estado que dura, con su propia acción.
    const PERMITIDOS: Record<string, number> = { Config: 1 }
    const fallos: string[] = []
    for (const p of LAS_PAGINAS) {
      const n = (pagina(p).match(/role="alert"/g) ?? []).length
      if (n > (PERMITIDOS[p] ?? 0)) fallos.push(`${p}: ${n} avisos propios`)
    }
    expect(fallos).toEqual([])
  })

  it('las fechas y las cifras del panel salen de los módulos comunes', () => {
    const fallos: string[] = []
    for (const [ruta, fuente] of Object.entries({ ...PAGINAS, ...COMPONENTES })) {
      // Las marcas de los ejes tienen su propio formato («17 oct»).
      if (ruta.endsWith('/charts/chartTheme.ts')) continue
      const codigo = sinComentarios(fuente)
      if (/toLocale(Date|Time)String\(/.test(codigo)) {
        fallos.push(`${nombre(ruta)}: toLocaleDateString/TimeString; usa utils/formatoDeFechas`)
      }
      if (/toLocaleString\('es-CO',\s*\{/.test(codigo)) {
        fallos.push(
          `${nombre(ruta)}: toLocaleString con opciones; usa formatoDeFechas o formatoDeNumeros`,
        )
      }
    }
    expect(fallos).toEqual([])
  })

  it('las cuatro listas usan las piezas comunes', () => {
    const PIEZAS = ['DataTable', 'FilterBar', 'BannerDeError', 'Pagination', 'RangoDeFechas']
    const fallos: string[] = []
    for (const p of ['SafetyEvents', 'Reports', 'Users', 'AuditLogs']) {
      const codigo = paginaYSusPiezas(p)
      for (const pieza of PIEZAS) {
        if (!codigo.includes(`<${pieza}`)) fallos.push(`${p}: sin <${pieza}>`)
      }
    }
    expect(fallos).toEqual([])
  })
})
