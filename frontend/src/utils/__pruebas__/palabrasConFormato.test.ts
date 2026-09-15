import { describe, it, expect } from 'vitest'
import { palabrasConFormato } from '../palabrasConFormato'

const textos = (t: string) => palabrasConFormato(t).map((p) => p.texto)

describe('palabrasConFormato', () => {
  it('quita los símbolos de negrita y marca la palabra', () => {
    const r = palabrasConFormato('Hola **mundo** cruel')
    expect(textos('Hola **mundo** cruel')).toEqual(['Hola', 'mundo', 'cruel'])
    expect(r[1].negrita).toBe(true)
    expect(r[0].negrita).toBe(false)
    expect(r[2].negrita).toBe(false)
  })

  it('quita los guiones bajos de la cursiva — el caso que reportó el PO', () => {
    const t = 'aquí estoy para escucharte sin juzgar, _con toda la tranquilidad_.'
    expect(textos(t).join(' ')).not.toContain('_')
    const r = palabrasConFormato(t)
    expect(r.find((p) => p.texto === 'con')?.cursiva).toBe(true)
    expect(r.find((p) => p.texto === 'toda')?.cursiva).toBe(true)
    expect(r.find((p) => p.texto === 'escucharte')?.cursiva).toBe(false)
  })

  it('marca en negrita TODAS las palabras del tramo, no solo la primera', () => {
    const r = palabrasConFormato('Dice **dos palabras seguidas** y ya')
    expect(r.filter((p) => p.negrita).map((p) => p.texto)).toEqual(['dos', 'palabras', 'seguidas'])
  })

  it('CONSERVA EL RECUENTO DE PALABRAS — si no, el resaltado se descoloca', () => {
    // Es la propiedad que sostiene todo: `useSubtitles` calcula el índice
    // contra `texto.split(/\s+/)`, así que devolver un número distinto
    // movería el resaltado a otra palabra.
    for (const t of [
      'Hola **mundo** cruel',
      '_con toda la tranquilidad_.',
      'Sin ningún formato aquí',
      '**Todo en negrita de principio a fin**',
      'Mezcla **negrita** y _cursiva_ y `código`',
      'Uy, me da la impresión de que hay algo.',
    ]) {
      expect(palabrasConFormato(t).length, `descuadre en: ${t}`).toBe(
        t.split(/\s+/).filter(Boolean).length,
      )
    }
  })

  it('no se atraganta con texto vacío ni con solo espacios', () => {
    expect(palabrasConFormato('')).toEqual([])
    expect(palabrasConFormato('   ')).toEqual([])
  })

  it('deja intacto el texto sin formato', () => {
    const t = 'Cuéntame, ¿cómo estás hoy?'
    expect(textos(t)).toEqual(['Cuéntame,', '¿cómo', 'estás', 'hoy?'])
    expect(palabrasConFormato(t).every((p) => !p.negrita && !p.cursiva)).toBe(true)
  })

  it('distingue ** de * (negrita frente a cursiva)', () => {
    const r = palabrasConFormato('esto **fuerte** y esto *suave*')
    expect(r.find((p) => p.texto === 'fuerte')?.negrita).toBe(true)
    expect(r.find((p) => p.texto === 'fuerte')?.cursiva).toBe(false)
    expect(r.find((p) => p.texto === 'suave')?.cursiva).toBe(true)
    expect(r.find((p) => p.texto === 'suave')?.negrita).toBe(false)
  })
})
