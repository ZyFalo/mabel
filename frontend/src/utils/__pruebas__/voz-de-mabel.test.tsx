import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { crearEnunciado, elegirVoz } from '../vozDeMabel'
import useTts from '../../hooks/useTts'
import Settings from '../../components/settings/Settings'
import { usePreferencesStore } from '../../stores/preferencesStore'

/**
 * La voz de Mabel: femenina por defecto, sin selector, con una sola regla
 * (decisión 24 del PO; DEF-12, cambio `pulido-del-estudiante`).
 *
 * La elegía `getSpanishVoice`, que no distingue género —los navegadores no lo
 * exponen—: con las voces de Chrome en un Mac tomaba la primera de México, que
 * es «Eddy», y con las de Edge la primera «Online», que es «Alvaro». Y «Probar
 * voz» elegía con otra regla, así que el ejemplo no sonaba como Mabel.
 *
 * Las listas son las que dan esos navegadores (nombres y orden). La elección
 * por nombre es una heurística: en un aparato real queda sin comprobar
 * (decisión 23).
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

type Voz = { name: string; lang: string; voiceURI: string; localService: boolean; default: boolean }
const voz = (name: string, lang: string, localService = true): Voz => ({
  name,
  lang,
  voiceURI: name,
  localService,
  default: false,
})

const CHROME_EN_MAC = [
  voz('Eddy (Español (España))', 'es-ES'),
  voz('Eddy (Español (México))', 'es-MX'),
  voz('Flo (Español (España))', 'es-ES'),
  voz('Flo (Español (México))', 'es-MX'),
  voz('Grandma (Español (México))', 'es-MX'),
  voz('Grandpa (Español (México))', 'es-MX'),
  voz('Jorge', 'es-ES'),
  voz('Juan', 'es-MX'),
  voz('Mónica', 'es-ES'),
  voz('Paulina', 'es-MX'),
  voz('Reed (Español (México))', 'es-MX'),
  voz('Rocko (Español (México))', 'es-MX'),
  voz('Sandy (Español (México))', 'es-MX'),
  voz('Shelley (Español (México))', 'es-MX'),
  voz('Google español', 'es-ES', false),
  voz('Google español de Estados Unidos', 'es-US', false),
  voz('Samantha', 'en-US'),
]

const EDGE_EN_WINDOWS = [
  voz('Microsoft Helena - Spanish (Spain)', 'es-ES'),
  voz('Microsoft Laura - Spanish (Spain)', 'es-ES'),
  voz('Microsoft Pablo - Spanish (Spain)', 'es-ES'),
  voz('Microsoft Raul - Spanish (Mexico)', 'es-MX'),
  voz('Microsoft Sabina - Spanish (Mexico)', 'es-MX'),
  voz('Microsoft Alvaro Online (Natural) - Spanish (Spain)', 'es-ES', false),
  voz('Microsoft Elvira Online (Natural) - Spanish (Spain)', 'es-ES', false),
  voz('Microsoft Gonzalo Online (Natural) - Spanish (Colombia)', 'es-CO', false),
  voz('Microsoft Salome Online (Natural) - Spanish (Colombia)', 'es-CO', false),
  voz('Microsoft Dalia Online (Natural) - Spanish (Mexico)', 'es-MX', false),
  voz('Microsoft Jorge Online (Natural) - Spanish (Mexico)', 'es-MX', false),
]

const SAFARI_EN_MAC = [
  voz('Diego', 'es-AR'),
  voz('Jorge', 'es-ES'),
  voz('Juan', 'es-MX'),
  voz('Mónica', 'es-ES'),
  voz('Paulina', 'es-MX'),
]

// Chrome en Android no da nombres de persona: no hay género que adivinar.
const CHROME_EN_ANDROID = [
  voz('Español (España)', 'es-ES'),
  voz('Español (Estados Unidos)', 'es-US'),
]

const asVoces = (l: Voz[]) => l as unknown as SpeechSynthesisVoice[]

describe('elegirVoz', () => {
  it('Chrome en un Mac: una femenina de Latinoamérica, no «Eddy»', () => {
    expect(elegirVoz(asVoces(CHROME_EN_MAC))?.name).toBe('Paulina')
  })

  it('Edge en Windows: la colombiana Salome, no «Alvaro»', () => {
    expect(elegirVoz(asVoces(EDGE_EN_WINDOWS))?.name).toBe(
      'Microsoft Salome Online (Natural) - Spanish (Colombia)',
    )
  })

  it('Safari en un Mac: Paulina, aunque los nombres lleven o no tilde', () => {
    expect(elegirVoz(asVoces(SAFARI_EN_MAC))?.name).toBe('Paulina')
    const sinTilde = SAFARI_EN_MAC.filter((v) => v.name !== 'Paulina').map((v) =>
      v.name === 'Mónica' ? { ...v, name: 'Monica' } : v,
    )
    expect(elegirVoz(asVoces(sinTilde))?.name).toBe('Monica')
  })

  it('sin ningún nombre conocido, la regla de antes', () => {
    expect(elegirVoz(asVoces(CHROME_EN_ANDROID))?.name).toBe('Español (Estados Unidos)')
  })

  it('solo con masculinas conocidas, igualmente habla (no se queda en silencio)', () => {
    expect(elegirVoz(asVoces([voz('Jorge', 'es-ES'), voz('Juan', 'es-MX')]))?.name).toBe('Juan')
  })

  it('sin voces en español, ninguna: el navegador elige por el idioma', () => {
    expect(elegirVoz(asVoces([voz('Samantha', 'en-US')]))).toBeNull()
    expect(elegirVoz([])).toBeNull()
  })

  it('las robóticas (Flo, Sandy, Shelley) solo si no hay otra femenina', () => {
    const soloRoboticas = CHROME_EN_MAC.filter(
      (v) => !['Paulina', 'Mónica'].includes(v.name) && !v.name.startsWith('Google'),
    )
    expect(elegirVoz(asVoces(soloRoboticas))?.name).toMatch(/^(Flo|Sandy|Shelley)/)
  })
})

describe('una sola regla para la reproducción y para «Probar voz»', () => {
  const speak = vi.fn()

  beforeEach(() => {
    speak.mockReset()
    ;(window as unknown as { speechSynthesis: unknown }).speechSynthesis = {
      speak,
      cancel: vi.fn(),
      getVoices: () => asVoces(CHROME_EN_MAC),
      addEventListener() {},
      removeEventListener() {},
    }
  })

  it('el enunciado lleva la voz, el idioma, la velocidad y el tono de Mabel', () => {
    const e = crearEnunciado('Hola')
    expect(e.voice?.name).toBe('Paulina')
    expect(e.lang).toBe('es-CO')
    expect(e.rate).toBe(0.95)
    expect(e.pitch).toBe(1)
  })

  it('la reproducción del chat la usa', async () => {
    const { result } = renderHook(() => useTts({ muted: false }))
    act(() => {
      void result.current.playTts('Hola, soy Mabel.')
    })
    expect(speak).toHaveBeenCalled()
    expect(speak.mock.calls[0][0].voice?.name).toBe('Paulina')
  })

  it('«Probar voz» también', async () => {
    usePreferencesStore.setState({
      preferences: {
        user_id: 'u1',
        save_history: true,
        ui_language: 'es',
        tts_voice: null,
        accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
        checkin_enabled: true,
        preferred_chat_mode: 'chat',
      },
      loading: false,
      hasPreferences: true,
    })
    render(
      <MemoryRouter>
        <Settings open onClose={vi.fn()} initialTab="voice" />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: /Probar voz/ }))
    expect(speak).toHaveBeenCalled()
    const enunciado = speak.mock.calls[0][0]
    expect(enunciado.voice?.name).toBe('Paulina')
    expect(enunciado.rate).toBe(0.95)
  })
})
