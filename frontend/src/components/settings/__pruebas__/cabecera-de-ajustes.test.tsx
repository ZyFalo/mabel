import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Settings from '../Settings'
import { TEXTO_DE_SECCION } from '../textosDeAjustes'
import { useAuthStore } from '../../../stores/authStore'
import { usePreferencesStore, type PreferencesData } from '../../../stores/preferencesStore'
// `?raw` trae las hojas como texto, como en `pestanas-en-el-movil.test.tsx`.
import cssAjustes from '../primitives/settings.css?raw'
import cssGlobal from '../../../index.css?raw'

/**
 * La cabecera de Ajustes y el resumen de la cuenta (por decisión del equipo de desarrollo, 2026-12-02).
 *
 * Antes la cabecera del contenido era una miga de pan «Ajustes / Cuenta» que
 * repetía lo que ya decían el menú y el título de la sección, y no medía lo
 * mismo que la del menú (62 px frente a 60), así que sus líneas no se
 * alineaban. Ahora lleva el título y la descripción de la sección, las dos
 * cabeceras miden 84 px en escritorio y el menú termina con un resumen de la
 * cuenta. En el móvil la cabecera del contenido no se muestra y el título va
 * arriba de la sección. Los textos salen de `TEXTO_DE_SECCION`, una sola fuente.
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
    user: { id: 'u1', email: 'camila@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
  })
})

function abrir(pestana: 'account' | 'privacy' | 'voice' | 'arco' = 'account') {
  render(
    <MemoryRouter>
      <Settings open onClose={vi.fn()} initialTab={pestana} />
    </MemoryRouter>,
  )
  return document.querySelector('.settings-content-header') as HTMLElement
}

describe('Opción B · la cabecera de Ajustes', () => {
  it('lleva el título y la descripción de la sección abierta, y no la miga de pan', () => {
    const cabecera = abrir('account')
    expect(cabecera).not.toBeNull()
    expect(within(cabecera).getByRole('heading', { level: 2 })).toHaveTextContent('Cuenta')
    expect(cabecera).toHaveTextContent(TEXTO_DE_SECCION.account.descripcion)
    expect(cabecera.textContent).not.toMatch(/Ajustes\s*\/\s*Cuenta/)
    expect(document.querySelector('.settings-breadcrumb-header')).toBeNull()
    // La × sigue en la cabecera.
    expect(within(cabecera).getByRole('button')).toBeInTheDocument()
  })

  it('cambia con la pestaña', () => {
    const cabecera = abrir('account')
    const nav = screen.getByRole('navigation', { name: 'Secciones de configuración' })
    fireEvent.click(within(nav).getByRole('button', { name: /^Privacidad/ }))
    expect(within(cabecera).getByRole('heading', { level: 2 })).toHaveTextContent('Privacidad')
    expect(cabecera).toHaveTextContent(TEXTO_DE_SECCION.privacy.descripcion)
  })

  it.each(['account', 'privacy', 'voice', 'arco'] as const)(
    'el título que se ve en el móvil (%s) sale de la misma fuente que la cabecera',
    (pestana) => {
      abrir(pestana)
      const copia = document.querySelector('.ajustes-encabezado-seccion') as HTMLElement
      expect(copia).not.toBeNull()
      expect(copia.querySelector('h2')).toHaveTextContent(TEXTO_DE_SECCION[pestana].titulo)
      expect(copia.querySelector('p')).toHaveTextContent(TEXTO_DE_SECCION[pestana].descripcion)
    },
  )

  it('en escritorio las dos cabeceras miden lo mismo y la copia del título se oculta', () => {
    const inicio = cssAjustes.indexOf('@media (width > 768px)')
    expect(inicio, 'el bloque de escritorio usa el complemento exacto del móvil').toBeGreaterThan(
      -1,
    )
    const escritorio = cssAjustes.slice(inicio, cssAjustes.indexOf('\n}\n', inicio))
    expect(escritorio).toMatch(
      /\.settings-sidebar-header,\s*\.settings-content-header\s*\{\s*min-height:\s*84px/,
    )
    expect(escritorio).toMatch(/\.ajustes-encabezado-seccion\s*\{\s*display:\s*none/)
    // El degradado del pie, solo en escritorio: en el móvil el relleno inferior es menor.
    expect(escritorio).toMatch(/\.settings-content-area::after/)
    expect(cssAjustes.match(/\.settings-content-area::after/g)).toHaveLength(1)
    // Ningún bloque `min-width: 769px`: dejaba un hueco a anchos fraccionarios.
    expect(cssAjustes).not.toMatch(/@media\s*\(min-width:\s*769px\)/)
  })

  it('en el móvil la cabecera del contenido no se muestra', () => {
    expect(cssGlobal).toMatch(/\.settings-content-header\s*\{\s*display:\s*none\s*!important/)
    expect(cssGlobal).not.toMatch(/settings-breadcrumb-header/)
  })
})

describe('Opción B · el resumen de la cuenta', () => {
  it('muestra las iniciales, el nombre y el correo de quien tiene la sesión', () => {
    abrir('voice')
    const resumen = document.querySelector('.ajustes-resumen-cuenta') as HTMLElement
    expect(resumen).not.toBeNull()
    expect(resumen).toHaveTextContent('CR')
    expect(resumen).toHaveTextContent('Camila Rojas')
    expect(resumen).toHaveTextContent('camila@academia.umb.edu.co')
  })

  it('en el móvil no se muestra', () => {
    expect(cssAjustes).toMatch(
      /@media \(max-width: 768px\)\s*\{\s*\.ajustes-resumen-cuenta\s*\{\s*display:\s*none/,
    )
  })
})
