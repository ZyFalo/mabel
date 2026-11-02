import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import Config from '../Config'
import apiClient from '../../../api/client'

/**
 * Los dos diálogos de la detección de riesgo, en Configuración (⑬ C-4,
 * cambio `repaso-del-panel`).
 *
 * Qué protege. «Vas a apagar la detección de riesgo» es la confirmación más
 * delicada del panel: apagarla deja a los estudiantes sin panel de ayuda y
 * sin registro. Declaraba `aria-modal` sin cumplirlo. Ahora:
 *
 * - empieza con el foco en «Mantener la detección activa», la opción segura;
 * - mientras se aplica, Escape no lo cierra;
 * - al cancelar, el foco vuelve al interruptor. El botón que lo abrió,
 *   «Aplicar», se deshabilita al cancelar, y el foco se perdía en el
 *   documento.
 *
 * El contrato común (foco dentro, tabulador atrapado) lo prueba
 * `modales-son-dialogos.test.tsx` para los dos.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)
const guardar = vi.mocked(apiClient.patch)

function responder(config: Array<{ key: string; value: unknown }>) {
  const respuestas: Record<string, unknown> = {
    '/admin/config': config.map((c) => ({ ...c, updated_at: null })),
    '/admin/consent-versions': [],
  }
  // Lo que esta prueba no simula falla como una petición caída: la página ya
  // sabe mostrarlo.
  pedir.mockImplementation((url: string) =>
    url in respuestas
      ? Promise.resolve({ data: respuestas[url] })
      : Promise.reject(new Error(`sin respuesta simulada para ${url}`)),
  )
}

async function interruptor() {
  return screen.findByRole(
    'switch',
    { name: 'Detección de riesgo y filtro de respuestas' },
    { timeout: 5000 },
  )
}

/** Apaga el interruptor y pulsa su «Aplicar». */
async function pedirApagar(usuario: ReturnType<typeof userEvent.setup>) {
  const boton = await interruptor()
  await usuario.click(boton)
  const fila = boton.parentElement as HTMLElement
  await usuario.click(within(fila).getByRole('button', { name: 'Aplicar' }))
  return boton
}

describe('Configuración · los diálogos de la detección de riesgo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder([{ key: 'guardrails_enabled', value: true }])
  })
  afterEach(() => cleanup())

  it('apagar empieza en la opción segura y, al cancelar con Escape, el foco vuelve al interruptor', async () => {
    const usuario = userEvent.setup()
    render(<Config />)
    const boton = await pedirApagar(usuario)

    const dialogo = await screen.findByRole('dialog', {
      name: 'Vas a apagar la detección de riesgo',
    })
    expect(
      within(dialogo).getByRole('button', { name: 'Mantener la detección activa' }),
      'el foco no empezó en la opción segura',
    ).toHaveFocus()

    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(boton, 'la detección no siguió encendida').toHaveAttribute('aria-checked', 'true')
    expect(boton, 'el foco no volvió al interruptor').toHaveFocus()
    expect(guardar).not.toHaveBeenCalled()
  })

  it('mientras se aplica, Escape no lo cierra', async () => {
    // El cambio no termina nunca: el diálogo se queda «Desactivando…».
    guardar.mockImplementation(() => new Promise(() => {}))
    const usuario = userEvent.setup()
    render(<Config />)
    await pedirApagar(usuario)

    const dialogo = await screen.findByRole('dialog', {
      name: 'Vas a apagar la detección de riesgo',
    })
    await usuario.click(
      within(dialogo).getByRole('button', { name: 'Desactivar la detección de riesgo' }),
    )
    expect(await within(dialogo).findByText('Desactivando…')).toBeInTheDocument()

    await usuario.keyboard('{Escape}')
    expect(
      screen.getByRole('dialog', { name: 'Vas a apagar la detección de riesgo' }),
      'Escape cerró el diálogo con el cambio en curso',
    ).toBeInTheDocument()
  })

  it('el interruptor dice su estado con color: verde encendido, rojo de peligro apagado', async () => {
    const usuario = userEvent.setup()
    render(<Config />)
    const boton = await interruptor()
    expect(boton.className).toContain('bg-success')

    await usuario.click(boton)
    // Apagado no es un estado neutro: la pista va en el rojo de peligro.
    expect(boton.style.background).toBe('var(--danger-600)')
  })

  it('el override del bloqueo de estudio empieza en «Cancelar» y se cierra con Escape', async () => {
    // Con la detección apagada y el bloqueo puesto, el aviso persistente ofrece
    // volver a activarla, y eso pide el override: es el camino que queda
    // abierto con el bloqueo, que deshabilita el resto de la sección.
    responder([
      { key: 'guardrails_enabled', value: false },
      { key: 'study_lock_enabled', value: true },
    ])
    const usuario = userEvent.setup()
    render(<Config />)

    await usuario.click(
      await screen.findByRole(
        'button',
        { name: 'Volver a activar la detección' },
        { timeout: 5000 },
      ),
    )
    const dialogo = await screen.findByRole('dialog', { name: 'Override del bloqueo de estudio' })
    expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toHaveFocus()

    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(guardar).not.toHaveBeenCalled()
  })
})
