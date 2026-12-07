import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import axe from 'axe-core'

import Settings from '../../components/settings/Settings'
import apiClient from '../../api/client'
import { useAuthStore } from '../../stores/authStore'
import { useChatStore } from '../../stores/chatStore'
import { useToastStore } from '../../stores/toastStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { camposConDatos, ensuciar } from '../../test/almacen-del-chat'

/**
 * «Borrar todas mis conversaciones», en Ajustes → «Mis datos»
 * (`openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, D11; el PO aprobó el texto el
 * 2026-10-17, decisión 39).
 *
 * Qué protege. `DELETE /users/me/messages` es el derecho de supresión del
 * historial (Ley 1581/2012, art. 8 lit. e) y existía sin ninguna interfaz,
 * aunque tres documentos decían que sí tenía botón. Ahora hay una fila en
 * «Mis datos» que abre un diálogo. Tres cosas no pueden fallar:
 *
 * 1. **El diálogo dice la verdad antes de pedir nada**: qué se borra, qué se
 *    conserva y que no se puede deshacer (Decreto 1377/2013, art. 5, y el
 *    principio 1 de `DATA_RETENTION_POLICY.md`).
 * 2. **No se borra sin escribir CONFIRMAR**, exacto.
 * 3. **Tras borrar queda limpio lo que el navegador guardó** (la caché del
 *    historial y el chat en memoria), se avisa de cuántas fueron y se vuelve a
 *    Inicio.
 *
 * El cliente de la API se sustituye (como en `vistas-de-sesion`): aquí se mira
 * qué pide la interfaz, no cómo responde el servidor, que tiene su propia
 * batería (`backend/tests/test_supresion_del_historial.py`). La costura
 * completa está en `e2e/supresion-del-historial.spec.ts`.
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

// El texto que aprobó el PO. Cada frase se comprueba por separado: el diálogo
// las reparte en párrafos, y lo que importa es que estén todas y con estas
// palabras.
const TITULO = 'Borrar todas tus conversaciones'
const SE_BORRA =
  'Se borran para siempre todas tus conversaciones con Mabel: los mensajes, el check-in del inicio y las valoraciones.'
const SE_CONSERVA =
  'Se quedan como están tu cuenta, tus preferencias y tu consentimiento. Los avisos de seguridad que se hayan registrado se conservan, sin la conversación.'
const IRREVERSIBLE = 'No se puede deshacer.'
const CAMPO = 'Escribe CONFIRMAR para continuar'

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

const SESION = {
  id: 's1',
  started_at: '2026-10-17T17:58:00Z',
  ended_at: null,
  topic_hint: 'Parciales',
  checkin_opt_in: true,
  checkin_completed_at: '2026-10-17T17:59:00Z',
  avatar_used: false,
}

/**
 * Llegó a Inicio. La espera es larga a propósito: la suite corre en paralelo y
 * el segundo por defecto de Testing Library se queda corto cuando la máquina
 * está cargada (cuatro fallos por eso en una corrida con carga media de 35).
 */
const aInicio = () => screen.findByText('Pantalla de inicio', {}, { timeout: 15_000 })

function normalizado(texto: string | null) {
  return (texto ?? '').replace(/\s+/g, ' ').trim()
}

