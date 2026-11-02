import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Settings from '../../../pages/Settings'
import { useAuthStore } from '../../../stores/authStore'
import { usePreferencesStore, type PreferencesData } from '../../../stores/preferencesStore'
// `?raw` trae la hoja como texto, como en `tokens-de-color.test.ts`.
import cssFuente from '../../../index.css?raw'

/**
 * Las pestañas de Ajustes en el móvil, en cuatro columnas (P07 del lote de D1,
 * aprobada por el PO el 2026-10-17).
 *
 * Eran píldoras en una fila que se deslizaba, y a 390 px «Mis datos» quedaba
 * cortada por el borde: había que adivinar que había más. Ahora son cuatro
 * columnas, icono encima y nombre debajo, que caben enteras a 320 px. En
 * escritorio no cambia. Lo que se ve en un navegador lo mide
 * `e2e/ajustes-navegables.spec.ts`; aquí, que el marcado y las reglas sigan
 * donde esa medida los busca.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: { scope: 'uso_mejora_anon' } })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

beforeEach(() => {
  usePreferencesStore.setState({ preferences: PREFERENCIAS, loading: false, hasPreferences: true })
  useAuthStore.setState({
    user: { id: 'u1', email: 'a@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
  })
})

/** Las reglas de Ajustes para el móvil, dentro de `@media (max-width: 768px)`. */
function reglasDelMovil() {
  const inicio = cssFuente.indexOf('/* Las cuatro pestañas de Ajustes en el móvil')
  expect(inicio, 'no está el bloque de las pestañas en index.css').toBeGreaterThan(-1)
  return cssFuente.slice(inicio, cssFuente.indexOf('.settings-content-area', inicio))
}

describe('P07 · Las pestañas de Ajustes en el móvil', () => {
  it('cada pestaña lleva el icono y el nombre, con una clase para cada uno', () => {
    render(
      <MemoryRouter>
        <Settings open onClose={vi.fn()} initialTab="privacy" />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Secciones de configuración' })
    expect(nav).toHaveClass('settings-nav-list')
    const pestanas = within(nav).getAllByRole('button')
    expect(pestanas.map((p) => p.querySelector('.settings-nav-title')?.textContent)).toEqual([
      'Cuenta',
      'Privacidad',
      'Voz',
      'Mis datos',
    ])
    for (const p of pestanas) expect(p.querySelector('.settings-nav-icono')).not.toBeNull()
  })

  it('son cuatro columnas iguales, sin desplazamiento, con el icono encima del nombre', () => {
    const css = reglasDelMovil()
    expect(css).toMatch(/grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/)
    expect(css).not.toMatch(/overflow-x:\s*auto/)
    expect(css).toMatch(/flex-direction:\s*column/)
    // Sin la descripción, que no cabe bajo el nombre.
    expect(css).toMatch(/\.settings-nav-subtitle\s*\{\s*display:\s*none/)
  })
})
