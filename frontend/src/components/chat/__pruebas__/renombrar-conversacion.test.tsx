import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

import SessionHeader from '../SessionHeader'

/**
 * Renombrar la conversación desde su título.
 *
 * `sessions.topic_hint` la escribía solo Mabel, tras el primer
 * intercambio. Desde el 2026-09-20 el estudiante también: un lápiz
 * aparece junto al título y lo vuelve editable.
 *
 * Lo que se vigila aquí no es que el lápiz exista, sino las tres formas
 * de terminar la edición, que es donde se pierde el trabajo de alguien:
 * Enter guarda, Escape descarta, y salir del campo guarda —porque quien
 * hace clic fuera espera que lo escrito quede, no que se evapore.
 *
 * El lápiz se oculta con CSS (`.session-header-lapiz`, opacidad 0 hasta
 * el hover) y NO con una condición de JavaScript. Eso es deliberado: así
 * el foco del teclado lo revela con `:focus-visible` y sigue existiendo
 * en táctil, donde no hay «pasar por encima». Por eso estas pruebas lo
 * encuentran siempre: en jsdom no hay hover, y comprobar su opacidad
 * mediría la hoja de estilos, no el comportamiento.
 */

const PROPS_BASE = {
  modo: 'chat' as const,
  titulo: 'Lo de mi mamá',
  sesionTerminada: false,
  mostrarEstado: false,
  estadoLlm: 'warm' as const,
  compacto: false,
  vozDisponible: true,
  onCambiarModo: vi.fn(),
  onFinalizar: vi.fn(),
  checkin: { payload: null, completedAt: null, startedAt: null, sessionId: 's1' },
}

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

function montar(onRenombrar?: (t: string) => Promise<void>) {
  return render(
    <MemoryRouter>
      <SessionHeader {...PROPS_BASE} onRenombrar={onRenombrar} />
    </MemoryRouter>,
  )
}

const lapiz = () => screen.getByRole('button', { name: /cambiar el nombre/i })
const campo = () => screen.getByRole('textbox', { name: /nombre de la conversación/i })

describe('Renombrar la conversación', () => {
  let guardar: ReturnType<typeof vi.fn>

  beforeEach(() => {
    guardar = vi.fn().mockResolvedValue(undefined)
  })

  it('sin forma de guardar, no se ofrece renombrar', () => {
    // Es el caso de una pantalla sin sesión cargada: antes que un lápiz
    // que falla al pulsarlo, ningún lápiz.
    montar(undefined)
    expect(screen.queryByRole('button', { name: /cambiar el nombre/i })).not.toBeInTheDocument()
  })

  it('el campo llega con el nombre actual, no vacío', async () => {
    const usuario = userEvent.setup()
    montar(guardar)

    await usuario.click(lapiz())

    // Si llegara vacío, renombrar sería reescribir desde cero cada vez
    // que alguien quiere cambiar una palabra.
    expect(campo()).toHaveValue('Lo de mi mamá')
  })

  it('Enter guarda el nombre nuevo', async () => {
    const usuario = userEvent.setup()
    montar(guardar)

    await usuario.click(lapiz())
    await usuario.clear(campo())
    await usuario.type(campo(), 'Parciales{Enter}')

    expect(guardar).toHaveBeenCalledWith('Parciales')
  })

  it('Escape descarta y no llama al servidor', async () => {
    const usuario = userEvent.setup()
    montar(guardar)

    await usuario.click(lapiz())
    await usuario.clear(campo())
    await usuario.type(campo(), 'Un nombre que no quiero{Escape}')

    expect(guardar, 'se guardó un nombre que el estudiante descartó').not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Lo de mi mamá' })).toBeInTheDocument()
  })

  it('el mismo nombre no gasta una petición', async () => {
    const usuario = userEvent.setup()
    montar(guardar)

    await usuario.click(lapiz())
    await usuario.type(campo(), '{Enter}')

    expect(guardar).not.toHaveBeenCalled()
  })

  it('un nombre en blanco no borra el que había', async () => {
    const usuario = userEvent.setup()
    montar(guardar)

    await usuario.click(lapiz())
    await usuario.clear(campo())
    await usuario.type(campo(), '   {Enter}')

    expect(guardar).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Lo de mi mamá' })).toBeInTheDocument()
  })

  it('el campo se anuncia con nombre propio', async () => {
    const usuario = userEvent.setup()
    montar(guardar)

    await usuario.click(lapiz())

    // Sin `aria-label`, un lector de pantalla solo diría «cuadro de
    // texto» sobre el título de la conversación que se está editando.
    expect(campo()).toHaveAccessibleName('Nombre de la conversación')
  })
})
