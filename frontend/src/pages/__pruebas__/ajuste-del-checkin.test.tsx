import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderEnRuta } from '../../test/render'

/**
 * El estudiante puede volver sobre su check-in.
 *
 * Hasta el 2026-09-20 el check-in era definitivo: quien marcaba mal su
 * ánimo se quedaba con ese dato toda la conversación, y el servidor
 * respondía 409 a cualquier corrección. Lo que faltaba no era el
 * formulario —vivía en `/session/:id/checkin` desde siempre— sino una
 * puerta que llevara hasta él y un servidor que dejara reescribir.
 *
 * Las dos mitades se prueban juntas porque son una sola funcionalidad:
 * de nada sirve la puerta si el formulario abre vacío, ni el formulario
 * si nadie puede llegar.
 *
 * Lo que más importa de aquí es la precarga. `buildPayload` escribe solo
 * lo que hay en el estado, así que un formulario que abriera en blanco
 * no sería «ajustar»: corregir únicamente el ánimo borraría sueño,
 * enfoque y nota sin que el estudiante los tocara.
 */

const { navegar } = vi.hoisted(() => ({ navegar: vi.fn() }))

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useNavigate: () => navegar,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

import apiClient from '../../api/client'

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

const PAYLOAD = {
  mood: 8,
  energy: 2,
  sleep_quality: 'regular',
  focus: ['Estudio'],
  note: 'semana de parciales',
}

const SESION = {
  id: 's1',
  started_at: '2026-09-20T08:00:00Z',
  ended_at: null,
  checkin_opt_in: true,
  checkin_payload: PAYLOAD,
  checkin_completed_at: '2026-09-20T08:01:00Z',
}

describe('Ajustar el check-in', () => {
  beforeEach(() => {
    navegar.mockClear()
  })

  describe('La puerta: el panel del chat', () => {
    async function montarPanel(props: Record<string, unknown>) {
      const { default: CheckinContextPopover } =
        await import('../../components/chat/CheckinContextPopover')
      const usuario = userEvent.setup()
      renderEnRuta(<CheckinContextPopover {...props} />, { ruta: '/session/s1/chat' })
      await usuario.click(screen.getByRole('button', { name: /ver cómo llegaste/i }))
      return usuario
    }

    it('el disparador dice de qué va, sin abrirlo', async () => {
      await montarPanel({
        payload: PAYLOAD,
        completedAt: SESION.checkin_completed_at,
        sessionId: 's1',
      })
      // El nombre accesible es lo único del ícono que un lector de
      // pantalla transmite: «Info» no decía que detrás hay un estado de
      // ánimo.
      expect(screen.getByRole('button', { name: /ver cómo llegaste/i })).toBeInTheDocument()
    })

    it('ofrece ajustar y lleva al formulario de esa sesión', async () => {
      const usuario = await montarPanel({
        payload: PAYLOAD,
        completedAt: SESION.checkin_completed_at,
        sessionId: 's1',
      })

      await usuario.click(screen.getByRole('button', { name: 'Ajustar' }))

      expect(navegar).toHaveBeenCalledWith('/session/s1/checkin')
    })

    it('sin sesión no ofrece ajustar, porque no hay a dónde ir', async () => {
      await montarPanel({
        payload: PAYLOAD,
        completedAt: SESION.checkin_completed_at,
        sessionId: null,
      })

      expect(screen.queryByRole('button', { name: 'Ajustar' })).not.toBeInTheDocument()
    })

    it('si la sesión empezó sin check-in, no hay nada que ajustar', async () => {
      await montarPanel({ payload: null, completedAt: null, sessionId: 's1' })

      expect(screen.queryByRole('button', { name: 'Ajustar' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /activar check-in/i })).toBeInTheDocument()
    })

    it('una sesión que empezó sin check-in puede responderlo ahora', async () => {
      // Hasta el 2026-09-20 esta rama solo ofrecía «Activar check-in en
      // Ajustes», que arregla las PRÓXIMAS conversaciones y no la que el
      // estudiante tiene delante. Quedaba sin salida justo quien más la
      // necesitaba: el 36 % que no llega a responderlo.
      const usuario = await montarPanel({ payload: null, completedAt: null, sessionId: 's1' })

      await usuario.click(screen.getByRole('button', { name: 'Responder ahora' }))

      expect(navegar).toHaveBeenCalledWith('/session/s1/checkin')
    })

    it('sin sesión tampoco se ofrece responder ahora', async () => {
      await montarPanel({ payload: null, completedAt: null, sessionId: null })

      expect(screen.queryByRole('button', { name: 'Responder ahora' })).not.toBeInTheDocument()
      // El enlace a Ajustes sí sigue: no depende de qué conversación sea.
      expect(screen.getByRole('button', { name: /activar check-in/i })).toBeInTheDocument()
    })
  })

  describe('El formulario, cuando se llega a corregir', () => {
    async function montarFormulario(respuesta: () => Promise<unknown>) {
      vi.mocked(apiClient.get).mockImplementation(((url: string) => {
        if (url === '/sessions/s1') return respuesta()
        return Promise.resolve({ data: {} })
      }) as never)
      const { default: CheckIn } = await import('../CheckIn')
      const r = renderEnRuta(<CheckIn />, {
        ruta: '/session/s1/checkin',
        patron: '/session/:id/checkin',
      })
      await esperar()
      await esperar()
      return r
    }

    it('llega con lo que el estudiante ya había respondido', async () => {
      await montarFormulario(() => Promise.resolve({ data: SESION }))

      // Anclado al grupo: «Bien» existe dos veces en esta pantalla, en
      // ánimo (`mood: 8`) y en calidad de sueño (`sleep_quality: 'bien'`).
      // Preguntar por el nombre a secas era ambiguo, y un lector de
      // pantalla también necesita el grupo para distinguirlos.
      const animo = screen.getByRole('radiogroup', { name: 'Estado de ánimo' })
      expect(within(animo).getByRole('radio', { name: 'Bien' })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      expect(
        screen.getByLabelText('Algo más que quieras compartir'),
        'la nota volvió vacía: al guardar se habría borrado sin tocarla',
      ).toHaveValue('semana de parciales')
    })

    it('se presenta como un ajuste, no como el principio', async () => {
      await montarFormulario(() => Promise.resolve({ data: SESION }))

      expect(screen.getByRole('heading', { name: 'Ajusta cómo llegaste' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeInTheDocument()
      // «Saltar todo» nombraba dos destinos contrarios con la misma
      // palabra. Aquí el enlace dice a dónde lleva.
      expect(screen.getByRole('button', { name: 'Volver a la conversación' })).toBeInTheDocument()
    })

    it('si no puede cargar lo anterior, no deja editar', async () => {
      // Guardar encima de un formulario que nunca cargó destruiría el
      // check-in: `buildPayload` enviaría solo lo que se marcara ahora.
      //
      // Por eso el fallo NO levanta el estado de carga. La primera
      // versión usaba `.finally`, que lo bajaba pasara lo que pasara, y
      // esta prueba lo cazó: el formulario vacío llegaba a pintarse
      // durante la ventana que tarda el router en llevarse la pantalla.
      await montarFormulario(() => Promise.reject(new Error('sin red')))

      expect(
        screen.queryByRole('heading', { name: 'Ajusta cómo llegaste' }),
        'se pintó el formulario vacío tras fallar la carga',
      ).not.toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent('Cargando tu check-in…')
      expect(navegar).toHaveBeenCalledWith('/session/s1/chat', { replace: true })
    })
  })
})
