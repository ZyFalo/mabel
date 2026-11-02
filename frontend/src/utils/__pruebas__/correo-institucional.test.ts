import { describe, it, expect } from 'vitest'
import { ejemploDeCorreo, esCorreoInstitucional, etiquetaDeDominios } from '../correoInstitucional'

/**
 * Las comprobaciones del correo institucional (cambio `institucion-en-un-sitio`).
 *
 * Qué protege. Reciben los dominios que acepta el servidor y deciden, antes de
 * enviar, si un correo vale. Lo que más importa es lo que NO deja pasar: un
 * dominio que solo CONTIENE al institucional (`evil.academia.edu.co`,
 * `academia.edu.co.evil.com`) no es institucional. Una comprobación por sufijo o
 * por `includes` dejaría al administrador mover una cuenta de estudiante a un
 * buzón de un tercero (decisión 17b del PO).
 */
const UNO = ['academia.umb.edu.co']
const DOS = ['academia.umb.edu.co', 'otra.edu.co']

describe('esCorreoInstitucional', () => {
  it('acepta un correo del dominio, sin importar mayúsculas ni espacios alrededor', () => {
    expect(esCorreoInstitucional('ana.perez@academia.umb.edu.co', UNO)).toBe(true)
    expect(esCorreoInstitucional('  Ana.Perez@ACADEMIA.UMB.EDU.CO  ', UNO)).toBe(true)
    expect(esCorreoInstitucional('a+b_c-d%e@academia.umb.edu.co', UNO)).toBe(true)
  })

  it('acepta el correo de cualquiera de los dominios que acepta el servidor', () => {
    expect(esCorreoInstitucional('ana@otra.edu.co', DOS)).toBe(true)
    expect(esCorreoInstitucional('ana@academia.umb.edu.co', DOS)).toBe(true)
    expect(esCorreoInstitucional('ana@otra.edu.co', UNO)).toBe(false)
  })

  it('no acepta un dominio que solo contiene al institucional', () => {
    expect(esCorreoInstitucional('ana@evilacademia.umb.edu.co', UNO)).toBe(false)
    expect(esCorreoInstitucional('ana@evil.academia.umb.edu.co', UNO)).toBe(false)
    expect(esCorreoInstitucional('ana@academia.umb.edu.co.evil.com', UNO)).toBe(false)
    expect(esCorreoInstitucional('ana@academia-umb-edu-co', UNO)).toBe(false)
  })

  it('el punto del dominio es un punto, no «cualquier carácter»', () => {
    expect(esCorreoInstitucional('ana@academiaXumbXeduXco', UNO)).toBe(false)
  })

  it('no acepta lo que no es un correo', () => {
    expect(esCorreoInstitucional('', UNO)).toBe(false)
    expect(esCorreoInstitucional('ana', UNO)).toBe(false)
    expect(esCorreoInstitucional('@academia.umb.edu.co', UNO)).toBe(false)
    expect(esCorreoInstitucional('ana@', UNO)).toBe(false)
    expect(esCorreoInstitucional('ana pérez@academia.umb.edu.co', UNO)).toBe(false)
    expect(esCorreoInstitucional('a@b@academia.umb.edu.co', UNO)).toBe(false)
  })

  it('sin dominios, nada vale', () => {
    expect(esCorreoInstitucional('ana@academia.umb.edu.co', [])).toBe(false)
  })
})

describe('etiquetaDeDominios', () => {
  it('con uno, el mismo texto de siempre', () => {
    expect(etiquetaDeDominios(UNO)).toBe('@academia.umb.edu.co')
  })

  it('con varios, los nombra todos', () => {
    expect(etiquetaDeDominios(DOS)).toBe('@academia.umb.edu.co o @otra.edu.co')
    expect(etiquetaDeDominios([...DOS, 'tercera.edu.co'])).toBe(
      '@academia.umb.edu.co, @otra.edu.co o @tercera.edu.co',
    )
  })

  it('sin dominios, vacío', () => {
    expect(etiquetaDeDominios([])).toBe('')
  })
})

describe('ejemploDeCorreo', () => {
  it('usa el primer dominio', () => {
    expect(ejemploDeCorreo('nombre.apellido', DOS)).toBe('nombre.apellido@academia.umb.edu.co')
  })

  it('sin dominios, solo el usuario', () => {
    expect(ejemploDeCorreo('nombre.apellido', [])).toBe('nombre.apellido')
  })
})
