import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { ComponentProps } from 'react'

import SessionHeader from '../SessionHeader'

/**
 * La cabecera de la conversación en el móvil, en una sola fila (P04 del lote
 * de D1, aprobada por el PO el 2026-10-17; y DEF-16).
 *
 * Eran dos filas (105 px): arriba el escudo, el título y el lápiz; abajo el
 * SOS, el modo voz, «cómo llegaste» y el menú ⋮, con el lado izquierdo vacío.
 * De ese apilamiento salió DEF-01: los avisos arrancaban a 64 px y tapaban el
 * SOS. Ahora es una fila: el escudo, el título con puntos suspensivos, el SOS
 * y el ⋮, que reúne el cambio de modo, «Cómo llegaste», «Cambiar el nombre» y
 * «Finalizar». En escritorio no cambia nada.
 *
 * DEF-16: el punto del estado del modelo, sobre la esquina del escudo, tapaba
 * la «B» de «UMB». Pasa a la esquina de arriba.
 */

const onCambiarModo = vi.fn()
const onFinalizar = vi.fn()

type Props = ComponentProps<typeof SessionHeader>

const BASE: Props = {
  modo: 'chat',
  titulo: 'Lo de mi mamá',
  sesionTerminada: false,
  mostrarEstado: true,
  estadoLlm: 'warm',
  compacto: true,
  vozDisponible: true,
  onCambiarModo,
  onFinalizar,
  checkin: {
    payload: { mood: 6 },
    completedAt: '2026-10-17T08:01:00Z',
    startedAt: '2026-10-17T08:00:00Z',
    sessionId: 's1',
  },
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

function montar(props: Partial<Props> = {}) {
  const usuario = userEvent.setup()
  render(
    <MemoryRouter>
      <SessionHeader {...BASE} {...props} />
    </MemoryRouter>,
  )
  return usuario
}

async function abrirMenu(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.click(screen.getByRole('button', { name: 'Más opciones' }))
  return screen.getByRole('menu')
}

function nombresDelMenu(menu: HTMLElement) {
  return within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent?.trim())
}

beforeEach(() => {
  onCambiarModo.mockClear()
  onFinalizar.mockClear()
})

