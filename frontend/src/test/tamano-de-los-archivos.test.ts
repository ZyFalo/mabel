import { describe, it, expect } from 'vitest'

/**
 * Ningún archivo del cliente crece sin que se vea (A-7, cambio `archivos-grandes`).
 *
 * Qué protege. La auditoría del 2026-09-20 midió trece archivos de más de 1 000
 * líneas, y cuatro días después seguían siendo los mismos y más grandes:
 * `Config.tsx` llegó a 2 564 líneas con cinco secciones que no comparten
 * estado, lo que garantiza conflictos de fusión sin comprar nada. Un archivo
 * grande no se rompe un día; crece una línea a la vez, y ninguna revisión ve la
 * línea que lo hace imposible de leer.
 *
 * El trinquete: pasar de 600 líneas exige una entrada en `TECHOS`, con su techo
 * y su motivo, y un archivo de la tabla no puede superar el suyo. Subir un
 * techo es una decisión que se toma en el mismo commit que hace crecer el
 * archivo, y queda escrita. Una entrada que sobra (el archivo ya no existe o
 * bajó de 600) tiene que salir de la tabla: así la tabla solo guarda deuda viva.
 *
 * Cuenta como `wc -l` el código de `frontend/src` (`.ts` y `.tsx`), sin pruebas,
 * sin `test/` y sin hojas de estilo (`index.css` es la hoja de tokens).
 *
 * Quedan fuera `stores/` y `api/`: el cambio `contratos-en-las-fronteras` (⑨)
 * los reescribe, y entrarán aquí cuando termine.
 *
 * Se lee el código con `import.meta.glob` y `?raw`, como
 * `escala-tipografica.test.ts`: sin `node:fs`.
 */

const UMBRAL = 600

