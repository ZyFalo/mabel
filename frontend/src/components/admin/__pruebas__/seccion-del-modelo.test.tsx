import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import SeccionDelModelo, { type FichaDelMotor, type InfoDelModelo } from '../SeccionDelModelo'
import apiClient from '../../../api/client'
import { useToastStore } from '../../../stores/toastStore'
import { violacionesDeAccesibilidad } from '../../../test/render'

/**
 * La sección «Modelo de lenguaje» de Configuración (cambio `motores-declarados`).
 *
 * Qué protege. Cada motor es una ficha declarada en el servidor
 * (`backend/app/services/llm/motores.py`), y el cliente no conoce ninguno: lo
 * que enseña y lo que manda al cambiar de motor sale de `GET /admin/llm-info`.
 * Hasta el 2026-10-17 la sección tenía los dos motores escritos a mano —dos
 * botones fijos y un `window.confirm` con el texto de uno de ellos—, y añadir un
 * tercero obligaba a tocar el cliente. Aquí se vigila que:
 *
 * - pinte los motores que manda el servidor, con nombres que el cliente no podría
 *   conocer, y diga cuál responde;
 * - enseñe la ficha entera del activo, con la variable de entorno de cada valor;
 * - al elegir otro mande su id, y si su ficha declara un aviso, pregunte antes;
 * - pruebe la conexión por la ruta de ahora, y avise si la última prueba fue
 *   contra otro modelo;
 * - y no tenga violaciones de accesibilidad.
 *
 * Que el servidor solo acepte motores declarados lo vigila
 * `backend/tests/test_motores_declarados.py`.
 */

