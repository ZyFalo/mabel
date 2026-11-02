import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import EscudoDeLaInstitucion from '../EscudoDeLaInstitucion'
import { INSTITUCION } from '../../../constants/institucion'

/**
 * El escudo de la institución (antes `UmbAvatar`; cambio
 * `institucion-en-un-sitio`, segunda fase, 2026-11-02).
 *
 * Qué protege. El componente dibuja las imágenes que declara
 * `INSTITUCION.escudo` y se llama, por defecto, «Escudo <nombre largo>»; no
 * escribe ni una ruta ni un nombre. Que lea del archivo cuando este cambia lo
 * prueba `constants/__pruebas__/institucion-en-las-pantallas.test.tsx`; aquí
 * se fija lo que el componente promete a quien lo usa con la institución de
 * hoy: la de color por defecto, la blanca para fondos de marca, un nombre
 * accesible que no depende de quien lo monta, y decorativo si se pide `alt=""`.
 */

function imagen(propiedades: Parameters<typeof EscudoDeLaInstitucion>[0] = {}) {
  const { container } = render(<EscudoDeLaInstitucion {...propiedades} />)
  return container.querySelector('img') as HTMLImageElement
}

describe('EscudoDeLaInstitucion', () => {
  it('por defecto dibuja el escudo de color, de 40 px, con el nombre de la institución', () => {
    const img = imagen()
    expect(img.getAttribute('src')).toBe(INSTITUCION.escudo.color)
    expect(img.getAttribute('alt')).toBe(`Escudo ${INSTITUCION.nombreLargo}`)
    expect(img.getAttribute('width')).toBe('40')
    expect(img.getAttribute('height')).toBe('40')
  })

  it('el blanco es la silueta para los fondos de marca', () => {
    expect(imagen({ variant: 'blanco' }).getAttribute('src')).toBe(INSTITUCION.escudo.blanco)
    expect(imagen({ variant: 'color' }).getAttribute('src')).toBe(INSTITUCION.escudo.color)
  })

  it('con alt vacío es decorativo, y con otro texto, ese texto', () => {
    expect(imagen({ alt: '' }).getAttribute('alt')).toBe('')
    expect(imagen({ alt: 'Otro nombre' }).getAttribute('alt')).toBe('Otro nombre')
  })

  it('respeta el tamaño y suma los estilos de quien lo monta a los suyos', () => {
    const img = imagen({ size: 72, style: { marginTop: 2 } })
    expect(img.getAttribute('width')).toBe('72')
    expect(img.style.marginTop).toBe('2px')
    expect(img.style.objectFit).toBe('contain')
    expect(img.style.display).toBe('block')
  })
})