const CODIGO = import.meta.glob(
  [
    '../**/*.{ts,tsx}',
    '!../stores/**',
    '!../api/**',
    '!../**/__pruebas__/**',
    '!../**/*.{test,spec}.{ts,tsx}',
    '!../**/*.d.ts',
    '!../test/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** Líneas como las cuenta `wc -l`: los saltos de línea. */
function lineas(codigo: string): number {
  return (codigo.match(/\n/g) ?? []).length
}

function nombre(ruta: string): string {
  return ruta.replace('../', '')
}

const TAMANOS = new Map(
  Object.entries(CODIGO).map(([ruta, codigo]) => [nombre(ruta), lineas(codigo)]),
)

/**
 * Los archivos que pasan de 600 líneas, con su techo y por qué.
 * Un techo solo baja; subirlo se hace en el commit que lo necesita, diciendo por qué.
 */
const TECHOS: Record<string, { techo: number; motivo: string }> = {
  'pages/Voice.tsx': {
    techo: 1037,
    motivo:
      'La orquestación del turno de voz (escucha continua, interrumpir a Mabel, subtítulos, SOS, saludo) es una máquina de estados entrelazada; partirla pide pruebas de caracterización nuevas. Ya salieron las tres zonas, VoiceBubble y ControlButton (1 503 a 1 012). 1012 → 1015 el 2026-12-02: se marcan como dichas las respuestas que había al abrir, antes de pedir el saludo; Mabel no decía el saludo en voz alta. 1015 → 1037 el 2026-12-07: con el panel SOS abierto por el botón, Mabel también calla y el micrófono no escucha; lo que el panel calló no se relee al cerrarlo, sin la cara de hablar ni el micrófono abierto solo (MT-21).',
  },
  'pages/Chat.tsx': {
    techo: 966,
    motivo:
      'La apertura de la conversación (saludo, mensaje pendiente, borrador), el envío y el reintento comparten estado; partirlos pide pruebas de caracterización nuevas. Ya salieron el hilo, el pie, el panel de Mabel y tres hooks (1 541 a 957). 957 → 958 el 2026-12-02: con el panel SOS abierto por el turno, el chat ya no lee la respuesta en voz alta (HU-08). 958 → 966 el 2026-12-07: también calla con el panel abierto por el botón, el dictado deja de escuchar y el panel se abre como automático una vez por turno (MT-21).',
  },
  'pages/SessionDetail.tsx': {
    techo: 918,
    motivo:
      'Pantalla de lectura de una conversación cerrada, fuera de la lista de este cambio; el trinquete impide que crezca hasta que se parta. 901 → 910 el 2026-12-02: el guardián de conversación, que reemplaza el `/403` con el aviso y la vuelta a Inicio que promete el Manual de Usuario (§6.8), y la marca que descarta el efecto anterior (con StrictMode salían dos avisos). 910 → 918 el 2026-12-07: al borrar la conversación se borra la caché del historial y se vuelve a pedir la lista, para que sin red no se pueda releer.',
  },
  'pages/admin/Reports.tsx': {
    techo: 790,
    motivo:
      'Listado de reportes con su ficha; ya comparte FormularioDeEstado con la cola de crisis (884 a 818) y sus llamadas y tipos salieron a api/ (818 a 783). Su siguiente corte (columnas y ficha) queda para después.',
  },
  'pages/admin/Dashboard.tsx': {
    techo: 725,
    motivo:
      'Resumen del panel, fuera de la lista de este cambio; el trinquete impide que crezca hasta que se parta. Sus tipos escritos a mano y las formas que ya no emite el servidor salieron con el cambio contratos-en-las-fronteras (790 a 718).',
  },
  'pages/Consent.tsx': {
    techo: 757,
    motivo:
      'Texto legal del consentimiento y su flujo, fuera de la lista de este cambio; el trinquete impide que crezca hasta que se parta.',
  },
  'components/admin/BulkActionModal.tsx': {
    techo: 681,
    motivo:
      'Diálogo de acciones en lote con tres variantes; cortarlo exige decidir su contrato con ⑬ (capa de los diálogos). El trinquete impide que crezca.',
  },
  'components/chat/CheckinContextPopover.tsx': {
    techo: 653,
    motivo:
      'Popover con el contexto del check-in, fuera de la lista de este cambio; el trinquete impide que crezca hasta que se parta.',
  },
  'pages/admin/AuditLogs.tsx': {
    techo: 652,
    motivo:
      'Bitácora de auditoría con sus filtros y su detalle, fuera de la lista de este cambio; el trinquete impide que crezca hasta que se parta.',
  },
  'pages/Onboarding.tsx': {
    techo: 662,
    motivo:
      'Los tres pasos del onboarding en un solo componente, fuera de la lista de este cambio; el trinquete impide que crezca hasta que se parta. 641 → 662 el 2026-12-07: sin respuesta del servidor (un 5xx, o 20 s sin contestar) espera, con su aviso a la vista, y vuelve a preguntar, en vez de enseñar el formulario, que guardaría encima de las preferencias que ya tenía.',
  },
  'pages/Home.tsx': {
    techo: 616,
    motivo:
      'Pantalla de inicio del estudiante, apenas por encima del umbral y fuera de la lista de este cambio; el trinquete impide que crezca. 604 → 608 el 2026-12-07: si no se pudo empezar la conversación (sin red), lo escrito o lo dictado vuelve a la caja. 608 → 616 el mismo día: con el panel SOS abierto no se dicta (MT-21).',
  },
}

describe('el tamaño de los archivos del cliente', () => {
  it('la lectura del código funciona', () => {
    // Si el glob se rompiera en silencio, «nadie pasa del umbral» sería una mentira.
    expect(TAMANOS.size).toBeGreaterThan(150)
    expect(TAMANOS.get('App.tsx') ?? 0).toBeGreaterThan(100)
  })

  it('ningún archivo supera su techo', () => {
    const pasados = Object.entries(TECHOS)
      .filter(([archivo, { techo }]) => (TAMANOS.get(archivo) ?? 0) > techo)
      .map(
        ([archivo, { techo }]) =>
          `${archivo} tiene ${TAMANOS.get(archivo)} líneas y su techo es ${techo}`,
      )
    expect(
      pasados,
      'Un archivo con techo no crece. Si hay un motivo, se sube el techo en el mismo commit y se escribe por qué; si no, parte lo nuevo en otro archivo.',
    ).toEqual([])
  })

  it(`ningún archivo sin techo pasa de ${UMBRAL} líneas`, () => {
    const sinTecho = [...TAMANOS.entries()]
      .filter(([archivo, n]) => n > UMBRAL && !(archivo in TECHOS))
      .map(([archivo, n]) => `${archivo} (${n} líneas)`)
    expect(
      sinTecho,
      `Pasan de ${UMBRAL} líneas sin una entrada en TECHOS. Lo normal es partirlos por responsabilidades; si no se puede, se añade su techo con el motivo.`,
    ).toEqual([])
  })

  it('la tabla no guarda techos de más', () => {
    const sobran = Object.keys(TECHOS).filter((archivo) => (TAMANOS.get(archivo) ?? 0) <= UMBRAL)
    expect(sobran, `No existen o ya no pasan de ${UMBRAL} líneas: se retiran de TECHOS.`).toEqual(
      [],
    )
  })

  it('cada techo dice por qué y no está por encima de lo que el archivo mide', () => {
    for (const [archivo, { techo, motivo }] of Object.entries(TECHOS)) {
      expect(motivo.trim().length, `${archivo}: falta el motivo`).toBeGreaterThan(20)
      // Un techo holgado deja crecer el archivo sin que nadie lo vea: el techo se
      // ajusta al tamaño real en cuanto el archivo baja.
      expect(
        techo - (TAMANOS.get(archivo) ?? 0),
        `${archivo}: el techo (${techo}) está más de 20 líneas por encima de su tamaño (${TAMANOS.get(archivo)}); bájalo`,
      ).toBeLessThanOrEqual(20)
    }
  })
})
