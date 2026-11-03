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
  'pages/admin/SafetyEvents.tsx': {
    techo: 1879,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/admin/Config.tsx': {
    techo: 1836,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/Chat.tsx': {
    techo: 1541,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/Voice.tsx': {
    techo: 1503,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/admin/Metrics.tsx': {
    techo: 1205,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'components/layout/StudentSidebarV3.tsx': {
    techo: 1138,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/admin/Users.tsx': {
    techo: 1017,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'components/admin/UserDetailDrawer.tsx': {
    techo: 1005,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/CheckIn.tsx': {
    techo: 991,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/SessionDetail.tsx': {
    techo: 901,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/admin/Reports.tsx': {
    techo: 884,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/admin/Dashboard.tsx': {
    techo: 790,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/Consent.tsx': {
    techo: 757,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'components/admin/BulkActionModal.tsx': {
    techo: 681,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'components/chat/CheckinContextPopover.tsx': {
    techo: 653,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/admin/AuditLogs.tsx': {
    techo: 652,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/Onboarding.tsx': {
    techo: 641,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
  },
  'pages/Home.tsx': {
    techo: 604,
    motivo: 'está en la lista de archivos que este cambio parte; el techo es su tamaño de hoy',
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