/** Ajustes abierto en «Mis datos», con una pantalla de Inicio a la que volver. */
function montar(alCerrarAjustes = vi.fn()) {
  render(
    <MemoryRouter initialEntries={['/session/s1/chat']}>
      <Routes>
        <Route
          path="/session/s1/chat"
          element={<Settings open onClose={alCerrarAjustes} initialTab="arco" />}
        />
        <Route path="/home" element={<p>Pantalla de inicio</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return alCerrarAjustes
}

async function abrirElDialogo() {
  await userEvent.click(screen.getByRole('button', { name: 'Borrar conversaciones' }))
  return screen.findByRole('dialog', { name: TITULO }, { timeout: 15_000 })
}

async function borrar(dialogo: HTMLElement) {
  await userEvent.type(within(dialogo).getByLabelText(CAMPO), 'CONFIRMAR')
  await userEvent.click(within(dialogo).getByRole('button', { name: 'Borrar todo' }))
}

/** Las cachés del navegador que quedan vivas, y las que se borraron. */
function ponerCaches(nombres: string[]) {
  const vivas = new Set(nombres)
  vi.stubGlobal('caches', { delete: vi.fn(async (n: string) => vivas.delete(n)) })
  return vivas
}

describe('Ajustes → Mis datos → Borrar todas mis conversaciones', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(apiClient.get).mockImplementation((() => Promise.resolve({ data: {} })) as never)
    vi.mocked(apiClient.delete).mockReset()
    useAuthStore.setState({
      token: 't',
      user: {
        id: 'u1',
        email: 'ana@academia.umb.edu.co',
        display_name: 'Ana',
        role: 'student',
      },
      isAuthenticated: true,
    })
    useToastStore.setState({ toasts: [] })
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    // Todos los campos del almacén con datos (los que tenga el día que se corra
    // la prueba), y encima una conversación de verdad.
    ensuciar()
    useChatStore.setState({
      sessions: [SESION, { ...SESION, id: 's2' }],
      currentSession: SESION,
      messages: [{ id: 'm1', role: 'user', content: 'hola', created_at: '2026-10-17T18:00:00Z' }],
      messagesSessionId: 's1',
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('«Mis datos» ofrece la fila, con el mismo patrón que las demás', async () => {
    montar()

    const fila = screen.getByText('Borrar todas mis conversaciones')
    expect(fila).toBeVisible()
    // Una fila de Ajustes: etiqueta a la izquierda, botón a la derecha.
    const filaCompleta = fila.closest('.ajustes-fila')
    expect(filaCompleta, 'no es una fila de Ajustes (SettingsRow)').not.toBeNull()
    expect(
      within(filaCompleta as HTMLElement).getByRole('button', { name: 'Borrar conversaciones' }),
    ).toBeVisible()
    // Y sin tocar nada hasta que se pulse.
    expect(apiClient.delete).not.toHaveBeenCalled()
  })

  it('el diálogo dice qué se borra y qué se conserva', async () => {
    montar()

    const dialogo = await abrirElDialogo()

    const texto = normalizado(dialogo.textContent)
    expect(texto, 'no dice qué se borra').toContain(SE_BORRA)
    expect(texto, 'no dice qué se conserva').toContain(SE_CONSERVA)
    expect(texto, 'no avisa de que es irreversible').toContain(IRREVERSIBLE)
    // En ese orden: primero lo que se pierde, después lo que queda.
    expect(texto.indexOf(SE_BORRA)).toBeLessThan(texto.indexOf(SE_CONSERVA))
    expect(texto.indexOf(SE_CONSERVA)).toBeLessThan(texto.indexOf(IRREVERSIBLE))
    // La descripción del diálogo es ese texto: un lector de pantalla lo lee al abrirlo.
    const descripcion = dialogo.getAttribute('aria-describedby')
    expect(descripcion, 'el diálogo no apunta a su descripción').toBeTruthy()
    expect(
      normalizado(document.getElementById(descripcion as string)?.textContent ?? ''),
    ).toContain(SE_BORRA)
    // Con el botón de borrar apagado y los dos botones que pidió el PO.
    expect(within(dialogo).getByRole('button', { name: 'Borrar todo' })).toBeDisabled()
    expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeEnabled()
    expect(apiClient.delete).not.toHaveBeenCalled()
  })

  it('el diálogo no tiene violaciones de accesibilidad', async () => {
    montar()
    const dialogo = await abrirElDialogo()

    const r = await axe.run(dialogo, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
      },
      // jsdom no resuelve variables CSS: el contraste se mide en el navegador
      // (`e2e/supresion-del-historial.spec.ts`).
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    })

    expect(
      r.violations.map((v) => `${v.id}: ${v.help}`),
      'el diálogo tiene problemas de accesibilidad',
    ).toEqual([])
  })

  it('no se puede borrar sin escribir CONFIRMAR', async () => {
    montar()
    const dialogo = await abrirElDialogo()
    const campo = within(dialogo).getByLabelText(CAMPO)
    const boton = within(dialogo).getByRole('button', { name: 'Borrar todo' })

    // Lo que se parece y no es: minúsculas, la palabra de borrar la cuenta,
    // incompleta, con espacios de más.
    for (const intento of ['confirmar', 'ELIMINAR', 'CONFIRMA', ' CONFIRMAR', 'CONFIRMAR ']) {
      await userEvent.clear(campo)
      await userEvent.type(campo, intento)
      expect(boton, `«${intento}» habilitó el botón de borrar`).toBeDisabled()
    }
    await userEvent.click(boton)
    expect(apiClient.delete, 'salió una petición sin la palabra exacta').not.toHaveBeenCalled()

    await userEvent.clear(campo)
    await userEvent.type(campo, 'CONFIRMAR')
    expect(boton).toBeEnabled()
  })

  it('tras borrar se vacía la caché de la API', async () => {
    const vivas = ponerCaches(['mabel-sessions-history', 'mabel-google-fonts'])
    vi.mocked(apiClient.delete).mockResolvedValue({
      data: { affected_sessions: 3, deleted_messages: 7 },
    } as never)
    const alCerrarAjustes = montar()
    const dialogo = await abrirElDialogo()

    await borrar(dialogo)

    // La petición lleva la palabra exacta, que el servidor exige.
    expect(apiClient.delete).toHaveBeenCalledWith('/users/me/messages', {
      data: { confirmation: 'CONFIRMAR' },
    })
    expect(await aInicio(), 'no volvió a Inicio').toBeVisible()
    expect(
      vivas.has('mabel-sessions-history'),
      'el historial siguió en la caché del navegador',
    ).toBe(false)
    expect(vivas.has('mabel-google-fonts'), 'se borró una caché que no es de la API').toBe(true)
    // El chat en memoria queda como al entrar sin conversaciones: todos sus
    // campos, no los que esta prueba conozca. Solo sobreviven la preferencia de
    // guardar historial, que no es de ninguna conversación, y si el panel SOS
    // está abierto, que sigue igual (2026-12-07).
    expect(
      camposConDatos(['saveHistoryEnabled', 'sosOpen']),
      'estos campos del chat en memoria siguen con datos de lo que se borró',
    ).toEqual([])
    // Avisa de cuántas y cierra Ajustes.
    expect(useToastStore.getState().toasts.map((t) => [t.type, t.message])).toEqual([
      ['success', 'Se borraron 3 conversaciones.'],
    ])
    expect(alCerrarAjustes).toHaveBeenCalled()
  })

  it.each([
    [1, 'Se borró 1 conversación.'],
    [0, 'No había conversaciones que borrar.'],
  ])('cuando se borran %i, el aviso concuerda', async (n, aviso) => {
    vi.mocked(apiClient.delete).mockResolvedValue({
      data: { affected_sessions: n, deleted_messages: n * 4 },
    } as never)
    montar()
    const dialogo = await abrirElDialogo()

    await borrar(dialogo)

    await aInicio()
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([aviso])
  })

  it('si el servidor no la borra, no se limpia nada y se puede reintentar', async () => {
    const vivas = ponerCaches(['mabel-sessions-history'])
    vi.mocked(apiClient.delete).mockRejectedValue(new Error('Network Error'))
    const alCerrarAjustes = montar()
    const dialogo = await abrirElDialogo()

    await borrar(dialogo)

    await waitFor(() =>
      expect(useToastStore.getState().toasts.some((t) => t.type === 'error')).toBe(true),
    )
    expect(screen.queryByText('Pantalla de inicio')).toBeNull()
    expect(alCerrarAjustes).not.toHaveBeenCalled()
    // Lo que no se borró en el servidor no se borra del navegador ni de la memoria.
    expect(vivas.has('mabel-sessions-history')).toBe(true)
    expect(useChatStore.getState().sessions).toHaveLength(2)
    expect(camposConDatos(['saveHistoryEnabled', 'sosOpen'])).not.toEqual([])
    // El diálogo sigue ahí, con la palabra escrita, para reintentar.
    expect(within(dialogo).getByRole('button', { name: 'Borrar todo' })).toBeEnabled()
  })

  it('mientras borra no se puede cerrar, y Cancelar y Escape cierran sin borrar', async () => {
    let terminar: (valor: unknown) => void = () => undefined
    vi.mocked(apiClient.delete).mockImplementation(
      (() => new Promise((resolver) => (terminar = resolver))) as never,
    )
    montar()
    let dialogo = await abrirElDialogo()

    // Cancelar antes de confirmar: no sale ninguna petición.
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog', { name: TITULO })).toBeNull()
    expect(apiClient.delete).not.toHaveBeenCalled()

    // Escape también cierra, y al volver a abrirlo la palabra no quedó escrita.
    dialogo = await abrirElDialogo()
    await userEvent.type(within(dialogo).getByLabelText(CAMPO), 'CONFIRMAR')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: TITULO })).toBeNull()
    dialogo = await abrirElDialogo()
    expect(within(dialogo).getByLabelText(CAMPO)).toHaveValue('')

    // A media petición no se cierra: la persona no sabría si se borró o no.
    await borrar(dialogo)
    expect(
      await within(dialogo).findByRole('button', { name: 'Borrando…' }, { timeout: 15_000 }),
    ).toBeDisabled()
    expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: TITULO })).toBeInTheDocument()

    await act(async () => terminar({ data: { affected_sessions: 2, deleted_messages: 5 } }))
    await aInicio()
  })
})
