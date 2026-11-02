import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import { useAuthStore } from '../../stores/authStore'
import { usePreferencesStore } from '../../stores/preferencesStore'
// `?raw` trae la hoja como texto, como en `tokens-de-color.test.ts`.
import cssFuente from '../../index.css?raw'

/**
 * Inicio en el móvil (P02 del lote de D1, aprobada por el PO el 2026-10-17).
 *
 * En el móvil el retrato ocupaba 244 px de alto y empujaba el saludo y el
 * compositor casi hasta el borde. Bajo 480 px el retrato baja al 72 % (137 px
 * de ancho) y las cuatro sugerencias van en una sola fila que se desliza, con
 * un fundido a la derecha mientras queda alguna por ver. El saludo, el
 * check-in, el compositor y «Cómo me siento hoy» caben en la primera pantalla
 * de un iPhone 14; lo que se ve en un navegador lo mide la matriz de la
 * decisión 51.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(), put: vi.fn() },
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

beforeEach(() => {
  usePreferencesStore.setState({
    preferences: {
      user_id: 'u1',
      save_history: true,
      ui_language: 'es',
      tts_voice: null,
      accessibility: { voice_enabled: true },
      checkin_enabled: true,
      preferred_chat_mode: 'chat',
    },
    loading: false,
    hasPreferences: true,
  })
  useAuthStore.setState({
    user: { id: 'u1', email: 'a@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
  })
})

async function montar() {
  const { default: Home } = await import('../Home')
  renderEnRuta(<Home />, { ruta: '/home' })
  await act(async () => {
    await Promise.resolve()
  })
}

/** El bloque de reglas dentro de `@media (max-width: 479px)`. */
function reglasDelMovil() {
  const inicio = cssFuente.indexOf('/* Inicio en el móvil')
  expect(inicio, 'no está el bloque de Inicio en el móvil en index.css').toBeGreaterThan(-1)
  return cssFuente.slice(inicio, cssFuente.indexOf('/* ===', inicio + 10))
}

describe('P02 · Inicio en el móvil', () => {
  it('el retrato baja al 72 % bajo 480 px', async () => {
    await montar()
    expect(document.querySelector('.inicio-retrato')).not.toBeNull()
    expect(reglasDelMovil()).toMatch(/\.inicio-retrato\s*\{\s*width:\s*137px;/)
  })

  it('las sugerencias van en una fila que se desliza', async () => {
    await montar()
    const lista = screen.getByRole('list', { name: 'Sugerencias para empezar' })
    expect(lista).toHaveClass('inicio-sugerencias')
    const css = reglasDelMovil()
    expect(css).toMatch(/flex-wrap:\s*nowrap/)
    expect(css).toMatch(/overflow-x:\s*auto/)
  })

  it('el fundido de la derecha solo está mientras queda algo por ver', async () => {
    await montar()
    const lista = screen.getByRole('list', { name: 'Sugerencias para empezar' })
    Object.defineProperty(lista, 'scrollWidth', { configurable: true, value: 600 })
    Object.defineProperty(lista, 'clientWidth', { configurable: true, value: 342 })
    Object.defineProperty(lista, 'scrollLeft', { configurable: true, writable: true, value: 0 })
    fireEvent.scroll(lista)
    expect(lista).toHaveClass('inicio-sugerencias--hay-mas')

    lista.scrollLeft = 258
    fireEvent.scroll(lista)
    expect(lista).not.toHaveClass('inicio-sugerencias--hay-mas')
  })
})