vi.mock('../../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}))

const pedir = vi.mocked(apiClient.get)
const cambiar = vi.mocked(apiClient.patch)
const probarConexion = vi.mocked(apiClient.post)

function ficha(cambios: Partial<FichaDelMotor>): FichaDelMotor {
  return {
    id: 'motor_zeta',
    name: 'Motor Zeta de prueba',
    description: 'Un servidor compatible que solo existe en esta prueba.',
    active: false,
    adapter: 'compatible_con_openai',
    adapter_label: 'Compatible con la API de OpenAI',
    base_url: 'https://zeta.ejemplo/v1',
    base_url_env: 'LLM_BASE_URL',
    model: 'zeta-7b-q4',
    model_env: 'LLM_MODEL',
    api_key_env: ['LLM_API_KEY'],
    api_key_source: 'LLM_API_KEY',
    api_key_masked: '●●●●●●a8f7',
    api_key_configured: true,
    timeout_ms: 180000,
    timeout_env: 'LLM_TIMEOUT_MS',
    cold_start_deadline_s: 225,
    max_tokens: 1000,
    title_max_tokens: 64,
    context_window: 8192,
    context_margin: 256,
    input_budget: 6936,
    reasoning_off: { chat_template_kwargs: { enable_thinking: false } },
    fixed_prompt: true,
    system_prompt: 'Te llamas Mabel. Prompt de prueba.',
    health_url: 'https://zeta.ejemplo/v1/models',
    banned_families: ['zeta'],
    banned_companies: ['zetacorp'],
    warning_on_select: null,
    missing: null,
    ...cambios,
  }
}

const ZETA = ficha({ active: true })
const OMEGA = ficha({
  id: 'motor_omega',
  name: 'Omega en la nube',
  description: 'Otro motor de prueba, de un tercero.',
  active: false,
  adapter: 'sdk_propio',
  adapter_label: 'SDK de su proveedor',
  base_url: null,
  base_url_env: null,
  model: 'omega-pro',
  model_env: 'OMEGA_MODEL',
  api_key_env: ['OMEGA_API_KEY'],
  api_key_source: 'OMEGA_API_KEY',
  fixed_prompt: false,
  reasoning_off: null,
  max_tokens: null,
  title_max_tokens: null,
  context_window: null,
  context_margin: null,
  input_budget: null,
  cold_start_deadline_s: null,
  warning_on_select: 'Con Omega, los mensajes salen hacia un tercero.',
})
const LIBRE = ficha({
  id: 'motor_libre',
  name: 'Libre local',
  description: 'Un motor local, sin aviso.',
  active: false,
  api_key_env: [],
  api_key_source: null,
  api_key_configured: false,
  api_key_masked: '(no configurada)',
})

function info(cambios: Partial<InfoDelModelo> = {}): InfoDelModelo {
  return {
    provider: 'motor_zeta',
    base_url: 'https://zeta.ejemplo/v1',
    model: 'zeta-7b-q4',
    api_key_masked: '●●●●●●a8f7',
    api_key_configured: true,
    timeout_ms: 180000,
    last_test: null,
    engines: [ZETA, OMEGA, LIBRE],
    ...cambios,
  }
}

function responder(datos: InfoDelModelo) {
  pedir.mockImplementation((ruta: string) => {
    if (ruta === '/admin/llm-info') return Promise.resolve({ data: datos })
    return Promise.reject(new Error(`ruta inesperada: ${ruta}`))
  })
}

async function abrir(datos = info()) {
  responder(datos)
  const montado = render(<SeccionDelModelo />)
  await screen.findByRole('list', { name: 'Motores declarados' })
  return montado
}

function tarjeta(nombre: string): HTMLElement {
  const item = screen
    .getAllByRole('listitem')
    .find((li) => within(li).queryByRole('heading', { name: nombre }))
  if (!item) throw new Error(`no hay tarjeta para ${nombre}`)
  return item
}

describe('La sección «Modelo de lenguaje»', () => {
  beforeEach(() => {
    pedir.mockReset()
    cambiar.mockReset()
    probarConexion.mockReset()
    cambiar.mockResolvedValue({ data: {} })
    useToastStore.setState({ toasts: [] })
  })

  afterEach(() => cleanup())

  it('pinta los motores que declara el servidor', async () => {
    await abrir()

    const lista = screen.getByRole('list', { name: 'Motores declarados' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3)
    for (const nombre of ['Motor Zeta de prueba', 'Omega en la nube', 'Libre local']) {
      expect(within(lista).getByRole('heading', { name: nombre })).toBeInTheDocument()
    }
    // Cuál responde: el filo y la píldora en la suya, y ningún botón para activarla.
    const activa = tarjeta('Motor Zeta de prueba')
    expect(activa).toHaveAttribute('aria-current', 'true')
    expect(within(activa).getByText('Responde ahora')).toBeInTheDocument()
    expect(within(activa).queryByRole('button')).toBeNull()
    expect(within(tarjeta('Omega en la nube')).queryByText('Responde ahora')).toBeNull()
    expect(within(tarjeta('Libre local')).getByText(/no pide clave/)).toBeInTheDocument()
  })

  it('enseña la ficha entera del activo, con la variable de cada valor', async () => {
    await abrir()

    const fichaDelActivo = screen.getByRole('region', {
      name: 'Ficha del motor activo: Motor Zeta de prueba',
    })
    for (const texto of [
      'zeta-7b-q4',
      'https://zeta.ejemplo/v1',
      '●●●●●●a8f7',
      '180.000 ms',
      'Se espera hasta 225 s mientras el servidor carga el modelo.',
      '1.000 fichas por respuesta · 64 para el título',
      '8.192 fichas: lo que se manda se recorta a 6.936 (margen de 256)',
      '{"chat_template_kwargs":{"enable_thinking":false}}',
      'zetacorp',
    ]) {
      expect(within(fichaDelActivo).getByText(texto, { exact: false })).toBeInTheDocument()
    }
    for (const variable of ['LLM_MODEL', 'LLM_BASE_URL', 'LLM_API_KEY', 'LLM_TIMEOUT_MS']) {
      expect(within(fichaDelActivo).getByText(variable)).toBeInTheDocument()
    }
    expect(within(fichaDelActivo).getByText(/Fijo: es el del entrenamiento/)).toBeInTheDocument()
    expect(
      within(fichaDelActivo).getByText('Te llamas Mabel. Prompt de prueba.'),
    ).toBeInTheDocument()
  })

  it('al elegir un motor manda su id', async () => {
    const usuario = userEvent.setup()
    await abrir()

    await usuario.click(
      within(tarjeta('Libre local')).getByRole('button', { name: 'Activar «Libre local»' }),
    )

    await waitFor(() =>
      expect(cambiar).toHaveBeenCalledWith('/admin/config/llm_provider_active', {
        value: 'motor_libre',
      }),
    )
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((t) => t.message)).toContain(
        'Motor activo: Libre local. Aplica al próximo mensaje.',
      ),
    )
    // Después recarga la información, para enseñar la ficha nueva.
    expect(pedir.mock.calls.filter(([ruta]) => ruta === '/admin/llm-info')).toHaveLength(2)
  })

  it('un motor con aviso pregunta antes de activarse', async () => {
    const usuario = userEvent.setup()
    await abrir()
    const boton = within(tarjeta('Omega en la nube')).getByRole('button', {
      name: 'Activar «Omega en la nube»',
    })

    await usuario.click(boton)
    const dialogo = await screen.findByRole('dialog', { name: '¿Activar «Omega en la nube»?' })
    expect(dialogo).toHaveTextContent('Con Omega, los mensajes salen hacia un tercero.')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cancelar' }))
    expect(cambiar).not.toHaveBeenCalled()

    await usuario.click(boton)
    await usuario.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Activar' }),
    )
    await waitFor(() =>
      expect(cambiar).toHaveBeenCalledWith('/admin/config/llm_provider_active', {
        value: 'motor_omega',
      }),
    )
  })

  it('prueba la conexión del motor activo, y avisa si la última fue contra otro modelo', async () => {
    const usuario = userEvent.setup()
    await abrir(
      info({
        last_test: {
          at: new Date().toISOString(),
          ok: true,
          latency_ms: 812,
          model: 'un-modelo-de-antes',
          error: null,
        },
      }),
    )
    expect(screen.getByText(/La última prueba fue contra/)).toHaveTextContent('un-modelo-de-antes')
    probarConexion.mockResolvedValue({
      data: {
        ok: true,
        latency_ms: 640,
        model: 'zeta-7b-q4',
        last_test: {
          at: new Date().toISOString(),
          ok: true,
          latency_ms: 640,
          model: 'zeta-7b-q4',
          error: null,
        },
      },
    })

    await usuario.click(screen.getByRole('button', { name: 'Probar conexión' }))

    await waitFor(() => expect(probarConexion).toHaveBeenCalledWith('/admin/config/llm/test'))
    await waitFor(() => expect(screen.queryByText(/La última prueba fue contra/)).toBeNull())
    expect(screen.getByText('Última prueba: correcta')).toBeInTheDocument()
  })

  it('si la información no carga, lo dice y deja reintentar', async () => {
    const usuario = userEvent.setup()
    pedir.mockRejectedValueOnce(new Error('caído'))
    render(<SeccionDelModelo />)

    const alerta = await screen.findByRole('alert')
    expect(alerta).toHaveTextContent('No se pudo cargar la información del modelo.')
    responder(info())
    await usuario.click(within(alerta).getByRole('button', { name: 'Reintentar' }))

    expect(await screen.findByRole('list', { name: 'Motores declarados' })).toBeInTheDocument()
  })

  it('no tiene violaciones de accesibilidad', async () => {
    const { container } = await abrir()

    expect(await violacionesDeAccesibilidad(container)).toEqual([])
  })
})
