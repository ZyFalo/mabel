import { describe, it, expect, vi } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderEnRuta } from '../../test/render'
// `?raw` trae el archivo como texto, como en `tokens-de-color.test.ts`.
import fuenteOnboarding from '../Onboarding.tsx?raw'
import fuenteDelDialogo from '../../components/settings/Settings.tsx?raw'
import fuenteDePrivacidad from '../../components/settings/PrivacidadSection.tsx?raw'
import fuenteDeVoz from '../../components/settings/VoiceSection.tsx?raw'
import fuenteDeCuenta from '../../components/settings/CuentaSection.tsx?raw'
import fuenteDeDatos from '../../components/settings/ArcoSection.tsx?raw'
import fuenteInicio from '../Home.tsx?raw'
import cssFuente from '../../index.css?raw'

const fuenteAjustes = [
  fuenteDelDialogo,
  fuenteDePrivacidad,
  fuenteDeVoz,
  fuenteDeCuenta,
  fuenteDeDatos,
].join('\n')

/**
 * El check-in deja la acción a la vista (P03 del lote de D1, aprobada por el
 * PO el 2026-10-17).
 *
 * Son siete preguntas en un formulario de 3 100 px de alto en el móvil, y
 * «Continuar» estaba al final de todo: quien llega con malestar no sabía
 * cuánto faltaba. El pie se queda fijo al borde de la pantalla y dice «N de
 * 7 respondidas · todas son opcionales», contado de lo que el estudiante ya
 * marcó. Y tres textos que describían el check-in (Inicio, el onboarding y
 * Ajustes) decían una, tres o «3 preguntas rápidas (ánimo, sueño, foco)».
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

async function montar() {
  const { default: CheckIn } = await import('../CheckIn')
  renderEnRuta(<CheckIn />, { ruta: '/checkin/new', patron: '/checkin/new' })
  await act(async () => {
    await Promise.resolve()
  })
  return userEvent.setup()
}

function contador() {
  return screen.getByText(/de 7 respondidas · todas son opcionales$/)
}

function opcion(grupo: string, nombre: string) {
  return within(screen.getByRole('radiogroup', { name: grupo })).getByRole('radio', {
    name: nombre,
  })
}

describe('P03 · El pie del check-in', () => {
  it('se queda fijo al borde de la pantalla, con el contador y «Continuar»', async () => {
    await montar()
    const pie = contador().closest('footer')
    expect(pie).not.toBeNull()
    expect(pie).toHaveStyle({ position: 'sticky', bottom: '0px' })
    expect(within(pie as HTMLElement).getByRole('button', { name: /continuar/i })).toBeVisible()
  })

  it('empieza en cero y cuenta lo que se marca', async () => {
    const usuario = await montar()
    expect(contador()).toHaveTextContent('0 de 7 respondidas · todas son opcionales')

    await usuario.click(opcion('Estado de ánimo', 'Bien'))
    await usuario.click(opcion('Energía', 'Baja'))
    expect(contador()).toHaveTextContent('2 de 7 respondidas · todas son opcionales')

    // Desmarcar descuenta: tocar la opción elegida la quita.
    await usuario.click(opcion('Energía', 'Baja'))
    expect(contador()).toHaveTextContent('1 de 7 respondidas')
  })

  it('el sueño cuenta con las horas, aunque no se marque la calidad', async () => {
    const usuario = await montar()
    await usuario.click(screen.getByRole('button', { name: 'También puedo decir las horas' }))
    expect(contador()).toHaveTextContent('0 de 7 respondidas')
    await usuario.type(screen.getByRole('spinbutton'), '7')
    expect(contador()).toHaveTextContent('1 de 7 respondidas')
  })

  it('el sueño cuenta una vez, con la calidad y las horas a la vez', async () => {
    const usuario = await montar()
    await usuario.click(opcion('Calidad de sueño', 'Bien'))
    await usuario.click(screen.getByRole('button', { name: 'También puedo decir las horas' }))
    await usuario.type(screen.getByRole('spinbutton'), '7')
    expect(contador()).toHaveTextContent('1 de 7 respondidas')
  })

  it('lo que ocupa cuenta con un tema y la nota con texto, no con espacios', async () => {
    const usuario = await montar()
    await usuario.click(screen.getByRole('button', { name: 'Académico' }))
    expect(contador()).toHaveTextContent('1 de 7 respondidas')
    const nota = screen.getByRole('textbox', { name: /algo más/i })
    await usuario.type(nota, '   ')
    expect(contador()).toHaveTextContent('1 de 7 respondidas')
    await usuario.type(nota, 'parciales')
    expect(contador()).toHaveTextContent('2 de 7 respondidas')
  })

  it('el contador no es una región viva: cada toque ya anuncia su opción', async () => {
    await montar()
    const texto = contador()
    expect(texto.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull()
  })

  it('el formulario tiene las siete preguntas que dice el contador', async () => {
    await montar()
    const seccion = screen.getByRole('region', { name: '¿Cómo estás llegando hoy?' })
    expect(within(seccion).getAllByRole('heading', { level: 2 })).toHaveLength(7)
  })
})

describe('Decisión 51 · Las opciones caben en un móvil de 320', () => {
  // A 320 de ancho «Muy acompañada/o» salía 36 px de la pantalla y
  // «Excelente» empujaba las caritas fuera de la tarjeta. Lo que se ve lo
  // mide la matriz e2e (`responsive-del-estudiante.spec.ts`); aquí, que las
  // reglas sigan donde las lee esa medida.
  it('cada pregunta es contenedor y las de cuatro opciones pasan a dos filas de dos', async () => {
    await montar()
    expect(document.querySelectorAll('.checkin-pregunta')).toHaveLength(7)
    expect(document.querySelectorAll('.checkin-segmentos')).toHaveLength(4)
    expect(cssFuente).toMatch(/\.checkin-pregunta\s*\{\s*container-type:\s*inline-size;/)
    expect(cssFuente).toMatch(
      /@container \(max-width: 319px\)\s*\{\s*\.checkin-segmentos\s*\{\s*grid-template-columns:\s*repeat\(2, 1fr\);/,
    )
    expect(cssFuente).toMatch(
      /@container \(max-width: 300px\)\s*\{\s*\.checkin-caritas\s*\{\s*gap:\s*6px;/,
    )
  })
})

describe('P03 · Quien describe el check-in dice cuántas preguntas son', () => {
  it('Inicio, el onboarding y Ajustes dicen siete', () => {
    for (const [nombre, fuente] of [
      ['Inicio', fuenteInicio],
      ['el onboarding', fuenteOnboarding],
      ['Ajustes', fuenteAjustes],
    ] as const) {
      expect(fuente, `${nombre} no dice «siete preguntas»`).toMatch(/[Ss]iete preguntas/)
      expect(fuente, `${nombre} aún dice otro número`).not.toMatch(
        /\b([Tt]res|3|[Uu]na) preguntas?\b|[Uu]na pregunta breve/,
      )
    }
  })
})