describe('P04 · En el móvil, una fila', () => {
  it('la cabecera es una fila con el título, el SOS y el ⋮, sin los otros tres controles', () => {
    montar({ onRenombrar: vi.fn() })
    const cabecera = screen.getByRole('banner', { hidden: true })
    expect(cabecera).toHaveStyle({ flexDirection: 'row' })
    expect(within(cabecera).getByRole('heading', { name: 'Lo de mi mamá' })).toBeInTheDocument()
    expect(within(cabecera).getByRole('button', { name: /sos/i })).toBeInTheDocument()
    expect(within(cabecera).getByRole('button', { name: 'Más opciones' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Abrir modo voz' })).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Ver cómo llegaste a esta conversación' }),
    ).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Cambiar el nombre de la conversación' }),
    ).toBeNull()
  })

  it('el ⋮ reúne el modo voz, «Cómo llegaste», «Cambiar el nombre» y «Finalizar»', async () => {
    const usuario = montar({ onRenombrar: vi.fn() })
    const menu = await abrirMenu(usuario)
    expect(nombresDelMenu(menu)).toEqual([
      'Modo voz',
      'Cómo llegaste',
      'Cambiar el nombre',
      'Finalizar conversación',
    ])
  })

  it('«Modo voz» cambia de modo; en el modo voz el ⋮ ofrece volver al chat', async () => {
    const usuario = montar()
    await usuario.click(
      within(await abrirMenu(usuario)).getByRole('menuitem', { name: 'Modo voz' }),
    )
    expect(onCambiarModo).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('en el modo voz el ⋮ ofrece «Volver al chat»', async () => {
    const usuario = montar({ modo: 'voz' })
    const menu = await abrirMenu(usuario)
    expect(nombresDelMenu(menu)[0]).toBe('Volver al chat')
    await usuario.click(within(menu).getByRole('menuitem', { name: 'Volver al chat' }))
    expect(onCambiarModo).toHaveBeenCalledTimes(1)
  })

  it('sin voz permitida, o con la conversación terminada, no ofrece el modo voz', async () => {
    const usuario = montar({ vozDisponible: false })
    expect(nombresDelMenu(await abrirMenu(usuario))).not.toContain('Modo voz')
  })

  it('con la conversación terminada no ofrece el modo voz y «Finalizar» queda inactivo', async () => {
    const usuario = montar({ sesionTerminada: true })
    const menu = await abrirMenu(usuario)
    expect(nombresDelMenu(menu)).not.toContain('Modo voz')
    expect(within(menu).getByRole('menuitem', { name: 'Finalizar conversación' })).toBeDisabled()
  })

  it('«Cómo llegaste» abre el panel, y al cerrarlo el foco vuelve al ⋮', async () => {
    const usuario = montar()
    await usuario.click(
      within(await abrirMenu(usuario)).getByRole('menuitem', { name: 'Cómo llegaste' }),
    )
    const panel = screen.getByRole('dialog', { name: 'Cómo llegaste a esta conversación' })
    expect(panel).toBeInTheDocument()
    expect(panel).toContainElement(document.activeElement as HTMLElement)

    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Cómo llegaste a esta conversación' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Más opciones' })).toHaveFocus()
  })

  it('«Cambiar el nombre» abre el campo con el nombre actual y guarda con Enter', async () => {
    const onRenombrar = vi.fn(() => Promise.resolve())
    const usuario = montar({ onRenombrar })
    await usuario.click(
      within(await abrirMenu(usuario)).getByRole('menuitem', { name: 'Cambiar el nombre' }),
    )
    const campo = screen.getByRole('textbox', { name: 'Nombre de la conversación' })
    expect(campo).toHaveValue('Lo de mi mamá')
    // El SOS sigue a la vista mientras se escribe.
    expect(screen.getByRole('button', { name: /sos/i })).toBeInTheDocument()
    await usuario.clear(campo)
    await usuario.type(campo, 'Parciales{Enter}')
    expect(onRenombrar).toHaveBeenCalledWith('Parciales')
    expect(screen.getByRole('button', { name: 'Más opciones' })).toHaveFocus()
  })

  it('sin forma de guardar, el ⋮ no ofrece renombrar', async () => {
    const usuario = montar()
    expect(nombresDelMenu(await abrirMenu(usuario))).not.toContain('Cambiar el nombre')
  })
})

describe('P04 · En escritorio no cambia nada', () => {
  it('los tres controles siguen en la barra y el ⋮ solo tiene «Finalizar»', async () => {
    const usuario = montar({ compacto: false, onRenombrar: vi.fn() })
    expect(screen.getByRole('button', { name: 'Abrir modo voz' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Ver cómo llegaste a esta conversación' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Cambiar el nombre de la conversación' }),
    ).toBeInTheDocument()
    expect(nombresDelMenu(await abrirMenu(usuario))).toEqual(['Finalizar conversación'])
  })
})

describe('DEF-16 · El punto del estado no tapa las letras del escudo', () => {
  it('en el móvil va en la esquina de arriba del escudo, no en la de abajo', () => {
    montar()
    const punto = screen.getByRole('button', { name: /pulsa para más detalle/i })
    const soporte = punto.closest('[data-punto-de-estado]') as HTMLElement
    expect(soporte).not.toBeNull()
    expect(soporte.style.top).not.toBe('')
    expect(soporte.style.bottom).toBe('')
  })
})

describe('P05 · El estado del modelo no le habla de «sesión» al estudiante', () => {
  // `vocabulario-del-estudiante.test.ts` no lo puede ver: el chip guarda las
  // dos variantes en el mismo archivo, y la del panel sí dice «Sesión activa».
  it('en el móvil y en escritorio, ni activa ni finalizada', () => {
    for (const props of [
      { compacto: true },
      { compacto: false },
      { compacto: false, sesionTerminada: true },
    ]) {
      const { unmount } = render(
        <MemoryRouter>
          <SessionHeader {...BASE} {...props} />
        </MemoryRouter>,
      )
      const nombres = [
        ...screen.getByRole('banner', { hidden: true }).querySelectorAll('[aria-label]'),
      ]
        .map((el) => el.getAttribute('aria-label') ?? '')
        .filter((n) => /mabel|finalizada/i.test(n))
      expect(nombres.length, JSON.stringify(props)).toBeGreaterThan(0)
      for (const nombre of nombres) expect(nombre, JSON.stringify(props)).not.toMatch(/sesión/i)
      unmount()
    }
  })
})
