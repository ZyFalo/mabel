import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import BannerDeError from '../BannerDeError'

/**
 * El aviso de error del panel.
 *
 * Qué protege. Sustituye a seis copias idénticas. Lo que se pierde al
 * copiar treinta líneas seis veces no es el aspecto —ese sobrevive— sino
 * las decisiones: que interrumpa al lector de pantalla, que el botón diga
 * qué reintenta, y que se pueda NO ofrecer reintento cuando repetir no
 * arregla nada.
 */
describe('BannerDeError', () => {
  afterEach(() => cleanup())

  it('interrumpe al lector de pantalla: es una alerta, no texto que ya estaba', () => {
    render(<BannerDeError mensaje="No se pudo cargar la lista de usuarios." />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar la lista de usuarios.')
  })

  it('ofrece reintentar y llama a quien se lo pidió', async () => {
    const usuario = userEvent.setup()
    const reintentar = vi.fn()
    render(<BannerDeError mensaje="Falló." onReintentar={reintentar} />)

    await usuario.click(screen.getByRole('button', { name: /reintentar/i }))
    expect(reintentar).toHaveBeenCalledTimes(1)
  })

  it('sin `onReintentar` NO dibuja el botón', () => {
    // Un 403 no se arregla repitiendo: ofrecer el botón invita a insistir
    // en balde y a pensar que el problema es pasajero.
    render(<BannerDeError mensaje="No tienes permiso para ver esto." />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('el botón dice QUÉ reintenta, sin cambiar lo que se ve', () => {
    // Las seis copias ponían «Reintentar» a secas. Con un lector de
    // pantalla, seis pantallas distintas anunciaban el mismo botón sin
    // ningún contexto.
    render(
      <BannerDeError
        mensaje="Falló."
        onReintentar={vi.fn()}
        queSeReintenta="el registro de auditoría"
      />,
    )
    const boton = screen.getByRole('button', { name: 'Reintentar cargar el registro de auditoría' })
    expect(boton, 'lo que se lee en pantalla cambió').toHaveTextContent('Reintentar')
  })

  it('sin `queSeReintenta` el nombre accesible sigue siendo «Reintentar»', () => {
    // No se inventa un nombre vacío ni un «Reintentar cargar undefined».
    render(<BannerDeError mensaje="Falló." onReintentar={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('con título, lo dice antes del mensaje (las fichas laterales)', () => {
    // Cambio `repaso-del-panel` (⑬): el aviso llega a las dos fichas, y a la
    // del revisor un mensaje del servidor solo no le dice qué no se abrió.
    render(<BannerDeError titulo="No se pudo abrir la ficha" mensaje="Error interno." />)
    const aviso = screen.getByRole('alert')
    expect(aviso).toHaveTextContent('No se pudo abrir la ficha')
    expect(aviso.textContent?.indexOf('No se pudo abrir la ficha')).toBeLessThan(
      aviso.textContent?.indexOf('Error interno.') ?? -1,
    )
  })
})
