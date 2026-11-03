import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

import ConfirmHideHistoryModal from '../ConfirmHideHistoryModal'
import Settings from '../Settings'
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
import fuenteDelDialogo from '../Settings.tsx?raw'
import fuenteDePrivacidad from '../PrivacidadSection.tsx?raw'
import fuenteDeVoz from '../VoiceSection.tsx?raw'
import fuenteDeCuenta from '../CuentaSection.tsx?raw'
import fuenteDeDatos from '../ArcoSection.tsx?raw'
import fuenteDelHistorial from '../../../hooks/useHistorialYAlcance.ts?raw'

// Ajustes ya no es un solo archivo: el diálogo, sus cuatro secciones y el hook del historial.
const fuenteAjustes = [
  fuenteDelDialogo,
  fuenteDePrivacidad,
  fuenteDeVoz,
  fuenteDeCuenta,
  fuenteDeDatos,
  fuenteDelHistorial,
].join('\n')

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
    patch: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

function montarDialogo(props: Partial<Parameters<typeof ConfirmHideHistoryModal>[0]> = {}) {
  const usuario = userEvent.setup()
  render(
    <ConfirmHideHistoryModal
      open
      scope="uso_mejora_anon"
      alApagar="soft_hide"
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
    const usuario = montarDialogo({ scope: 'solo_uso', alApagar: 'hard_delete' })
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

describe('Lo decide lo que hará el servidor, no el alcance', () => {
  it('con una versión nueva publicada no hay alcance, y el servidor oculta: no anuncia un borrado', async () => {
    const usuario = montarDialogo({ scope: null, alApagar: 'soft_hide' })
    const dialogo = screen.getByRole('dialog', { name: 'Ocultar tu historial de conversaciones' })
    expect(dialogo).toHaveTextContent('No se borran')
    expect(dialogo).not.toHaveTextContent('Se borran para siempre')
    await escribirConfirmar(usuario)
    expect(within(dialogo).getByRole('button', { name: 'Ocultar mi historial' })).toBeEnabled()
  })

  it('con el alcance viejo a la vista, si el servidor va a borrar, dice que borra', () => {
    montarDialogo({ scope: 'uso_mejora_anon', alApagar: 'hard_delete' })
    const dialogo = screen.getByRole('dialog', { name: 'Borrar tu historial de conversaciones' })
    expect(dialogo).toHaveTextContent(NO_SE_PUEDE_DESHACER)
  })

  it('sin la respuesta del servidor no deja confirmar, aunque el alcance parezca decirlo', async () => {
    const usuario = montarDialogo({ scope: 'uso_mejora_anon', alApagar: null })
    const dialogo = screen.getByRole('dialog', { name: 'Apagar el historial de conversaciones' })
    await escribirConfirmar(usuario)
    expect(within(dialogo).getByRole('button', { name: 'Apagar el historial' })).toBeDisabled()
  })
})

describe('Para un lector de pantalla', () => {
  it('lo que va a pasar es la descripción del diálogo, aunque el foco entre directo al campo', () => {
    montarDialogo({ scope: 'solo_uso', alApagar: 'hard_delete' })
    const dialogo = screen.getByRole('dialog')
    const descripcion = document.getElementById(dialogo.getAttribute('aria-describedby') ?? '')
    expect(descripcion, 'el diálogo no tiene descripción').not.toBeNull()
    expect(descripcion).toHaveTextContent(SE_BORRA_EL_HISTORIAL)
    expect(descripcion).toHaveTextContent(NO_SE_PUEDE_DESHACER)
    expect(descripcion, 'el campo no es parte de lo que se describe').not.toHaveTextContent(
      'Para confirmar',
    )
  })

  it('una región viva anuncia el resultado de la comprobación, sin montarse otra vez', () => {
    const props = {
      open: true,
      scope: null,
      onCancel: vi.fn(),
      onConfirm: vi.fn(),
      submitting: false,
    }
    const { rerender } = render(<ConfirmHideHistoryModal {...props} comprobacion="comprobando" />)
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent('Comprobando qué consentimiento aceptaste')

    rerender(<ConfirmHideHistoryModal {...props} comprobacion="lista" alApagar="hard_delete" />)

    // La misma: una región que nace con el texto no anuncia nada.
    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent(NO_SE_PUEDE_DESHACER)

    rerender(<ConfirmHideHistoryModal {...props} comprobacion="fallo" />)
    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent('No pudimos comprobar qué consentimiento aceptaste')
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

  const INTERRUPTOR = 'Guardar historial de conversaciones'

  /** El servidor responde lo que la prueba le vaya pasando, en orden; cada petición se puede soltar a mano. */
  function servidorDeAlcance() {
    const peticiones: Array<{
      responder: (datos: unknown) => void
      fallar: () => void
    }> = []
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/users/me/consent-status') {
        return new Promise((resolver, rechazar) => {
          peticiones.push({
            responder: (datos) => resolver({ data: datos }),
            fallar: () => rechazar(new Error('sin red')),
          })
        })
      }
      if (url === '/preferences/me') return Promise.resolve({ data: PREFERENCIAS })
      return Promise.resolve({ data: {} })
    }) as never)
    return peticiones
  }

  async function montarAjustes(pestana: 'privacy' | 'arco' = 'privacy') {
    const usuario = userEvent.setup()
    render(
      <MemoryRouter>
        <Settings open initialTab={pestana} onClose={vi.fn()} />
      </MemoryRouter>,
    )
    await act(async () => {
      await Promise.resolve()
    })
    return usuario
  }

  const OCULTA = { status: 'ok', scope: 'uso_mejora_anon', al_apagar_historial: 'soft_hide' }
  const BORRA = { status: 'ok', scope: 'solo_uso', al_apagar_historial: 'hard_delete' }

  it('al apagar el historial tras un fallo, pregunta otra vez y enseña la variante que toca', async () => {
    const peticiones = servidorDeAlcance()
    const usuario = await montarAjustes()
    expect(peticiones).toHaveLength(1)
    await act(async () => peticiones[0].fallar())

    await usuario.click(screen.getByRole('switch', { name: INTERRUPTOR }))
    expect(peticiones).toHaveLength(2)
    await act(async () => peticiones[1].responder(OCULTA))
    expect(
      await screen.findByRole('dialog', { name: 'Ocultar tu historial de conversaciones' }),
    ).toBeInTheDocument()
  })

  it('pregunta cada vez que se abre, y hasta que responde no deja confirmar', async () => {
    const peticiones = servidorDeAlcance()
    const usuario = await montarAjustes()
    await act(async () => peticiones[0].responder(OCULTA))

    await usuario.click(screen.getByRole('switch', { name: INTERRUPTOR }))
    expect(peticiones, 'se fio de lo que respondió al abrir Ajustes').toHaveLength(2)
    const dialogo = screen.getByRole('dialog', { name: 'Apagar el historial de conversaciones' })
    await usuario.type(within(dialogo).getByRole('textbox'), 'CONFIRMAR')
    expect(within(dialogo).getByRole('button', { name: 'Apagar el historial' })).toBeDisabled()

    await act(async () => peticiones[1].responder(BORRA))
    expect(
      screen.getByRole('dialog', { name: 'Borrar tu historial de conversaciones' }),
    ).toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    await usuario.click(screen.getByRole('switch', { name: INTERRUPTOR }))
    expect(peticiones, 'al abrirlo otra vez no volvió a preguntar').toHaveLength(3)
  })

  it('una respuesta vieja no pisa a una nueva', async () => {
    const peticiones = servidorDeAlcance()
    const usuario = await montarAjustes()

    await usuario.click(screen.getByRole('switch', { name: INTERRUPTOR }))
    expect(peticiones).toHaveLength(2)

    // La nueva dice que se borra; la vieja llega después diciendo que se conserva.
    await act(async () => peticiones[1].responder(BORRA))
    await act(async () => peticiones[0].responder(OCULTA))
    expect(
      screen.getByRole('dialog', { name: 'Borrar tu historial de conversaciones' }),
      'la respuesta vieja cambió lo que anuncia el diálogo',
    ).toBeInTheDocument()

    // Y un fallo viejo tampoco.
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    await usuario.click(screen.getByRole('switch', { name: INTERRUPTOR }))
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    await usuario.click(screen.getByRole('switch', { name: INTERRUPTOR }))
    await act(async () => peticiones[3].responder(BORRA))
    await act(async () => peticiones[2].fallar())
    expect(
      screen.getByRole('dialog', { name: 'Borrar tu historial de conversaciones' }),
    ).toBeInTheDocument()
  })

  it('una respuesta sin lo que hará el servidor es un fallo: no se deduce del alcance', async () => {
    const peticiones = servidorDeAlcance()
    const usuario = await montarAjustes()
    await usuario.click(screen.getByRole('switch', { name: INTERRUPTOR }))

    await act(async () => peticiones[1].responder({ status: 'ok', scope: 'uso_mejora_anon' }))

    const dialogo = screen.getByRole('dialog', { name: 'Apagar el historial de conversaciones' })
    expect(dialogo).toHaveTextContent('No pudimos comprobar qué consentimiento aceptaste')
  })

  it('tras reducir el alcance, lo refresca: no vuelve a ofrecer reducirlo y anuncia el borrado', async () => {
    const peticiones = servidorDeAlcance()
    const usuario = await montarAjustes('arco')
    await act(async () => peticiones[0].responder(OCULTA))

    await usuario.click(screen.getByRole('button', { name: 'Cambiar o revocar' }))
    await usuario.click(screen.getByRole('button', { name: /Reducir a «Solo para acompañarte»/ }))
    expect(apiClient.patch).toHaveBeenCalledWith('/consents/current', { action: 'reduce-scope' })
    expect(peticiones, 'no volvió a preguntar el alcance tras reducirlo').toHaveLength(2)
    await act(async () => peticiones[1].responder(BORRA))

    await usuario.click(screen.getByRole('button', { name: 'Cambiar o revocar' }))
    expect(screen.queryByRole('button', { name: /Reducir a «Solo para acompañarte»/ })).toBeNull()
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
