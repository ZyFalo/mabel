import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Settings from '../../../pages/Settings'
import ArcoExportModal from '../ArcoExportModal'
import ConfirmHideHistoryModal from '../ConfirmHideHistoryModal'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'
import { usePreferencesStore, type PreferencesData } from '../../../stores/preferencesStore'

/**
 * Ajustes → Mis datos, para quien lo lee (cambio `pulido-del-estudiante`).
 *
 * - DEF-04: «Ver mis datos» es lo que lee un estudiante que ejerce su derecho
 *   de acceso (Ley 1581), y enseñaba las claves internas (`display_name`,
 *   `uso_mejora_anon`), fechas ISO con microsegundos partidas a media cifra,
 *   `null` y el JSON de `accessibility` pegado. Ahora cada dato va rotulado en
 *   español; el archivo que se descarga conserva las claves, que es lo que
 *   sirve a quien lo procese.
 * - DEF-05: el diálogo de ocultar el historial imprimía `uso_mejora_anon` en
 *   una pastilla de código; ahora, el nombre que el estudiante eligió.
 * - DEF-20: dos botones se llamaban igual, «Ir a Cuenta», uno para corregir el
 *   nombre y otro para eliminar la cuenta. Un lector de pantalla los lista por
 *   su nombre, y dos iguales no se distinguen.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

beforeEach(() => {
  usePreferencesStore.setState({ preferences: PREFERENCIAS, loading: false, hasPreferences: true })
  useAuthStore.setState({
    user: { id: 'u1', email: 'camila@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
  })
  vi.mocked(apiClient.get).mockImplementation(((url: string) =>
    Promise.resolve({
      data: url === '/users/me/consent-status' ? { status: 'ok', scope: 'uso_mejora_anon' } : {},
    })) as never)
})

function montarMisDatos() {
  render(
    <MemoryRouter>
      <Settings open onClose={vi.fn()} initialTab="arco" />
    </MemoryRouter>,
  )
}

const EXPORTACION = {
  account: {
    email: 'camila@academia.umb.edu.co',
    display_name: 'Camila Rojas',
    role: 'student',
    created_at: '2026-10-17T14:05:09.123456+00:00',
  },
  consent: {
    scope: 'uso_mejora_anon',
    accepted_at: '2026-10-17T14:06:00.654321+00:00',
    revoked_at: null,
    version: '3.0',
  },
  preferences: {
    save_history: true,
    ui_language: 'es',
    tts_voice: null,
    accessibility: { voice_enabled: true, voice_mode_enabled: false, tts_enabled: true },
    checkin_enabled: false,
    preferred_chat_mode: 'chat',
  },
  usage_stats: { total_sessions: 3, total_messages: 9, total_reports: 1 },
}

describe('DEF-04 · «Ver mis datos» se lee en español', () => {
  async function abrir() {
    vi.mocked(apiClient.get).mockImplementation(((url: string) =>
      Promise.resolve({
        data: url === '/users/me/export' ? EXPORTACION : {},
      })) as never)
    render(<ArcoExportModal open onClose={vi.fn()} />)
    return screen.findByRole('dialog', { name: 'Mis datos personales' })
  }

  it('rotula cada dato y no enseña claves internas, fechas ISO ni JSON', async () => {
    const dialogo = await abrir()
    await screen.findByText('Camila Rojas')
    const texto = dialogo.textContent ?? ''
    for (const crudo of [
      'display_name',
      'uso_mejora_anon',
      'revoked_at',
      'created_at',
      'accessibility',
      'T14:05',
      '{"',
      'null',
      'true',
    ]) {
      expect(texto, `el diálogo enseña «${crudo}»`).not.toContain(crudo)
    }
  })

  it('el alcance con el nombre que el estudiante eligió, y las fechas largas', async () => {
    await abrir()
    expect(await screen.findByText('También para el estudio de la universidad')).toBeInTheDocument()
    expect(screen.getAllByText('17 de octubre de 2026').length).toBe(2)
    expect(screen.getByText('Estudiante')).toBeInTheDocument()
  })

  it('los interruptores de voz, uno por uno, con «Sí» y «No»', async () => {
    await abrir()
    const fila = (etiqueta: string) =>
      (screen.getByText(etiqueta).parentElement as HTMLElement).textContent
    await screen.findByText('Camila Rojas')
    expect(fila('Voz de Mabel')).toContain('Sí')
    expect(fila('Modo voz')).toContain('No')
    expect(fila('Mabel lee sus respuestas en el chat')).toContain('Sí')
    expect(fila('Revocado el')).toContain('—')
  })

  it('el archivo que se descarga conserva las claves', async () => {
    const blobs: Blob[] = []
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (b: Blob) => {
        blobs.push(b)
        return 'blob:prueba'
      },
      revokeObjectURL: () => {},
    })
    await abrir()
    await screen.findByText('Camila Rojas')
    screen.getByRole('button', { name: /Descargar JSON/ }).click()
    const texto = await blobs[0].text()
    expect(texto).toContain('"display_name"')
    expect(texto).toContain('"uso_mejora_anon"')
    vi.unstubAllGlobals()
  })
})

describe('DEF-05 · el diálogo de ocultar el historial nombra el alcance', () => {
  it('con su rótulo y no con el código', () => {
    render(
      <ConfirmHideHistoryModal
        open
        scope="uso_mejora_anon"
        alApagar="soft_hide"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
        submitting={false}
      />,
    )
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('También para el estudio de la universidad')
    expect(dialogo.textContent).not.toContain('uso_mejora_anon')
  })
})

describe('DEF-20 · dos botones distintos se llaman distinto', () => {
  it('«Ir a Cuenta» dice a qué va en cada fila', () => {
    montarMisDatos()
    const nombres = screen
      .getAllByRole('button', { name: /^Ir a Cuenta/ })
      .map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(nombres).toEqual([
      'Ir a Cuenta para corregir tu nombre',
      'Ir a Cuenta para eliminar tu cuenta',
    ])
  })
})
