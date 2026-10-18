import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

import ConfirmHideHistoryModal from '../ConfirmHideHistoryModal'
import Settings from '../../../pages/Settings'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'
import { usePreferencesStore, type PreferencesData } from '../../../stores/preferencesStore'
import {
  NO_SE_PUEDE_DESHACER,
  SE_BORRA_EL_HISTORIAL,
  SE_CONSERVA_TRAS_BORRAR,
} from '../../../constants/textosDelHistorial'
// `?raw` trae el archivo como texto, como en `tokens-de-color.test.ts`.
import fuenteOnboarding from '../../../pages/Onboarding.tsx?raw'
import fuenteAjustes from '../../../pages/Settings.tsx?raw'

/**
 * Apagar «Guardar historial»: el diálogo dice lo que hará el servidor (P06 del
 * lote de D1, aprobada por el PO el 2026-10-17; los textos los lee el PO antes
 * de desplegar).
 *
 * `HistoryService.apply_history_toggle_off` hace dos cosas según el
 * consentimiento: con «También para el estudio de la universidad» OCULTA las
 * conversaciones (salen de la barra lateral y la universidad las conserva);
 * con «Solo para acompañarte», las BORRA para siempre. El diálogo tenía
 * cuatro párrafos largos, entre ellos una frase sobre la interfaz («Esto es
 * así para que no parezca un cambio trivial»), remitía a borrar «cada
 * conversación desde su menú» —que deja de existir en cuanto se ocultan— y,
 * con el consentimiento aún sin comprobar, anunciaba un borrado que el
 * servidor quizá no iba a hacer.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

function montarDialogo(props: Partial<Parameters<typeof ConfirmHideHistoryModal>[0]> = {}) {
  const usuario = userEvent.setup()
  render(
    <ConfirmHideHistoryModal
      open
      scope="uso_mejora_anon"
      onCancel={vi.fn()}
      onConfirm={vi.fn()}
      submitting={false}
      {...props}
    />,
  )
  return usuario
}

async function escribirConfirmar(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.type(screen.getByRole('textbox'), 'CONFIRMAR')
}

describe('P06 · Con «También para el estudio de la universidad», se ocultan', () => {
  it('dice que salen de la barra, que la universidad las conserva y cómo borrarlas de verdad', async () => {
    const usuario = montarDialogo()
    const dialogo = screen.getByRole('dialog', { name: 'Ocultar tu historial de conversaciones' })
    const texto = dialogo.textContent ?? ''
    expect(texto).toContain('dejarán de aparecer en tu barra lateral')
    expect(texto).toContain('la universidad las conserva para el estudio')
    expect(texto).toContain('«También para el estudio de la universidad»')
    expect(texto).toContain('tus mensajes nuevos no se guardan')
    // Es de un solo sentido (`POST /users/me/history/toggle-on` no las
    // vuelve a mostrar). No promete nada de las que se empiecen con el
    // historial apagado: esas no nacen ocultas, y al encenderlo aparecen, sin
    // mensajes.
    expect(texto).toContain('las que ocultes ahora no vuelven a aparecer')
    // La vía que sigue funcionando después de ocultarlas, y borra también
    // las ocultas. «Desde su menú» ya no: ocultas, no tienen menú.
    expect(texto).toContain('«Borrar conversaciones»')
    expect(texto).not.toContain('desde su menú')
    expect(texto).not.toContain('uso_mejora_anon')
    expect(texto).not.toContain('trivial')

    await escribirConfirmar(usuario)
    expect(within(dialogo).getByRole('button', { name: 'Ocultar mi historial' })).toBeEnabled()
  })
})

describe('P06 · Con «Solo para acompañarte», se borran', () => {
  it('dice qué se borra, qué se queda y que no se puede deshacer, con las palabras ya aprobadas', async () => {
    const usuario = montarDialogo({ scope: 'solo_uso' })
    const dialogo = screen.getByRole('dialog', { name: 'Borrar tu historial de conversaciones' })
    const texto = dialogo.textContent ?? ''
    expect(texto).toContain('«Solo para acompañarte»')
    expect(texto).toContain(SE_BORRA_EL_HISTORIAL)
    expect(texto).toContain(SE_CONSERVA_TRAS_BORRAR)
    expect(texto).toContain(NO_SE_PUEDE_DESHACER)
    expect(texto).toContain('tus mensajes nuevos no se guardan')
    expect(texto).not.toContain('solo_uso')
    expect(texto).not.toContain('se ocultan')

    await escribirConfirmar(usuario)
    expect(within(dialogo).getByRole('button', { name: 'Borrar mi historial' })).toBeEnabled()
  })

  it('el texto de borrar es el mismo que el de «Borrar todas mis conversaciones», que aprobó el PO', () => {
    expect(SE_BORRA_EL_HISTORIAL).toBe(
      'Se borran para siempre todas tus conversaciones con Mabel: los mensajes, el check-in del inicio y las valoraciones.',
    )
    expect(SE_CONSERVA_TRAS_BORRAR).toBe(
      'Se quedan como están tu cuenta, tus preferencias y tu consentimiento. Los avisos de seguridad que se hayan registrado se conservan, sin la conversación.',
    )
  })
})

describe('P06 · Sin saber todavía qué consentimiento aceptó, no deja confirmar', () => {
  it('mientras se comprueba, lo dice y el botón no se activa aunque se escriba CONFIRMAR', async () => {
    const usuario = montarDialogo({ scope: null, comprobacion: 'comprobando' })
    const dialogo = screen.getByRole('dialog', { name: 'Apagar el historial de conversaciones' })
    expect(dialogo).toHaveTextContent('Comprobando qué consentimiento aceptaste')
    await escribirConfirmar(usuario)
    expect(within(dialogo).getByRole('button', { name: 'Apagar el historial' })).toBeDisabled()
  })

  it('si no se pudo comprobar, lo dice y tampoco deja confirmar', async () => {
    const usuario = montarDialogo({ scope: null, comprobacion: 'fallo' })
    const dialogo = screen.getByRole('dialog', { name: 'Apagar el historial de conversaciones' })
    expect(dialogo).toHaveTextContent('No pudimos comprobar qué consentimiento aceptaste')
    await escribirConfirmar(usuario)
    expect(within(dialogo).getByRole('button', { name: 'Apagar el historial' })).toBeDisabled()
  })
})

describe('P06 · Ajustes vuelve a preguntar el consentimiento si la primera vez falló', () => {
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
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    useAuthStore.setState({
      user: { id: 'u1', email: 'a@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
    })
  })

  it('al apagar el historial tras un fallo, pregunta otra vez y enseña la variante que toca', async () => {
    let intentos = 0
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/users/me/consent-status') {
        intentos += 1
        return intentos === 1
          ? Promise.reject(new Error('sin red'))
          : Promise.resolve({ data: { status: 'active', scope: 'uso_mejora_anon' } })
      }
      if (url === '/preferences/me') return Promise.resolve({ data: PREFERENCIAS })
      return Promise.resolve({ data: {} })
    }) as never)

    const usuario = userEvent.setup()
    render(
      <MemoryRouter>
        <Settings open initialTab="privacy" onClose={vi.fn()} />
      </MemoryRouter>,
    )
    await act(async () => {
      await Promise.resolve()
    })
    expect(intentos).toBe(1)

    await usuario.click(screen.getByRole('switch', { name: 'Guardar historial de conversaciones' }))
    expect(intentos).toBe(2)
    expect(
      await screen.findByRole('dialog', { name: 'Ocultar tu historial de conversaciones' }),
    ).toBeInTheDocument()
  })
})

describe('P06 · Los otros dos textos sobre el historial dicen lo que pasa', () => {
  it('el onboarding no promete cifrado ni habla de valoraciones de empatía', () => {
    expect(fuenteOnboarding).not.toMatch(/de forma cifrada/)
    expect(fuenteOnboarding).not.toMatch(/empathy ratings/)
    expect(fuenteOnboarding).toContain('empieza de cero si recargas o sales')
  })

  it('Ajustes no le dice a quien eligió «Solo para acompañarte» que sus conversaciones aportan al estudio', () => {
    expect(fuenteAjustes).not.toMatch(/aportan al estudio/)
  })
})
